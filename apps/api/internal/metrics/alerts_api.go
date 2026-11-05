package metrics

// Handlers de alertas (Parte 3.4/9): CRUD de alert_rules
// (tenant_admin/partner_admin escrevem; manager+ leem), listagem de alerts
// com filtros, ack (triggered → acknowledged, emite alert.acknowledged) e
// resolve (emite alert.resolved). Mutações de regra auditam
// (metrics.alert_rule_*); ack/resolve não auditam — emitem evento.

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/events"
	"kxfleet/api/internal/platform/httpx"
)

var alertRuleTypes = map[string]bool{
	"no_checklist_days":      true,
	"nc_rate_above_baseline": true,
	"category_spike":         true,
	"critical_nc":            true,
	"vehicle_blocked":        true,
}

// --- regras -----------------------------------------------------------------------

func (h *API) ListAlertRules(ctx context.Context, request genapi.ListAlertRulesRequestObject) (genapi.ListAlertRulesResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.ListAlertRules401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !canManageAlerts(p) {
		return genapi.ListAlertRulesdefaultApplicationProblemPlusJSONResponse{
			StatusCode: 403, Body: problemOf(ErrForbidden)}, nil
	}
	cursor, err := parseUUIDCursor(request.Params.Cursor)
	if err != nil {
		return genapi.ListAlertRulesdefaultApplicationProblemPlusJSONResponse{
			StatusCode: 400, Body: problemOf(err)}, nil
	}
	page := genapi.AlertRulePage{Items: []genapi.AlertRule{}}
	limit := pageLimit(request.Params.Limit)
	err = h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		rows, err := q.ListAlertRules(ctx, dbgen.ListAlertRulesParams{
			TenantID: p.ActiveTenantID, Cursor: cursor, Lim: int32(limit),
		})
		if err != nil {
			return fmt.Errorf("alert rules: listar: %w", err)
		}
		for _, r := range rows {
			page.Items = append(page.Items, mapAlertRule(r))
		}
		if len(rows) == limit {
			next := rows[len(rows)-1].ID.String()
			page.NextCursor = &next
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return genapi.ListAlertRules200JSONResponse(page), nil
}

func (h *API) CreateAlertRule(ctx context.Context, request genapi.CreateAlertRuleRequestObject) (genapi.CreateAlertRuleResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.CreateAlertRule401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !canWriteAlertRules(p) {
		return genapi.CreateAlertRule403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if request.Body == nil {
		return genapi.CreateAlertRule400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("body", "corpo ausente")))}, nil
	}
	in := request.Body
	if err := validateAlertRuleInput(in.Name, string(in.Type), in.Params, in.Channels, in.UnitIds); err != nil {
		return genapi.CreateAlertRule400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(err))}, nil
	}

	var created dbgen.AlertRule
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		if err := validateRuleUnits(ctx, q, in.UnitIds); err != nil {
			return err
		}
		paramsJSON, err := json.Marshal(paramsOrEmpty(in.Params))
		if err != nil {
			return fmt.Errorf("alert rule: params: %w", err)
		}
		channels := channelsOrDefault(in.Channels)
		unitIDs := unitsOrEmpty(in.UnitIds)
		var enabled pgtype.Bool
		if in.Enabled != nil {
			enabled = pgtype.Bool{Bool: *in.Enabled, Valid: true}
		}
		row, err := q.CreateAlertRule(ctx, dbgen.CreateAlertRuleParams{
			TenantID: p.ActiveTenantID, Name: in.Name, Type: string(in.Type),
			Params: paramsJSON, Channels: channels, UnitIds: unitIDs, Enabled: enabled,
		})
		if err != nil {
			return fmt.Errorf("alert rule: criar: %w", err)
		}
		created = row
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "metrics.alert_rule_create",
			"alert_rule", row.ID, map[string]any{"name": in.Name, "type": in.Type}, remoteIP(ctx))
	})
	if err != nil {
		var vErr *ValidationError
		if errors.As(err, &vErr) {
			return genapi.CreateAlertRule400ApplicationProblemPlusJSONResponse{
				BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
					problemOf(vErr))}, nil
		}
		return nil, err
	}
	return genapi.CreateAlertRule201JSONResponse(mapAlertRule(created)), nil
}

