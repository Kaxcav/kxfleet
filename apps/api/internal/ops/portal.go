package ops

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"kxfleet/api/internal/access"
	"kxfleet/api/internal/platform/auth"
	kxdb "kxfleet/api/internal/platform/db"
)

// portal.go — portais públicos sem login. A requisição é anônima, então o
// tenant só é conhecido DEPOIS de resolver o token: o token É a credencial
// (capability URL). Por isso a leitura roda no pool worker (BYPASSRLS) — não há
// app.tenant_id para a policy avaliar. Em troca, cada consulta é amarrada ao
// token exato, cada escopo só enxerga o seu próprio tipo de token e devolve
// apenas os campos necessários àquela tela. Token desconhecido, revogado ou
// expirado → ErrNotFound, sem revelar se o escopo ou o registro existem.
//
// Os tokens de OS e orçamento expiram por padrão em 30 dias e podem ser
// revogados via RevokePortalToken. Quando requires_2fa é true no orçamento,
// SubmitExternalPortal valida o código TOTP (RFC 6238) configurado pelo tenant
// em tenant_budget_2fa com proteção anti-replay.

func externalTitle(scope string) string {
	switch scope {
	case "checklist_open":
		return "Vistoria externa sem login"
	case "os_external":
		return "Portal externo da oficina credenciada"
	case "quote_supplier":
		return "Portal de cotação do fornecedor"
	case "budget_approval_2fa":
		return "Aprovação externa de orçamento"
	default:
		return "Timeline pública do ativo"
	}
}

func externalSubtitle(scope string) string {
	switch scope {
	case "budget_approval_2fa":
		return "Link seguro por token. A aprovação fica registrada na trilha de auditoria."
	case "quote_supplier":
		return "Envie sua proposta por item. O comparativo é recalculado a cada envio."
	default:
		return "Link seguro por token, limitado a este registro."
	}
}

// ResolvePortalTenant devolve o tenant dono do token (mesmas regras de validade do
// ResolveExternalPortal: revogado/expirado não resolve). Serve ao portão da Central
// de controle; token ou escopo desconhecido → access.ErrPortalNotResolved, e o handler
// segue respondendo 404/400 como sempre (sem revelar a política).
func (s *Service) ResolvePortalTenant(ctx context.Context, scope, token string) (uuid.UUID, error) {
	token = strings.TrimSpace(token)
	if token == "" || !externalScopes[scope] {
		return uuid.Nil, access.ErrPortalNotResolved
	}
	var query string
	var arg any = token
	switch scope {
	case "os_external":
		// o link da oficina vive em service_order_links (só o hash do token é guardado)
		if !workshopTokenShapeOK(token) {
			return uuid.Nil, access.ErrPortalNotResolved
		}
		arg = workshopTokenHash(token)
		query = `select l.tenant_id from service_order_links l
		         join service_orders o on o.id = l.service_order_id
		         where l.token_hash = $1 and l.cancelled_at is null and l.expires_at > now()
		           and o.step <> 'cancelled'`
	case "quote_supplier":
		// convite de cotação e link de orçamento: só o hash do token é guardado (0106)
		if !workshopTokenShapeOK(token) {
			return uuid.Nil, access.ErrPortalNotResolved
		}
		arg = workshopTokenHash(token)
		query = `select a.tenant_id from acquisition_invites i
		         join acquisitions a on a.id = i.acquisition_id
		         where i.token_hash = $1 and i.revoked_at is null and i.expires_at > now()`
	case "budget_approval_2fa":
		if !workshopTokenShapeOK(token) {
			return uuid.Nil, access.ErrPortalNotResolved
		}
		arg = workshopTokenHash(token)
		query = `select tenant_id from budgets where external_token_hash = $1
		         and external_token_revoked_at is null
		         and (external_token_expires_at is null or external_token_expires_at > now())`
	default: // checklist_open e timeline_preview: capability por veículo (qr_code)
		query = `select tenant_id from vehicles where qr_code = $1`
	}
	var tenantID uuid.UUID
	err := s.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, query, arg).Scan(&tenantID)
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, access.ErrPortalNotResolved
	}
	if err != nil {
		return uuid.Nil, err
	}
	return tenantID, nil
}

