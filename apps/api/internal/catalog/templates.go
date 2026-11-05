package catalog

// Templates — GET/POST /templates, POST /templates/{id}/versions,
// PATCH /templates/{id}/versions/{v}, POST .../publish, POST .../archive e
// GET /nc-categories. Máquina de estados da Parte 3.3: uma draft e uma
// published por template; publicar marca a anterior como superseded (que
// continua aceita na ingestão), atualiza current_version e emite
// template.published.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/events"
	"kxfleet/api/internal/platform/httpx"
)

var emptySchema = []byte(`{"sections":[]}`)

// ListTemplates — GET /templates: qualquer papel autenticado no tenant.
func (h *API) ListTemplates(ctx context.Context, request genapi.ListTemplatesRequestObject) (genapi.ListTemplatesResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.ListTemplates401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	cursor, err := parseCursor(request.Params.Cursor)
	if err != nil {
		return genapi.ListTemplatesdefaultApplicationProblemPlusJSONResponse{
			StatusCode: 400, Body: problemOf(err)}, nil
	}
	limit := pageLimit(request.Params.Limit)
	params := dbgen.ListTemplatesParams{TenantID: p.ActiveTenantID, Cursor: cursor, Lim: int32(limit)}
	if request.Params.Status != nil {
		params.Status = pgtype.Text{String: string(*request.Params.Status), Valid: true}
	}
	page := genapi.TemplatePage{Items: []genapi.Template{}}
	err = h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		rows, err := q.ListTemplates(ctx, params)
		if err != nil {
			return fmt.Errorf("templates: listar: %w", err)
		}
		for _, t := range rows {
			page.Items = append(page.Items, mapTemplate(t))
		}
		if len(rows) == limit {
			next := rows[len(rows)-1].ID.String()
			page.NextCursor = &next
		}
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("handler list templates: %w", err)
	}
	return genapi.ListTemplates200JSONResponse(page), nil
}

// CreateTemplate — POST /templates (admin): nasce active, current_version 0.
func (h *API) CreateTemplate(ctx context.Context, request genapi.CreateTemplateRequestObject) (genapi.CreateTemplateResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.CreateTemplate401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !isAdmin(p) {
		return genapi.CreateTemplate403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if request.Body == nil {
		return genapi.CreateTemplate400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("body", "corpo ausente")))}, nil
	}
	var tmpl dbgen.ChecklistTemplate
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		t, err := q.CreateTemplate(ctx, dbgen.CreateTemplateParams{
			TenantID: p.ActiveTenantID,
			Name:     request.Body.Name,
			Kind:     string(request.Body.Kind),
		})
		if err != nil {
			return fmt.Errorf("templates: criar: %w", err)
		}
		tmpl = t
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "catalog.template_create", "template", t.ID,
			map[string]any{"name": t.Name, "kind": t.Kind}, remoteIP(ctx))
	})
	if err != nil {
		return nil, fmt.Errorf("handler create template: %w", err)
	}
	return genapi.CreateTemplate201JSONResponse(mapTemplate(tmpl)), nil
}

// CreateTemplateVersion — POST /templates/{id}/versions (admin): cria a
// única draft (uma por template — 409 se já houver), copiando o schema da
// published quando existir; template archived → 409.
func (h *API) CreateTemplateVersion(ctx context.Context, request genapi.CreateTemplateVersionRequestObject) (genapi.CreateTemplateVersionResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.CreateTemplateVersion401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !isAdmin(p) {
		return genapi.CreateTemplateVersion403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	var version dbgen.ChecklistTemplateVersion
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		t, err := q.GetTemplate(ctx, request.Id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		} else if err != nil {
			return fmt.Errorf("templates: ler: %w", err)
		}
		if t.Status == "archived" {
			return ErrConflict
		}
		if _, err := q.GetTemplateDraft(ctx, t.ID); err == nil {
			return ErrConflict // one_draft_per_template
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return fmt.Errorf("templates: draft atual: %w", err)
		}
		maxV, err := q.GetTemplateMaxVersion(ctx, t.ID)
		if err != nil {
			return fmt.Errorf("templates: max version: %w", err)
		}
		schema := emptySchema
		if pub, err := q.GetTemplatePublished(ctx, t.ID); err == nil {
			schema = pub.Schema
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return fmt.Errorf("templates: published atual: %w", err)
		}
		v, err := q.CreateTemplateVersion(ctx, dbgen.CreateTemplateVersionParams{
			TenantID:   p.ActiveTenantID,
			TemplateID: t.ID,
			Version:    maxV + 1,
			Status:     "draft",
			Schema:     schema,
		})
		if err != nil {
			if isUniqueViolation(err) {
				return ErrConflict
			}
			return fmt.Errorf("templates: criar versão: %w", err)
		}
		version = v
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "catalog.template_version_create", "template", t.ID,
			map[string]any{"version": v.Version}, remoteIP(ctx))
	})
	if err != nil {
		switch {
		case errors.Is(err, ErrNotFound):
			return genapi.CreateTemplateVersion404ApplicationProblemPlusJSONResponse{
				NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
					problemOf(ErrNotFound))}, nil
		case errors.Is(err, ErrConflict):
			return genapi.CreateTemplateVersion409ApplicationProblemPlusJSONResponse(
				problemOf(ErrConflict)), nil
		}
		return nil, fmt.Errorf("handler create template version: %w", err)
	}
	return genapi.CreateTemplateVersion201JSONResponse(mapTemplateVersion(version)), nil
}