func (h *API) GetAlertRule(ctx context.Context, request genapi.GetAlertRuleRequestObject) (genapi.GetAlertRuleResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.GetAlertRule401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !canManageAlerts(p) {
		return genapi.GetAlertRuledefaultApplicationProblemPlusJSONResponse{
			StatusCode: 403, Body: problemOf(ErrForbidden)}, nil
	}
	var rule dbgen.AlertRule
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		r, err := q.GetAlertRule(ctx, request.Id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return fmt.Errorf("alert rule: ler: %w", err)
		}
		rule = r
		return nil
	})
	if errors.Is(err, ErrNotFound) {
		return genapi.GetAlertRule404ApplicationProblemPlusJSONResponse{
			NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
				problemOf(ErrNotFound))}, nil
	}
	if err != nil {
		return nil, err
	}
	return genapi.GetAlertRule200JSONResponse(mapAlertRule(rule)), nil
}

func (h *API) UpdateAlertRule(ctx context.Context, request genapi.UpdateAlertRuleRequestObject) (genapi.UpdateAlertRuleResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.UpdateAlertRule401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !canWriteAlertRules(p) {
		return genapi.UpdateAlertRule403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if request.Body == nil {
		return genapi.UpdateAlertRule400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("body", "corpo ausente")))}, nil
	}
	in := request.Body
	if in.Params != nil && !jsonObject(*in.Params) {
		return genapi.UpdateAlertRule400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("params", "params deve ser um objeto")))}, nil
	}

	var updated dbgen.AlertRule
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		if in.UnitIds != nil {
			if err := validateRuleUnits(ctx, q, in.UnitIds); err != nil {
				return err
			}
		}
		params := dbgen.UpdateAlertRuleParams{ID: request.Id}
		if in.Name != nil {
			params.Name = pgtype.Text{String: *in.Name, Valid: true}
		}
		if in.Params != nil {
			b, err := json.Marshal(*in.Params)
			if err != nil {
				return fmt.Errorf("alert rule: params: %w", err)
			}
			params.Params = b
		}
		if in.Channels != nil {
			params.Channels = notificationChannelsToStrings(*in.Channels)
		}
		if in.UnitIds != nil {
			params.UnitIds = unitsOrEmpty(in.UnitIds)
		}
		if in.Enabled != nil {
			params.Enabled = pgtype.Bool{Bool: *in.Enabled, Valid: true}
		}
		row, err := q.UpdateAlertRule(ctx, params)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return fmt.Errorf("alert rule: atualizar: %w", err)
		}
		updated = row
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "metrics.alert_rule_update",
			"alert_rule", row.ID, map[string]any{"name": in.Name, "enabled": in.Enabled}, remoteIP(ctx))
	})
	if errors.Is(err, ErrNotFound) {
		return genapi.UpdateAlertRule404ApplicationProblemPlusJSONResponse{
			NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
				problemOf(ErrNotFound))}, nil
	}
	var vErr *ValidationError
	if errors.As(err, &vErr) {
		return genapi.UpdateAlertRule400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(vErr))}, nil
	}
	if err != nil {
		return nil, err
	}
	return genapi.UpdateAlertRule200JSONResponse(mapAlertRule(updated)), nil
}

func (h *API) DeleteAlertRule(ctx context.Context, request genapi.DeleteAlertRuleRequestObject) (genapi.DeleteAlertRuleResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.DeleteAlertRule401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !canWriteAlertRules(p) {
		return genapi.DeleteAlertRule403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		// A FK alerts.rule_id é ON DELETE SET NULL (migration 0009): o
		// histórico de alertas sobrevive à regra.
		if _, err := q.GetAlertRule(ctx, request.Id); errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		} else if err != nil {
			return fmt.Errorf("alert rule: ler: %w", err)
		}
		if err := q.DeleteAlertRule(ctx, request.Id); err != nil {
			return fmt.Errorf("alert rule: remover: %w", err)
		}
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "metrics.alert_rule_delete",
			"alert_rule", request.Id, nil, remoteIP(ctx))
	})
	if errors.Is(err, ErrNotFound) {
		return genapi.DeleteAlertRule404ApplicationProblemPlusJSONResponse{
			NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
				problemOf(ErrNotFound))}, nil
	}
	if err != nil {
		return nil, err
	}
	return genapi.DeleteAlertRule204Response{}, nil
}

