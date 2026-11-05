package metrics

// GET /vehicles/{id}/health e /vehicles/{id}/timeline (Parte 3.4). Authz
// alinhada ao GetVehicle do catálogo: qualquer papel de tenant com escopo
// (unit-scoped só enxerga veículos das suas unidades; fora do escopo → 404).

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/httpx"
)

// vehicleInScope lê o veículo (RLS filtra tenant) e aplica o escopo de
// unidade do catálogo: fora do escopo → ErrNotFound (não vaza existência).
func (h *API) vehicleInScope(ctx context.Context, p httpx.Principal, q *dbgen.Queries, id uuid.UUID) (dbgen.Vehicle, error) {
	v, err := q.GetVehicle(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return v, ErrNotFound
	}
	if err != nil {
		return v, fmt.Errorf("vehicle: ler: %w", err)
	}
	if !isTenantWide(p) {
		inScope := false
		if v.UnitID != nil {
			for _, uid := range p.Scope.UnitIDs {
				if uid == *v.UnitID {
					inScope = true
					break
				}
			}
		}
		if !inScope {
			return v, ErrNotFound
		}
	}
	return v, nil
}

func (h *API) GetVehicleHealth(ctx context.Context, request genapi.GetVehicleHealthRequestObject) (genapi.GetVehicleHealthResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.GetVehicleHealth401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	out := genapi.VehicleHealth{VehicleId: request.Id, Components: []genapi.HealthComponent{}}
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		if _, err := h.vehicleInScope(ctx, p, q, request.Id); err != nil {
			return err
		}
		st, err := q.GetVehicleState(ctx, request.Id)
		if errors.Is(err, pgx.ErrNoRows) {
			// Consumidor ainda não processou este veículo: computa ao vivo
			// (read-only, sem persistir) para o endpoint nunca 404ar.
			calc, err := h.svc.computeVehicleState(ctx, q, p.ActiveTenantID, request.Id)
			if err != nil {
				return err
			}
			if !calc.Found {
				return ErrNotFound
			}
			out.HealthScore = calc.HealthScore
			out.Blocked = calc.Blocked
			out.OpenNc = intPtr(calc.OpenNC)
			out.OpenNcCritical = intPtr(calc.OpenNCCritical)
			if calc.LastChecklistAt.Valid {
				out.LastChecklistAt = &calc.LastChecklistAt.Time
			}
			if calc.LastResult.Valid {
				r := genapi.ChecklistResult(calc.LastResult.String)
				out.LastResult = &r
			}
			for _, c := range calc.Components {
				out.Components = append(out.Components, genapi.HealthComponent{
					Kind: c.Kind, Label: c.Label, Delta: c.Delta,
				})
			}
			return nil
		}
		if err != nil {
			return fmt.Errorf("health: state: %w", err)
		}
		out.HealthScore = int(st.HealthScore)
		out.Blocked = st.Blocked
		out.OpenNc = intPtr(int(st.OpenNc))
		out.OpenNcCritical = intPtr(int(st.OpenNcCritical))
		out.DataVersion = st.DataVersion
		if st.LastChecklistAt.Valid {
			out.LastChecklistAt = &st.LastChecklistAt.Time
		}
		if st.LastResult.Valid {
			r := genapi.ChecklistResult(st.LastResult.String)
			out.LastResult = &r
		}
		var components []HealthComponent
		_ = json.Unmarshal(st.HealthComponents, &components)
		for _, c := range components {
			out.Components = append(out.Components, genapi.HealthComponent{
				Kind: c.Kind, Label: c.Label, Delta: c.Delta,
			})
		}
		return nil
	})
	if errors.Is(err, ErrNotFound) {
		return genapi.GetVehicleHealth404ApplicationProblemPlusJSONResponse{
			NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
				problemOf(ErrNotFound))}, nil
	}
	if err != nil {
		return nil, err
	}
	return genapi.GetVehicleHealth200JSONResponse(out), nil
}

func intPtr(i int) *int { return &i }

// timelineTypes: tipos do catálogo que entram na linha do tempo do veículo
// (vehicle.state e metrics.updated são projeções derivadas — não entram).
var timelineTypes = map[string]bool{
	"checklist.submitted":      true,
	"nonconformity.opened":     true,
	"nonconformity.resolved":   true,
	"nonconformity.dismissed":  true,
	"vehicle.blocked":          true,
	"vehicle.unblocked":        true,
	"work_order.created":       true,
	"work_order.done":          true,
	"alert.triggered":          true,
}