// portalLinkHash é o hash que o banco guarda do token de convite de cotação ou de orçamento
// (o mesmo do link da oficina). Token com formato que não pode ser válido vira um hash que nunca casa.
func portalLinkHash(token string) []byte {
	token = strings.TrimSpace(token)
	if !workshopTokenShapeOK(token) {
		return nil
	}
	return workshopTokenHash(token)
}

// portalExpiry formata a validade real do token (RFC 3339, UTC). Sem validade gravada
// (convite de cotação e QR do veículo não expiram) devolve vazio: a tela não inventa data.
func portalExpiry(t *time.Time) string {
	if t == nil {
		return ""
	}
	return t.UTC().Format(time.RFC3339)
}

// ResolveExternalPortal devolve o conteúdo real por trás de um token público.
func (s *Service) ResolveExternalPortal(ctx context.Context, scope, token string) (ExternalPortalPayload, error) {
	token = strings.TrimSpace(token)
	if token == "" {
		return ExternalPortalPayload{}, ErrNotFound
	}
	if !externalScopes[scope] {
		return ExternalPortalPayload{}, validationError("escopo externo inválido")
	}

	out := ExternalPortalPayload{
		Token:    token,
		Scope:    scope,
		Title:    externalTitle(scope),
		Subtitle: externalSubtitle(scope),
		// Status só informa algo no orçamento (pendente/aprovado/reprovado). Nos demais
		// escopos fica vazio: link revogado ou vencido nem abre (404 uniforme), então um
		// "active" fixo não dizia nada.
		Data: map[string]any{},
	}

	err := s.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		switch scope {
		case "os_external":
			if !workshopTokenShapeOK(token) {
				return pgx.ErrNoRows
			}
			var (
				code, plate, model, unitName, title, cnpj, phase string
				awaiting                                         bool
				startedAt, expiresAt                             time.Time
				linkID                                           string
			)
			// só o que a oficina precisa para abrir o pedido; custo estimado, responsável, executor e
			// observação internos não saem daqui
			if err := tx.QueryRow(ctx, `
			  select t.name, coalesce(t.cnpj,''), so.code, coalesce(v.plate,''), coalesce(v.model,''), coalesce(u.name,''),
			         so.title, so.started_at, l.expires_at, l.id::text,
			         coalesce(w.phase, ''), coalesce(w.awaiting_conciliation, false)
			  from service_order_links l
			  join service_orders so on so.id = l.service_order_id
			  join tenants t on t.id = so.tenant_id
			  left join service_order_workshop w on w.service_order_id = so.id
			  left join vehicles v on v.id = so.vehicle_id
			  left join units u on u.id = so.unit_id
			  where l.token_hash = $1 and l.cancelled_at is null and l.expires_at > now()
			    and so.step <> 'cancelled'`, workshopTokenHash(token)).
				Scan(&out.TenantName, &cnpj, &code, &plate, &model, &unitName, &title, &startedAt, &expiresAt, &linkID,
					&phase, &awaiting); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `update service_order_links set first_opened_at = now() where id = $1::uuid and first_opened_at is null`, linkID); err != nil {
				return err
			}
			out.ExpiresAt = portalExpiry(&expiresAt)
			out.Data = map[string]any{
				"work_order_code": code, "vehicle_plate": plate, "vehicle_model": model,
				"unit_name": unitName, "title": title,
				"tenant_cnpj": cnpj, "started_at": startedAt.UTC().Format(time.RFC3339),
				"phase": phase, "phase_label": workshopPhaseLabel(phase), "awaiting_conciliation": awaiting,
			}

		case "quote_supplier":
			var (
				code, title, unitName string
				itemCount             int
				createdAt             time.Time
			)
			// O token é do CONVITE, não da aquisição: ele identifica qual
			// fornecedor está cotando. Convite revogado não abre.
			var supplier string
			if err := tx.QueryRow(ctx, `
			  select t.name, a.code, a.title, coalesce(u.name,''), a.created_at,
			         (select count(*) from acquisition_items ai where ai.acquisition_id = a.id)::int,
			         i.supplier_name
			  from acquisition_invites i
			  join acquisitions a on a.id = i.acquisition_id
			  join tenants t on t.id = a.tenant_id
			  left join units u on u.id = a.unit_id
			  where i.token_hash = $1 and i.revoked_at is null and i.expires_at > now()`, portalLinkHash(token)).
				Scan(&out.TenantName, &code, &title, &unitName, &createdAt, &itemCount, &supplier); err != nil {
				return err
			}
			// O fornecedor precisa saber O QUE cotar: sem os itens, o formulário
			// não tinha como mandar item_id e nenhuma proposta era aceita.
			items, err := loadQuoteItems(ctx, tx, portalLinkHash(token))
			if err != nil {
				return err
			}
			out.Data = map[string]any{
				"acquisition_code": code, "title": title, "unit_name": unitName,
				"item_count":    itemCount,
				"supplier_name": supplier, "items": items,
				"created_at": createdAt.UTC().Format(time.RFC3339),
			}
			if err := addQuotePortalExtras(ctx, tx, token, out.Data); err != nil {
				return err
			}

		case "budget_approval_2fa":
			var (
				code, osCode, plate, workshop, status string
				parts, labor                          float64
				createdAt                             time.Time
				expiresAt                             *time.Time
			)
			if err := tx.QueryRow(ctx, `
			  select t.name, b.code, coalesce(so.code,''), coalesce(v.plate,''), coalesce(sc.name,''),
			         b.total_parts::float8, b.total_labor::float8, b.status, b.requires_2fa, b.created_at, b.external_token_expires_at
			  from budgets b
			  join tenants t on t.id = b.tenant_id
			  left join service_orders so on so.id = b.service_order_id
			  left join vehicles v on v.id = b.vehicle_id
			  left join service_centers sc on sc.id = b.workshop_id
			  where b.external_token_hash = $1
			    and b.external_token_revoked_at is null
			    and (b.external_token_expires_at is null or b.external_token_expires_at > now())`, portalLinkHash(token)).
				Scan(&out.TenantName, &code, &osCode, &plate, &workshop, &parts, &labor, &status, &out.Requires2FA, &createdAt, &expiresAt); err != nil {
				return err
			}
			out.Status = status
			out.ExpiresAt = portalExpiry(expiresAt)
			out.Data = map[string]any{
				"budget_code": code, "work_order_code": osCode, "vehicle_plate": plate,
				"workshop_name": workshop, "total_parts": parts, "total_labor": labor,
				"total_amount": parts + labor, "created_at": createdAt.UTC().Format(time.RFC3339),
			}

		default: // checklist_open e timeline_preview: capability por veículo (qr_code)
			var (
				vehicleID, plate, brand, model, unitName, kind string
				odometer                                       *int
			)
			if err := tx.QueryRow(ctx, `
			  select v.id::text, t.name, v.plate, coalesce(v.brand,''), coalesce(v.model,''),
			         coalesce(u.name,''), v.kind, v.odometer_km
			  from vehicles v
			  join tenants t on t.id = v.tenant_id
			  left join units u on u.id = v.unit_id
			  where v.qr_code = $1`, token).
				Scan(&vehicleID, &out.TenantName, &plate, &brand, &model, &unitName, &kind, &odometer); err != nil {
				return err
			}
			out.Data = map[string]any{
				"vehicle_plate": plate, "vehicle_model": strings.TrimSpace(brand + " " + model),
				"unit_name": unitName, "vehicle_kind": kind,
			}
			if odometer != nil {
				out.Data["odometer_km"] = *odometer
			}

			if scope == "timeline_preview" {
				events, err := loadVehicleTimeline(ctx, tx, vehicleID)
				if err != nil {
					return err
				}
				out.Data["events"] = events
				out.Data["timeline"] = events
			}
		}
		return nil
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return ExternalPortalPayload{}, ErrNotFound
	}
	if err != nil {
		return ExternalPortalPayload{}, err
	}
	return out, nil
}