// --- alerts -----------------------------------------------------------------------

func (h *API) ListAlerts(ctx context.Context, request genapi.ListAlertsRequestObject) (genapi.ListAlertsResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.ListAlerts401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !canManageAlerts(p) {
		return genapi.ListAlertsdefaultApplicationProblemPlusJSONResponse{
			StatusCode: 403, Body: problemOf(ErrForbidden)}, nil
	}
	cursorTS, cursorID, err := parseAlertCursor(request.Params.Cursor)
	if err != nil {
		return genapi.ListAlertsdefaultApplicationProblemPlusJSONResponse{
			StatusCode: 400, Body: problemOf(err)}, nil
	}
	units, err := scopeFilter(p, request.Params.UnitId)
	if err != nil {
		return genapi.ListAlertsdefaultApplicationProblemPlusJSONResponse{
			StatusCode: 403, Body: problemOf(err)}, nil
	}
	limit := pageLimit(request.Params.Limit)
	page := genapi.AlertPage{Items: []genapi.Alert{}}
	if units != nil && len(units) == 0 {
		return genapi.ListAlerts200JSONResponse(page), nil
	}
	err = h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		params := dbgen.ListAlertsParams{
			TenantID: p.ActiveTenantID, UnitIds: units, CursorTs: cursorTS, CursorID: cursorID, Lim: int32(limit),
		}
		if request.Params.Status != nil {
			params.Status = pgtype.Text{String: string(*request.Params.Status), Valid: true}
		}
		if request.Params.Severity != nil {
			params.Severity = pgtype.Text{String: string(*request.Params.Severity), Valid: true}
		}
		rows, err := q.ListAlerts(ctx, params)
		if err != nil {
			return fmt.Errorf("alerts: listar: %w", err)
		}
		mapped, err := mapAlertsEnriched(ctx, q, rows)
		if err != nil {
			return err
		}
		page.Items = mapped
		if len(rows) == limit {
			last := rows[len(rows)-1]
			next := encodeAlertCursor(last.TriggeredAt.Time, last.ID)
			page.NextCursor = &next
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return genapi.ListAlerts200JSONResponse(page), nil
}

// AckAlert/ResolveAlert transitam o alerta com guarda de status na própria
// query (ack: triggered → acknowledged; resolve: triggered|acknowledged →
// resolved) e emitem o evento na mesma tx. Quando a guarda não casa nenhuma
// linha distinguimos 404 (não existe no tenant) de 409 (status incompatível).
func (h *API) AckAlert(ctx context.Context, request genapi.AckAlertRequestObject) (genapi.AckAlertResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.AckAlert401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !canManageAlerts(p) {
		return genapi.AckAlert403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	scopeUnits := alertMutationScope(p)
	if scopeUnits != nil && len(scopeUnits) == 0 {
		return genapi.AckAlert404ApplicationProblemPlusJSONResponse{
			NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
				problemOf(ErrNotFound))}, nil
	}
	var out genapi.Alert
	err := h.svc.inTx(ctx, p, func(tx pgx.Tx, q *dbgen.Queries) error {
		if err := requireAlertScope(ctx, q, p, request.Id); err != nil {
			return err
		}
		row, err := q.AckAlert(ctx, dbgen.AckAlertParams{ID: request.Id, AcknowledgedBy: &p.UserID, ScopeUnitIds: scopeUnits})
		if errors.Is(err, pgx.ErrNoRows) {
			return h.alertTransitionMiss(ctx, q, p, request.Id)
		}
		if err != nil {
			return fmt.Errorf("alert: reconhecer: %w", err)
		}
		mapped, err := mapAlertsEnriched(ctx, q, []dbgen.Alert{row})
		if err != nil {
			return err
		}
		out = mapped[0]
		return events.Emit(ctx, tx, events.Event{
			TenantID: p.ActiveTenantID, Type: "alert.acknowledged",
			AggregateType: "alert", AggregateID: row.ID,
			Payload:     map[string]any{"alert_id": row.ID, "by": p.UserID},
			ActorUserID: &p.UserID,
		})
	})
	if errors.Is(err, ErrNotFound) {
		return genapi.AckAlert404ApplicationProblemPlusJSONResponse{
			NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
				problemOf(ErrNotFound))}, nil
	}
	if errors.Is(err, ErrConflict) {
		return genapi.AckAlert409ApplicationProblemPlusJSONResponse(problemOf(ErrConflict)), nil
	}
	if err != nil {
		return nil, err
	}
	return genapi.AckAlert200JSONResponse(out), nil
}