// validateTemplateSchema — estrutura e enumerações da Parte 8.3: códigos de
// seção únicos, códigos de item únicos no schema todo, label/code preenchidos,
// type/severity dentro das enumerações e nc_category_code existente no
// tenant. requireSection=true (publish) exige ao menos uma seção.
func validateTemplateSchema(ctx context.Context, q *dbgen.Queries, tenantID uuid.UUID, s genapi.TemplateSchema, requireSection bool) error {
	vErr := &ValidationError{}
	if requireSection && len(s.Sections) == 0 {
		vErr.Fields = append(vErr.Fields, genapi.FieldError{Field: "sections", Message: "ao menos uma seção é obrigatória"})
	}
	cats, err := q.ListNCCategories(ctx, tenantID)
	if err != nil {
		return fmt.Errorf("templates: nc categories: %w", err)
	}
	ncCodes := make(map[string]bool, len(cats))
	for _, c := range cats {
		ncCodes[c.Code] = true
	}
	sectionCodes := map[string]bool{}
	itemCodes := map[string]bool{}
	for si, sec := range s.Sections {
		sf := fmt.Sprintf("sections[%d]", si)
		if sec.Code == "" {
			vErr.Fields = append(vErr.Fields, genapi.FieldError{Field: sf + ".code", Message: "código obrigatório"})
		} else if sectionCodes[sec.Code] {
			vErr.Fields = append(vErr.Fields, genapi.FieldError{Field: sf + ".code", Message: "código de seção duplicado"})
		}
		sectionCodes[sec.Code] = true
		if sec.Label == "" {
			vErr.Fields = append(vErr.Fields, genapi.FieldError{Field: sf + ".label", Message: "rótulo obrigatório"})
		}
		for ii, item := range sec.Items {
			f := fmt.Sprintf("%s.items[%d]", sf, ii)
			if item.Code == "" {
				vErr.Fields = append(vErr.Fields, genapi.FieldError{Field: f + ".code", Message: "código obrigatório"})
			} else if itemCodes[item.Code] {
				vErr.Fields = append(vErr.Fields, genapi.FieldError{Field: f + ".code", Message: "código de item duplicado"})
			}
			itemCodes[item.Code] = true
			if item.Label == "" {
				vErr.Fields = append(vErr.Fields, genapi.FieldError{Field: f + ".label", Message: "rótulo obrigatório"})
			}
			switch item.Type {
			case genapi.OkNok, genapi.OkNokNa, genapi.Number, genapi.Text, genapi.Photo, genapi.Signature:
			default:
				vErr.Fields = append(vErr.Fields, genapi.FieldError{Field: f + ".type", Message: "tipo inválido"})
			}
			if item.Severity != nil {
				switch *item.Severity {
				case genapi.Low, genapi.Medium, genapi.High, genapi.Critical:
				default:
					vErr.Fields = append(vErr.Fields, genapi.FieldError{Field: f + ".severity", Message: "severidade inválida"})
				}
			}
			if item.NcCategoryCode != nil && *item.NcCategoryCode != "" && !ncCodes[*item.NcCategoryCode] {
				vErr.Fields = append(vErr.Fields, genapi.FieldError{Field: f + ".nc_category_code", Message: "categoria de NC inexistente"})
			}
		}
	}
	if len(vErr.Fields) > 0 {
		return vErr
	}
	return nil
}