type timelineEvent struct {
	At      string `json:"at"`
	Kind    string `json:"kind"`
	Label   string `json:"label"`
	Detail  string `json:"detail"`
	Outcome string `json:"outcome"`
}

// loadVehicleTimeline monta a linha do tempo pública a partir das OS e das não
// conformidades reais do veículo. Nada é sintetizado. O QR do veículo fica colado nele e qualquer
// pessoa que o escaneie abre esta linha, então ela mostra o mínimo: a data, o número da O.S. e a
// situação. Nunca o título da O.S., o texto, o item nem a gravidade da não conformidade.
func loadVehicleTimeline(ctx context.Context, tx pgx.Tx, vehicleID string) ([]timelineEvent, error) {
	events := []timelineEvent{}
	rows, err := tx.Query(ctx, `
	  select so.started_at, 'service_order', so.code, '', so.step
	  from service_orders so where so.vehicle_id = $1::uuid
	  union all
	  select nc.completed_at, 'nonconformity', 'registrada', '', nc.status
	  from nonconformities nc where nc.vehicle_id = $1::uuid
	  order by 1 desc
	  limit 20`, vehicleID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var (
			at time.Time
			e  timelineEvent
		)
		if err := rows.Scan(&at, &e.Kind, &e.Label, &e.Detail, &e.Outcome); err != nil {
			return nil, err
		}
		e.At = at.UTC().Format(time.RFC3339)
		events = append(events, e)
	}
	return events, rows.Err()
}

