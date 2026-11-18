package rabbotimport

// Carga dos formulários convertidos no banco do tenant (import-rabbot -apply).
//
// Por formulário, uma transação com o contexto RLS do tenant (set_config
// app.tenant_id), repetindo as invariantes do catálogo (internal/catalog/
// templates.go): no máximo uma versão draft e uma published por template,
// publicar marca a published anterior como superseded e atualiza
// checklist_templates.current_version. Só SQL direto com pgx.

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"kxfleet/api/internal/platform/events"
)

// Outcome é o resultado da carga de um formulário.
type Outcome string

const (
	OutcomeCreated Outcome = "created"
	OutcomeUpdated Outcome = "updated"
	OutcomeSkipped Outcome = "skipped"
	OutcomeFailed  Outcome = "failed"
)

// ApplyOptions controla a carga.
type ApplyOptions struct {
	Publish bool // publica a versão carregada
	DryRun  bool // executa tudo e desfaz (rollback): nada é gravado
}

// Beginner é satisfeito por *pgx.Conn e *pgxpool.Pool.
type Beginner interface {
	Begin(ctx context.Context) (pgx.Tx, error)
}

// FormSummary resume a carga de um formulário.
type FormSummary struct {
	TemplateName      string
	SourceID          string
	Outcome           Outcome
	Version           int // versão gravada/existente (0 se falhou)
	Published         bool
	TemplateID        uuid.UUID
	CategoriesCreated []string // códigos criados em nc_categories
	FieldsCreated     []string // códigos criados em custom_field_defs
	Err               error
	Detail            string // ex.: "draft substituído", "nova versão 2"
}

// TenantInfo identifica o tenant resolvido.
type TenantInfo struct {
	ID   uuid.UUID
	Slug string
	Name string
}