// loadDraft localiza a versão (id, v) do template validando o estado draft.
func loadDraft(ctx context.Context, q *dbgen.Queries, templateID uuid.UUID, v int) (dbgen.ChecklistTemplateVersion, error) {
	if _, err := q.GetTemplate(ctx, templateID); errors.Is(err, pgx.ErrNoRows) {
		return dbgen.ChecklistTemplateVersion{}, ErrNotFound
	} else if err != nil {
		return dbgen.ChecklistTemplateVersion{}, fmt.Errorf("templates: ler: %w", err)
	}
	ver, err := q.GetTemplateVersion(ctx, dbgen.GetTemplateVersionParams{TemplateID: templateID, Version: int32(v)})
	if errors.Is(err, pgx.ErrNoRows) {
		return dbgen.ChecklistTemplateVersion{}, ErrNotFound
	} else if err != nil {
		return dbgen.ChecklistTemplateVersion{}, fmt.Errorf("templates: ler versão: %w", err)
	}
	if ver.Status != "draft" {
		return dbgen.ChecklistTemplateVersion{}, ErrConflict
	}
	return ver, nil
}

// UpdateTemplateVersionSchema — PATCH /templates/{id}/versions/{v} (admin):
// substitui o schema da draft validando estrutura e enumerações. (Rota
// adicionada ao contrato nesta etapa — sem ela a draft nunca teria schema
// válido para publicar; ver docs/decisoes-pendentes.md.)
func (h *API) UpdateTemplateVersionSchema(ctx context.Context, request genapi.UpdateTemplateVersionSchemaRequestObject) (genapi.UpdateTemplateVersionSchemaResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.UpdateTemplateVersionSchema401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !isAdmin(p) {
		return genapi.UpdateTemplateVersionSchema403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if request.Body == nil {
		return genapi.UpdateTemplateVersionSchema400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("body", "corpo ausente")))}, nil
	}
	schemaJSON, err := json.Marshal(request.Body)
	if err != nil {
		return nil, fmt.Errorf("templates: serializar schema: %w", err)
	}
	var version dbgen.ChecklistTemplateVersion
	err = h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		if _, err := loadDraft(ctx, q, request.Id, request.V); err != nil {
			return err
		}
		if err := validateTemplateSchema(ctx, q, p.ActiveTenantID, *request.Body, false); err != nil {
			return err
		}
		v, err := q.UpdateTemplateVersionSchema(ctx, dbgen.UpdateTemplateVersionSchemaParams{
			TemplateID: request.Id,
			Version:    int32(request.V),
			Schema:     schemaJSON,
		})
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrConflict // deixou de ser draft entre a leitura e o update
		} else if err != nil {
			return fmt.Errorf("templates: atualizar schema: %w", err)
		}
		version = v
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "catalog.template_version_update", "template", request.Id,
			map[string]any{"version": request.V}, remoteIP(ctx))
	})
	if err != nil {
		var vErr *ValidationError
		switch {
		case errors.As(err, &vErr):
			return genapi.UpdateTemplateVersionSchema400ApplicationProblemPlusJSONResponse{
				BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
					problemOf(err))}, nil
		case errors.Is(err, ErrNotFound):
			return genapi.UpdateTemplateVersionSchema404ApplicationProblemPlusJSONResponse{
				NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
					problemOf(ErrNotFound))}, nil
		case errors.Is(err, ErrConflict):
			return genapi.UpdateTemplateVersionSchema409ApplicationProblemPlusJSONResponse(
				problemOf(ErrConflict)), nil
		}
		return nil, fmt.Errorf("handler update template schema: %w", err)
	}
	return genapi.UpdateTemplateVersionSchema200JSONResponse(mapTemplateVersion(version)), nil
}