// SubmitExternalPortal aplica o efeito real de um envio público.
// Só os escopos com efeito definido escrevem: cotação do fornecedor e decisão
// sobre o orçamento. Os demais são somente leitura.
func (s *Service) SubmitExternalPortal(ctx context.Context, scope, token string, payload map[string]any) (map[string]any, error) {
	if !externalScopes[scope] {
		return nil, validationError("escopo externo inválido")
	}
	token = strings.TrimSpace(token)
	if token == "" {
		return nil, ErrNotFound
	}

	switch scope {
	case "budget_approval_2fa":
		decision, _ := payload["decision"].(string)
		status := ""
		switch decision {
		case "approve":
			status = "approved"
		case "reject":
			status = "rejected"
		default:
			return nil, validationError("decision deve ser approve ou reject")
		}
		otpCode := strings.TrimSpace(toText(payload["otp_code"]))
		var (
			code                 string
			newStatus            string
			secondFactorVerified bool
		)
		err := s.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
			var (
				budgetID    string
				tenantID    string
				requires2FA bool
			)
			if err := tx.QueryRow(ctx, `
			  select id::text, tenant_id::text, requires_2fa
			  from budgets
			  where external_token_hash = $1
			    and external_token_revoked_at is null
			    and (external_token_expires_at is null or external_token_expires_at > now())
			  for update`, portalLinkHash(token)).Scan(&budgetID, &tenantID, &requires2FA); err != nil {
				return err
			}

			if requires2FA {
				if otpCode == "" {
					return validationError("otp_code é obrigatório")
				}
				if len(s.fieldKey) == 0 {
					return errors.New("cofre indisponível")
				}

				var (
					secretEnc    []byte
					enabled      bool
					lastUsedStep int64
				)
				err := tx.QueryRow(ctx, `
				  select secret_enc, enabled, last_used_step
				  from tenant_budget_2fa
				  where tenant_id = $1::uuid
				  for update`, tenantID).Scan(&secretEnc, &enabled, &lastUsedStep)
				if errors.Is(err, pgx.ErrNoRows) || (err == nil && !enabled) {
					return validationError("2FA exigido mas não configurado pelo tenant")
				}
				if err != nil {
					return err
				}

				rawSecret, err := auth.DecryptFieldAAD(s.fieldKey, secretEnc, budget2FAAAD(tenantID))
				if err != nil {
					return fmt.Errorf("ops: decifrar segredo totp: %w", err)
				}

				step, ok := verifyTotp(rawSecret, otpCode, time.Now().UTC(), totpDefaultWin)
				if !ok {
					return wrongCodeError{msg: "código 2FA inválido"}
				}
				if step <= lastUsedStep {
					return wrongCodeError{msg: "código 2FA já utilizado"}
				}

				if _, err := tx.Exec(ctx, `
				  update tenant_budget_2fa
				  set last_used_step = $2, updated_at = now()
				  where tenant_id = $1::uuid`, tenantID, step); err != nil {
					return err
				}
				secondFactorVerified = true
			}

			return tx.QueryRow(ctx, `
			  update budgets set status = $2, updated_at = now()
			  where id = $1::uuid
			  returning code, status`, budgetID, status).Scan(&code, &newStatus)
		})
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		if err != nil {
			return nil, err
		}
		return map[string]any{
			"accepted": true, "budget_code": code, "status": newStatus,
			"second_factor_verified": secondFactorVerified,
			"submitted_at":           time.Now().UTC().Format(time.RFC3339),
		}, nil

	case "quote_supplier":
		itemID := strings.TrimSpace(toText(payload["item_id"]))
		if itemID == "" {
			return nil, validationError("item_id é obrigatório")
		}
		unitPrice := toFloat(payload["unit_price"])
		leadDays := int(toFloat(payload["lead_days"]))
		if unitPrice < 0 || leadDays < 0 {
			return nil, validationError("unit_price e lead_days não podem ser negativos")
		}
		var code string
		err := s.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
			// A identidade do fornecedor vem do CONVITE. Aceitar supplier_name do
			// payload deixava um convidado sobrescrever a proposta de outro.
			var acquisitionID, tenantID, supplier string
			if err := tx.QueryRow(ctx, `
			  select a.id::text, a.tenant_id::text, a.code, i.supplier_name
			  from acquisition_invites i
			  join acquisitions a on a.id = i.acquisition_id
			  where i.token_hash = $1 and i.revoked_at is null and i.expires_at > now()`, portalLinkHash(token)).
				Scan(&acquisitionID, &tenantID, &code, &supplier); err != nil {
				return err
			}
			// O item precisa pertencer à aquisição do token.
			var owned bool
			if err := tx.QueryRow(ctx, `
			  select exists (select 1 from acquisition_items where id = $1::uuid and acquisition_id = $2::uuid)`,
				itemID, acquisitionID).Scan(&owned); err != nil {
				return mapWriteError(err)
			}
			if !owned {
				return validationError("item_id não pertence a esta cotação")
			}
			if err := portalQuoteGuard(ctx, tx, acquisitionID); err != nil {
				return err
			}
			_, err := tx.Exec(ctx, `
			  insert into acquisition_quotes
			    (tenant_id, acquisition_id, item_id, supplier_name, unit_price, lead_days, brand_offered, in_stock)
			  values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8)
			  on conflict (item_id, supplier_name) do update set
			    unit_price = excluded.unit_price, lead_days = excluded.lead_days,
			    brand_offered = excluded.brand_offered, in_stock = excluded.in_stock,
			    updated_at = now()`,
				tenantID, acquisitionID, itemID, supplier, unitPrice, leadDays,
				toText(payload["brand_offered"]), payload["in_stock"] != false)
			if err != nil {
				return mapWriteError(err)
			}
			return portalSaveTerms(ctx, tx, tenantID, acquisitionID, supplier, payload)
		})
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		if err != nil {
			return nil, err
		}
		return map[string]any{
			"accepted": true, "acquisition_code": code,
			"submitted_at": time.Now().UTC().Format(time.RFC3339),
		}, nil

	default:
		return nil, validationError("este portal é somente leitura")
	}
}