func (h *API) ResolveAlert(ctx context.Context, request genapi.ResolveAlertRequestObject) (genapi.ResolveAlertResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.ResolveAlert401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !canManageAlerts(p) {
		return genapi.ResolveAlert403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	scopeUnits := alertMutationScope(p)
	if scopeUnits != nil && len(scopeUnits) == 0 {
		return genapi.ResolveAlert404ApplicationProblemPlusJSONResponse{
			NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
				problemOf(ErrNotFound))}, nil
	}
	var out genapi.Alert
	err := h.svc.inTx(ctx, p, func(tx pgx.Tx, q *dbgen.Queries) error {
		if err := requireAlertScope(ctx, q, p, request.Id); err != nil {
			return err
		}
		row, err := q.ResolveAlert(ctx, dbgen.ResolveAlertParams{ID: request.Id, ScopeUnitIds: scopeUnits})
		if errors.Is(err, pgx.ErrNoRows) {
			return h.alertTransitionMiss(ctx, q, p, request.Id)
		}
		if err != nil {
			return fmt.Errorf("alert: resolver: %w", err)
		}
		mapped, err := mapAlertsEnriched(ctx, q, []dbgen.Alert{row})
		if err != nil {
			return err
		}
		out = mapped[0]
		return events.Emit(ctx, tx, events.Event{
			TenantID: p.ActiveTenantID, Type: "alert.resolved",
			AggregateType: "alert", AggregateID: row.ID,
			Payload:     map[string]any{"alert_id": row.ID, "by": p.UserID},
			ActorUserID: &p.UserID,
		})
	})
	if errors.Is(err, ErrNotFound) {
		return genapi.ResolveAlert404ApplicationProblemPlusJSONResponse{
			NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
				problemOf(ErrNotFound))}, nil
	}
	if errors.Is(err, ErrConflict) {
		return genapi.ResolveAlert409ApplicationProblemPlusJSONResponse(problemOf(ErrConflict)), nil
	}
	if err != nil {
		return nil, err
	}
	return genapi.ResolveAlert200JSONResponse(out), nil
}

// alertTransitionMiss distingue "alerta inexistente ou fora do escopo" de
// "status incompatível com a transição" quando o UPDATE guardado não casou linhas.
func (h *API) alertTransitionMiss(ctx context.Context, q *dbgen.Queries, p httpx.Principal, id uuid.UUID) error {
	if err := requireAlertScope(ctx, q, p, id); err != nil {
		return err
	}
	return ErrConflict
}

func alertMutationScope(p httpx.Principal) []uuid.UUID {
	if isTenantWide(p) {
		return nil
	}
	return p.Scope.UnitIDs
}

func alertUnitInScope(p httpx.Principal, unitID *uuid.UUID) bool {
	if isTenantWide(p) {
		return true
	}
	if unitID == nil {
		return false
	}
	for _, id := range p.Scope.UnitIDs {
		if id == *unitID {
			return true
		}
	}
	return false
}

func requireAlertScope(ctx context.Context, q *dbgen.Queries, p httpx.Principal, id uuid.UUID) error {
	alert, err := q.GetAlert(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return fmt.Errorf("alert: ler: %w", err)
	}
	if !alertUnitInScope(p, alert.UnitID) {
		return ErrNotFound
	}
	return nil
}