// PublishTemplateVersion — POST /templates/{id}/versions/{v}/publish
// (admin): valida o schema completo, supersede a published anterior, publica,
// atualiza current_version e emite template.published — tudo na mesma tx.
func (h *API) PublishTemplateVersion(ctx context.Context, request genapi.PublishTemplateVersionRequestObject) (genapi.PublishTemplateVersionResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.PublishTemplateVersion401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !isAdmin(p) {
		return genapi.PublishTemplateVersion403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	var version dbgen.ChecklistTemplateVersion
	err := h.svc.inTx(ctx, p, func(tx pgx.Tx, q *dbgen.Queries) error {
		draft, err := loadDraft(ctx, q, request.Id, request.V)
		if err != nil {
			return err
		}
		var schema genapi.TemplateSchema
		if err := json.Unmarshal(draft.Schema, &schema); err != nil {
			return fmt.Errorf("templates: schema inválido no banco: %w", err)
		}
		if err := validateTemplateSchema(ctx, q, p.ActiveTenantID, schema, true); err != nil {
			return err
		}
		if err := q.SupersedePublishedVersion(ctx, request.Id); err != nil {
			return fmt.Errorf("templates: supersede: %w", err)
		}
		v, err := q.PublishTemplateVersion(ctx, dbgen.PublishTemplateVersionParams{
			TemplateID:  request.Id,
			Version:     int32(request.V),
			PublishedBy: &p.UserID,
		})
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrConflict
		} else if err != nil {
			return fmt.Errorf("templates: publicar: %w", err)
		}
		if err := q.SetTemplateCurrentVersion(ctx, dbgen.SetTemplateCurrentVersionParams{
			ID:             request.Id,
			CurrentVersion: v.Version,
		}); err != nil {
			return fmt.Errorf("templates: current_version: %w", err)
		}
		version = v
		if err := events.Emit(ctx, tx, events.Event{
			TenantID:      p.ActiveTenantID,
			Type:          "template.published",
			AggregateType: "template",
			AggregateID:   request.Id,
			Payload:       map[string]any{"template_id": request.Id.String(), "version": int(v.Version)},
			ActorUserID:   &p.UserID,
		}); err != nil {
			return err
		}
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "catalog.template_publish", "template", request.Id,
			map[string]any{"version": int(v.Version)}, remoteIP(ctx))
	})
	if err != nil {
		var vErr *ValidationError
		switch {
		case errors.As(err, &vErr):
			return genapi.PublishTemplateVersion400ApplicationProblemPlusJSONResponse{
				BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
					problemOf(err))}, nil
		case errors.Is(err, ErrNotFound):
			return genapi.PublishTemplateVersion404ApplicationProblemPlusJSONResponse{
				NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
					problemOf(ErrNotFound))}, nil
		case errors.Is(err, ErrConflict):
			return genapi.PublishTemplateVersion409ApplicationProblemPlusJSONResponse(
				problemOf(ErrConflict)), nil
		}
		return nil, fmt.Errorf("handler publish template: %w", err)
	}
	return genapi.PublishTemplateVersion200JSONResponse(mapTemplateVersion(version)), nil
}

// ArchiveTemplate — POST /templates/{id}/archive (admin): active→archived;
// já archived → 200 idempotente sem nova auditoria (Parte 3.3).
func (h *API) ArchiveTemplate(ctx context.Context, request genapi.ArchiveTemplateRequestObject) (genapi.ArchiveTemplateResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.ArchiveTemplate401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !isAdmin(p) {
		return genapi.ArchiveTemplate403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	var tmpl dbgen.ChecklistTemplate
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		t, err := q.GetTemplate(ctx, request.Id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		} else if err != nil {
			return fmt.Errorf("templates: ler: %w", err)
		}
		if t.Status == "archived" {
			tmpl = t
			return nil // idempotente
		}
		t, err = q.UpdateTemplateStatus(ctx, dbgen.UpdateTemplateStatusParams{ID: t.ID, Status: "archived"})
		if err != nil {
			return fmt.Errorf("templates: arquivar: %w", err)
		}
		tmpl = t
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "catalog.template_archive", "template", t.ID, nil, remoteIP(ctx))
	})
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return genapi.ArchiveTemplate404ApplicationProblemPlusJSONResponse{
				NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
					problemOf(ErrNotFound))}, nil
		}
		return nil, fmt.Errorf("handler archive template: %w", err)
	}
	return genapi.ArchiveTemplate200JSONResponse(mapTemplate(tmpl)), nil
}

// ListNCCategories — GET /nc-categories: catálogo do tenant, qualquer papel.
func (h *API) ListNCCategories(ctx context.Context, _ genapi.ListNCCategoriesRequestObject) (genapi.ListNCCategoriesResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.ListNCCategories401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	out := genapi.NCCategoryList{Items: []genapi.NCCategory{}}
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		rows, err := q.ListNCCategories(ctx, p.ActiveTenantID)
		if err != nil {
			return fmt.Errorf("nc categories: listar: %w", err)
		}
		for _, c := range rows {
			out.Items = append(out.Items, mapNCCategory(c))
		}
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("handler list nc categories: %w", err)
	}
	return genapi.ListNCCategories200JSONResponse(out), nil
}