func (h *API) GetVehicleTimeline(ctx context.Context, request genapi.GetVehicleTimelineRequestObject) (genapi.GetVehicleTimelineResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.GetVehicleTimeline401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	limit := 50
	if request.Params.Limit != nil && *request.Params.Limit > 0 && *request.Params.Limit <= 200 {
		limit = *request.Params.Limit
	}
	var cursorSeq *int64
	if request.Params.Cursor != nil && *request.Params.Cursor != "" {
		n, err := strconv.ParseInt(*request.Params.Cursor, 10, 64)
		if err != nil {
			return genapi.GetVehicleTimelinedefaultApplicationProblemPlusJSONResponse{
				StatusCode: 400, Body: problemOf(fieldErr("cursor", "cursor inválido"))}, nil
		}
		cursorSeq = &n
	}

	page := genapi.VehicleTimelinePage{Items: []genapi.TimelineEvent{}}
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		if _, err := h.vehicleInScope(ctx, p, q, request.Id); err != nil {
			return err
		}
		var cursor pgtype.Int8
		if cursorSeq != nil {
			cursor = pgtype.Int8{Int64: *cursorSeq, Valid: true}
		}
		rows, err := q.ListVehicleTimeline(ctx, dbgen.ListVehicleTimelineParams{
			TenantID: p.ActiveTenantID, VehicleID: request.Id,
			CursorSeq: cursor, Lim: int32(limit),
		})
		if err != nil {
			return fmt.Errorf("timeline: %w", err)
		}
		for _, ev := range rows {
			if !timelineTypes[ev.Type] {
				continue
			}
			page.Items = append(page.Items, mapTimelineEvent(ev))
		}
		if len(rows) == limit && len(page.Items) > 0 {
			next := strconv.FormatInt(rows[len(rows)-1].Seq, 10)
			page.NextCursor = &next
		}
		return nil
	})
	if errors.Is(err, ErrNotFound) {
		return genapi.GetVehicleTimeline404ApplicationProblemPlusJSONResponse{
			NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
				problemOf(ErrNotFound))}, nil
	}
	if err != nil {
		return nil, err
	}
	return genapi.GetVehicleTimeline200JSONResponse(page), nil
}

// mapTimelineEvent traduz o evento do outbox para o TimelineEvent do
// contrato (description legível pt-BR por tipo).
func mapTimelineEvent(ev dbgen.Event) genapi.TimelineEvent {
	out := genapi.TimelineEvent{
		Type:       ev.Type,
		OccurredAt: ev.OccurredAt.Time,
	}
	var payload map[string]any
	_ = json.Unmarshal(ev.Payload, &payload)

	getUUID := func(key string) *uuid.UUID {
		s, _ := payload[key].(string)
		if s == "" {
			return nil
		}
		if id, err := uuid.Parse(s); err == nil {
			return &id
		}
		return nil
	}

	switch ev.Type {
	case "checklist.submitted":
		id := ev.AggregateID
		out.ChecklistId = &id
		if r, _ := payload["result"].(string); r != "" {
			res := genapi.ChecklistResult(r)
			out.Result = &res
		}
		d := "Checklist " + checklistResultLabel(fmt.Sprint(payload["result"]))
		out.Description = &d
	case "nonconformity.opened", "nonconformity.resolved", "nonconformity.dismissed":
		id := ev.AggregateID
		out.NonconformityId = &id
		if s, _ := payload["severity"].(string); s != "" {
			sev := genapi.Severity(s)
			out.Severity = &sev
		}
		var d string
		switch ev.Type {
		case "nonconformity.opened":
			d = "NC aberta: " + fmt.Sprint(payload["item_code"])
		case "nonconformity.resolved":
			d = "NC resolvida"
		default:
			d = "NC dispensada"
		}
		out.Description = &d
	case "vehicle.blocked":
		d := "Veículo bloqueado"
		if r, _ := payload["reason"].(string); r != "" {
			d = "Veículo bloqueado: " + r
		}
		out.Description = &d
	case "vehicle.unblocked":
		d := "Veículo desbloqueado"
		out.Description = &d
	case "work_order.created", "work_order.done":
		if id := getUUID("work_order_id"); id != nil {
			out.WorkOrderId = id
		}
		if ev.AggregateType == "wo" {
			id := ev.AggregateID
			out.WorkOrderId = &id
		}
		d := "Ordem de serviço criada"
		if ev.Type == "work_order.done" {
			d = "Ordem de serviço concluída"
		}
		out.Description = &d
	case "alert.triggered":
		d := "Alerta disparado"
		if alert, ok := payload["alert"].(map[string]any); ok {
			if rn, _ := alert["rule_name"].(string); rn != "" {
				d = "Alerta: " + rn
			}
		}
		out.Description = &d
	default:
		d := ev.Type
		out.Description = &d
	}
	return out
}

func checklistResultLabel(result string) string {
	switch result {
	case "approved":
		return "aprovado"
	case "approved_with_restrictions":
		return "aprovado com restrições"
	case "rejected":
		return "rejeitado"
	}
	return result
}