// --- validação de regras ------------------------------------------------------------

func validateAlertRuleInput(name, ruleType string, params *map[string]interface{}, channels *[]genapi.NotificationChannel, unitIDs *[]uuid.UUID) error {
	if name == "" {
		return fieldErr("name", "nome obrigatório")
	}
	if !alertRuleTypes[ruleType] {
		return fieldErr("type", "tipo de regra inválido")
	}
	if params != nil && !jsonObject(*params) {
		return fieldErr("params", "params deve ser um objeto")
	}
	if channels != nil {
		for _, c := range *channels {
			if !c.Valid() {
				return fieldErr("channels", "canal inválido: "+string(c))
			}
		}
	}
	return nil
}

func jsonObject(m map[string]interface{}) bool { return m != nil }

func paramsOrEmpty(p *map[string]interface{}) map[string]interface{} {
	if p == nil {
		return map[string]interface{}{}
	}
	return *p
}

func channelsOrDefault(c *[]genapi.NotificationChannel) []string {
	if c == nil {
		return []string{"inapp", "push"}
	}
	return notificationChannelsToStrings(*c)
}

func notificationChannelsToStrings(cs []genapi.NotificationChannel) []string {
	out := make([]string, 0, len(cs))
	for _, c := range cs {
		out = append(out, string(c))
	}
	return out
}

func unitsOrEmpty(u *[]uuid.UUID) []uuid.UUID {
	if u == nil {
		return []uuid.UUID{}
	}
	return *u
}

// validateRuleUnits garante que toda unit_id da regra existe no tenant
// (RLS filtra; ausência → 400 e não 404 para não vazar cross-tenant).
func validateRuleUnits(ctx context.Context, q *dbgen.Queries, unitIDs *[]uuid.UUID) error {
	if unitIDs == nil {
		return nil
	}
	for _, id := range *unitIDs {
		if _, err := q.GetUnit(ctx, id); errors.Is(err, pgx.ErrNoRows) {
			return fieldErr("unit_ids", "unidade não encontrada: "+id.String())
		} else if err != nil {
			return fmt.Errorf("alert rule: validar unidade: %w", err)
		}
	}
	return nil
}

// Cursor opaco de alertas sobre a mesma chave da ordenação SQL:
// (triggered_at,id) DESC. O timestamp usa UnixNano para preservar empates.
func encodeAlertCursor(ts time.Time, id uuid.UUID) string {
	return base64.RawURLEncoding.EncodeToString([]byte(fmt.Sprintf("%d|%s", ts.UTC().UnixNano(), id.String())))
}

func parseAlertCursor(c *string) (pgtype.Timestamptz, *uuid.UUID, error) {
	if c == nil || *c == "" {
		return pgtype.Timestamptz{}, nil, nil
	}
	raw, err := base64.RawURLEncoding.DecodeString(*c)
	if err != nil {
		return pgtype.Timestamptz{}, nil, fieldErr("cursor", "cursor inválido")
	}
	tsText, idText, found := strings.Cut(string(raw), "|")
	nanos, err := strconv.ParseInt(tsText, 10, 64)
	if !found || err != nil {
		return pgtype.Timestamptz{}, nil, fieldErr("cursor", "cursor inválido")
	}
	id, err := uuid.Parse(idText)
	if err != nil {
		return pgtype.Timestamptz{}, nil, fieldErr("cursor", "cursor inválido")
	}
	return pgtype.Timestamptz{Time: time.Unix(0, nanos).UTC(), Valid: true}, &id, nil
}

// parseUUIDCursor — cursor keyset por uuid (regras de alerta).
func parseUUIDCursor(c *string) (*uuid.UUID, error) {
	if c == nil || *c == "" {
		return nil, nil
	}
	id, err := uuid.Parse(*c)
	if err != nil {
		return nil, fieldErr("cursor", "cursor inválido")
	}
	return &id, nil
}

// pageLimit — mesma convenção do catálogo (50 default, máx 200).
func pageLimit(l *int) int {
	if l != nil && *l > 0 && *l <= 200 {
		return *l
	}
	return 50
}