// ResolveTenant aceita slug ou UUID e devolve o tenant, ou erro claro.
func ResolveTenant(ctx context.Context, db Beginner, ref string) (TenantInfo, error) {
	ref = strings.TrimSpace(ref)
	if ref == "" {
		return TenantInfo{}, errors.New("tenant não informado")
	}
	tx, err := db.Begin(ctx)
	if err != nil {
		return TenantInfo{}, fmt.Errorf("iniciar transação: %w", err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var t TenantInfo
	if id, perr := uuid.Parse(ref); perr == nil {
		err = tx.QueryRow(ctx, `select id, slug, name from tenants where id = $1`, id).Scan(&t.ID, &t.Slug, &t.Name)
	} else {
		err = tx.QueryRow(ctx, `select id, slug, name from tenants where slug = $1`, ref).Scan(&t.ID, &t.Slug, &t.Name)
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return TenantInfo{}, fmt.Errorf("tenant %q não encontrado (informe o slug ou o UUID de um tenant existente)", ref)
	}
	if err != nil {
		return TenantInfo{}, fmt.Errorf("consultar tenant: %w", err)
	}
	return t, nil
}

// Apply carrega os resultados no tenant. Cada formulário roda na própria
// transação; falha de um não impede os demais. O erro devolvido só cobre
// falhas globais (tenant inexistente); falhas por formulário ficam em
// FormSummary.Err/Outcome=failed.
func Apply(ctx context.Context, db Beginner, tenantRef string, results []Result, opts ApplyOptions) ([]FormSummary, error) {
	tenant, err := ResolveTenant(ctx, db, tenantRef)
	if err != nil {
		return nil, err
	}
	out := make([]FormSummary, 0, len(results))
	for _, r := range results {
		s := FormSummary{TemplateName: r.TemplateName, SourceID: r.SourceID}
		if errs := Check(r.Schema); len(errs) > 0 {
			s.Outcome = OutcomeFailed
			s.Err = fmt.Errorf("schema inválido: %s", strings.Join(errs, "; "))
			out = append(out, s)
			continue
		}
		if err := applyOne(ctx, db, tenant.ID, r, opts, &s); err != nil {
			s = FormSummary{TemplateName: r.TemplateName, SourceID: r.SourceID, Outcome: OutcomeFailed, Err: err}
		}
		out = append(out, s)
	}
	return out, nil
}

func sourceKey(r Result) (formID, system string) {
	if st := r.Schema.Settings; st != nil {
		if st.SourceFormId != nil {
			formID = *st.SourceFormId
		}
		if st.SourceSystem != nil {
			system = *st.SourceSystem
		}
	}
	return formID, system
}

// canonicalJSON normaliza um JSON (chaves ordenadas, sem espaços) para comparação.
func canonicalJSON(raw []byte) ([]byte, error) {
	var v any
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	if err := dec.Decode(&v); err != nil {
		return nil, err
	}
	return json.Marshal(v)
}

type versionRow struct {
	version int
	status  string
	schema  []byte
}

func applyOne(ctx context.Context, db Beginner, tenantID uuid.UUID, r Result, opts ApplyOptions, s *FormSummary) (retErr error) {
	formID, system := sourceKey(r)
	if formID == "" || system == "" {
		return errors.New("formulário sem id de origem (settings.source_form_id/source_system): sem ele a carga não seria idempotente")
	}
	schemaJSON, err := json.Marshal(r.Schema)
	if err != nil {
		return fmt.Errorf("serializar schema: %w", err)
	}
	newCanon, err := canonicalJSON(schemaJSON)
	if err != nil {
		return fmt.Errorf("canonicalizar schema: %w", err)
	}

	tx, err := db.Begin(ctx)
	if err != nil {
		return fmt.Errorf("iniciar transação: %w", err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()

	// Contexto RLS do tenant (as políticas e o FORCE RLS de custom_field_defs exigem).
	if _, err := tx.Exec(ctx, `select set_config('app.tenant_id', $1, true)`, tenantID.String()); err != nil {
		return fmt.Errorf("contexto de tenant: %w", err)
	}
	// Serializa cargas concorrentes do mesmo formulário.
	if _, err := tx.Exec(ctx, `select pg_advisory_xact_lock(hashtextextended($1, 0))`,
		tenantID.String()+"|"+system+"|"+formID); err != nil {
		return fmt.Errorf("lock: %w", err)
	}

	// 1) categorias de NC e campos customizados que faltam (nunca altera os existentes).
	for _, c := range r.NCCategories {
		tag, err := tx.Exec(ctx,
			`insert into nc_categories (tenant_id, code, label) values ($1, $2, $3)
			 on conflict (tenant_id, code) do nothing`, tenantID, c.Code, c.Label)
		if err != nil {
			return fmt.Errorf("categoria de NC %q: %w", c.Code, err)
		}
		if tag.RowsAffected() > 0 {
			s.CategoriesCreated = append(s.CategoriesCreated, c.Code)
		}
	}
	for _, f := range r.VehicleFields {
		fopts := f.Options
		if fopts == nil {
			fopts = []string{}
		}
		tag, err := tx.Exec(ctx,
			`insert into custom_field_defs (tenant_id, code, label, entity, field_type, options)
			 values ($1, $2, $3, 'vehicle', $4, $5)
			 on conflict (tenant_id, code) do nothing`, tenantID, f.Code, f.Label, f.FieldType, fopts)
		if err != nil {
			return fmt.Errorf("campo customizado %q: %w", f.Code, err)
		}
		if tag.RowsAffected() > 0 {
			s.FieldsCreated = append(s.FieldsCreated, f.Code)
			continue
		}
		var entity string
		if err := tx.QueryRow(ctx, `select entity from custom_field_defs where tenant_id = $1 and code = $2`,
			tenantID, f.Code).Scan(&entity); err != nil {
			return fmt.Errorf("campo customizado %q: %w", f.Code, err)
		}
		if entity != "vehicle" {
			return fmt.Errorf("campo customizado %q já existe no tenant com entidade %q (precisa ser 'vehicle')", f.Code, entity)
		}
	}

	// 2) template existente pelo id de origem.
	var tmplID uuid.UUID
	var tmplStatus string
	err = tx.QueryRow(ctx,
		`select t.id, t.status from checklist_templates t
		  where t.tenant_id = $1 and exists (
		    select 1 from checklist_template_versions v
		     where v.template_id = t.id
		       and v.schema->'settings'->>'source_form_id' = $2
		       and coalesce(v.schema->'settings'->>'source_system', '') = $3)
		  order by t.created_at, t.id limit 1`, tenantID, formID, system).Scan(&tmplID, &tmplStatus)
	found := true
	if errors.Is(err, pgx.ErrNoRows) {
		found = false
	} else if err != nil {
		return fmt.Errorf("procurar template: %w", err)
	}

	publishVersion := 0
	switch {
	case !found:
		// Não há unicidade de nome em checklist_templates: nome repetido não quebra.
		if err := tx.QueryRow(ctx,
			`insert into checklist_templates (tenant_id, name, kind) values ($1, $2, 'custom') returning id`,
			tenantID, r.TemplateName).Scan(&tmplID); err != nil {
			return fmt.Errorf("criar template: %w", err)
		}
		if _, err := tx.Exec(ctx,
			`insert into checklist_template_versions (tenant_id, template_id, version, status, schema)
			 values ($1, $2, 1, 'draft', $3)`, tenantID, tmplID, schemaJSON); err != nil {
			return fmt.Errorf("criar versão 1: %w", err)
		}
		s.Outcome, s.Version, publishVersion = OutcomeCreated, 1, 1
		s.Detail = "template criado, versão 1 em rascunho"

	default:
		if tmplStatus == "archived" {
			return errors.New("template de mesmo id de origem está arquivado; desarquive ou remova antes de recarregar")
		}
		rows, err := tx.Query(ctx,
			`select version, status, schema from checklist_template_versions
			  where template_id = $1 order by version desc`, tmplID)
		if err != nil {
			return fmt.Errorf("listar versões: %w", err)
		}
		var vers []versionRow
		for rows.Next() {
			var v versionRow
			if err := rows.Scan(&v.version, &v.status, &v.schema); err != nil {
				rows.Close()
				return fmt.Errorf("ler versão: %w", err)
			}
			vers = append(vers, v)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return fmt.Errorf("listar versões: %w", err)
		}
		if len(vers) == 0 {
			return errors.New("template sem versões")
		}
		latest := vers[0]
		var draft *versionRow
		for i := range vers {
			switch vers[i].status {
			case "draft":
				draft = &vers[i]
			}
		}
		s.TemplateID = tmplID
		oldCanon, cerr := canonicalJSON(latest.schema)
		if cerr == nil && bytes.Equal(oldCanon, newCanon) {
			s.Version = latest.version
			if opts.Publish && latest.status == "draft" {
				s.Outcome, publishVersion = OutcomeUpdated, latest.version
				s.Detail = fmt.Sprintf("schema igual; versão %d publicada", latest.version)
			} else {
				s.Outcome, s.Published = OutcomeSkipped, latest.status == "published"
				s.Detail = "schema igual ao da última versão"
			}
			break
		}
		if draft != nil {
			if _, err := tx.Exec(ctx,
				`update checklist_template_versions set schema = $3
				  where template_id = $1 and version = $2 and status = 'draft'`,
				tmplID, draft.version, schemaJSON); err != nil {
				return fmt.Errorf("substituir rascunho: %w", err)
			}
			s.Outcome, s.Version, publishVersion = OutcomeUpdated, draft.version, draft.version
			s.Detail = fmt.Sprintf("rascunho da versão %d substituído", draft.version)
		} else {
			nv := latest.version + 1
			if _, err := tx.Exec(ctx,
				`insert into checklist_template_versions (tenant_id, template_id, version, status, schema)
				 values ($1, $2, $3, 'draft', $4)`, tenantID, tmplID, nv, schemaJSON); err != nil {
				return fmt.Errorf("criar versão %d: %w", nv, err)
			}
			s.Outcome, s.Version, publishVersion = OutcomeUpdated, nv, nv
			s.Detail = fmt.Sprintf("nova versão %d em rascunho", nv)
		}

	}
	s.TemplateID = tmplID

	// 3) publicação (mesmas invariantes de PublishTemplateVersion).
	if opts.Publish && publishVersion > 0 {
		if _, err := tx.Exec(ctx,
			`update checklist_template_versions set status = 'superseded', superseded_at = now()
			  where template_id = $1 and status = 'published'`, tmplID); err != nil {
			return fmt.Errorf("superseder publicada: %w", err)
		}
		tag, err := tx.Exec(ctx,
			`update checklist_template_versions set status = 'published', published_at = now(), published_by = null
			  where template_id = $1 and version = $2 and status = 'draft'`, tmplID, publishVersion)
		if err != nil {
			return fmt.Errorf("publicar: %w", err)
		}
		if tag.RowsAffected() != 1 {
			return fmt.Errorf("publicar: versão %d não está em rascunho", publishVersion)
		}
		if _, err := tx.Exec(ctx,
			`update checklist_templates set current_version = $2 where id = $1`, tmplID, publishVersion); err != nil {
			return fmt.Errorf("current_version: %w", err)
		}
		s.Published = true
		if err := events.Emit(ctx, tx, events.Event{
			TenantID:      tenantID,
			Type:          "template.published",
			AggregateType: "template",
			AggregateID:   tmplID,
			Payload:       map[string]any{"template_id": tmplID.String(), "version": publishVersion},
		}); err != nil {
			return err
		}
	}

	// 4) auditoria (sem ator: carga administrativa).
	if s.Outcome != OutcomeSkipped {
		diff, _ := json.Marshal(map[string]any{
			"source_form_id": formID, "source_system": system, "version": s.Version, "published": s.Published,
			"categories_created": s.CategoriesCreated, "fields_created": s.FieldsCreated,
		})
		if _, err := tx.Exec(ctx,
			`insert into audit_log (tenant_id, actor_user_id, action, target_type, target_id, diff)
			 values ($1, null, 'catalog.template_import', 'template', $2, $3)`, tenantID, tmplID, diff); err != nil {
			return fmt.Errorf("auditoria: %w", err)
		}
	}

	if opts.DryRun {
		return tx.Rollback(ctx)
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit: %w", err)
	}
	return nil
}