var portalRevokeTables = map[string]string{
	"os":     "service_order_links",
	"budget": "budgets",
}

// RevokePortalToken invalida o token público de uma OS ou orçamento do tenant,
// preservando o registro e a trilha existentes.
func (s *Service) RevokePortalToken(ctx context.Context, scope kxdb.Scope, kind, id string) error {
	kind = strings.TrimSpace(kind)
	table, ok := portalRevokeTables[kind]
	if !ok {
		return validationError("kind inválido: use 'os' ou 'budget'")
	}
	id = strings.TrimSpace(id)
	if _, err := uuid.Parse(id); err != nil {
		return validationError("id inválido")
	}

	query := fmt.Sprintf(
		`update %s set external_token_revoked_at = now(), updated_at = now()
		 where id = $1::uuid and external_token_revoked_at is null`,
		table,
	)
	if kind == "os" {
		// o link da O.S. é a tabela service_order_links: cancela os que ainda valem
		return s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
			tag, err := tx.Exec(ctx, `
			  update service_order_links set cancelled_at = now(), cancelled_by = (select x.id from users x where x.id = $2::uuid)
			   where service_order_id = $1::uuid and cancelled_at is null`, id, scope.UserID.String())
			if err != nil {
				return mapWriteError(err)
			}
			if tag.RowsAffected() > 0 {
				return nil
			}
			// sem link ativo: a O.S. que nunca teve link não tem o que revogar (vale como feito);
			// a que já teve e já foi revogada responde 404, como antes
			var orderExists, hadLinks bool
			if err := tx.QueryRow(ctx, `select exists (select 1 from service_orders where id = $1::uuid),
			                                   exists (select 1 from service_order_links where service_order_id = $1::uuid)`, id).Scan(&orderExists, &hadLinks); err != nil {
				return err
			}
			if !orderExists || hadLinks {
				return ErrNotFound
			}
			return nil
		})
	}

	return s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, query, id)
		if err != nil {
			return mapWriteError(err)
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}

func toText(v any) string {
	if v == nil {
		return ""
	}
	if s, ok := v.(string); ok {
		return s
	}
	return ""
}

func toFloat(v any) float64 {
	if f, ok := v.(float64); ok {
		return f
	}
	return 0
}

type quoteItem struct {
	ID       string  `json:"id"`
	Name     string  `json:"name"`
	SKU      string  `json:"sku"`
	Quantity int     `json:"quantity"`
	MyPrice  float64 `json:"my_price"`
	MyLead   int     `json:"my_lead_days"`
	Quoted   bool    `json:"quoted"`
}

// loadQuoteItems lista os itens da cotação junto com a proposta JÁ enviada por
// ESTE convite — o fornecedor revisa a própria oferta e não enxerga a dos outros.
func loadQuoteItems(ctx context.Context, tx pgx.Tx, inviteTokenHash []byte) ([]quoteItem, error) {
	items := []quoteItem{}
	rows, err := tx.Query(ctx, `
	  select ai.id::text, ai.name, ai.sku, ai.quantity,
	         coalesce(q.unit_price, 0)::float8, coalesce(q.lead_days, 0), (q.id is not null)
	  from acquisition_invites i
	  join acquisition_items ai on ai.acquisition_id = i.acquisition_id
	  left join acquisition_quotes q
	         on q.item_id = ai.id and q.supplier_name = i.supplier_name
	  where i.token_hash = $1 and i.revoked_at is null and i.expires_at > now()
	  order by ai.created_at`, inviteTokenHash)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var it quoteItem
		if err := rows.Scan(&it.ID, &it.Name, &it.SKU, &it.Quantity, &it.MyPrice, &it.MyLead, &it.Quoted); err != nil {
			return nil, err
		}
		items = append(items, it)
	}
	return items, rows.Err()
}
