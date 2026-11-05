package metrics

// GET /today (shape 3.4): summary dos agg_* + vehicle_state, attention
// (health < 60 ou blocked, ordenado por health asc) com o Vehicle completo,
// últimos 20 checklists aceitos e alertas abertos. freshness_s é REAL:
// now − tenant_data_version.updated_at (nunca fixo).

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/httpx"
)

func (h *API) GetToday(ctx context.Context, request genapi.GetTodayRequestObject) (genapi.GetTodayResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.GetToday401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !canViewDashboards(p) {
		return genapi.GetTodaydefaultApplicationProblemPlusJSONResponse{
			StatusCode: 403, Body: problemOf(ErrForbidden)}, nil
	}
	units, err := scopeFilter(p, request.Params.Unit)
	if err != nil {
		return genapi.GetTodaydefaultApplicationProblemPlusJSONResponse{
			StatusCode: 403, Body: problemOf(err)}, nil
	}

	now := time.Now().UTC()
	out := genapi.TodayResponse{
		GeneratedAt:      now,
		Attention:        []genapi.AttentionItem{},
		RecentChecklists: []genapi.RecentChecklist{},
		AlertsOpen:       []genapi.Alert{},
	}
	if units != nil && len(units) == 0 {
		return genapi.GetToday200JSONResponse(out), nil // escopo sem unidades
	}

	var versionUpdatedAt time.Time
	err = h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		tenant := p.ActiveTenantID
		totals, err := q.GetTodayChecklistTotals(ctx, dbgen.GetTodayChecklistTotalsParams{
			TenantID: tenant, UnitIds: units,
		})
		if err != nil {
			return fmt.Errorf("today: totais: %w", err)
		}
		counts, err := q.GetTodayVehicleCounts(ctx, dbgen.GetTodayVehicleCountsParams{
			TenantID: tenant, UnitIds: units,
		})
		if err != nil {
			return fmt.Errorf("today: veículos: %w", err)
		}
		critical, err := q.GetTodayNCOpenCritical(ctx, dbgen.GetTodayNCOpenCriticalParams{
			TenantID: tenant, UnitIds: units,
		})
		if err != nil {
			return fmt.Errorf("today: nc críticas: %w", err)
		}
		out.Summary = genapi.TodaySummary{
			ChecklistsToday: int(totals.ChecklistsToday),
			Expected:        int(counts.Expected),
			RejectedToday:   int(totals.RejectedToday),
			CriticalNcOpen:  int(critical),
			VehiclesBlocked: int(counts.VehiclesBlocked),
			VehiclesOverdue: int(counts.VehiclesOverdue),
		}

		attention, err := q.ListVehicleStateAttention(ctx, dbgen.ListVehicleStateAttentionParams{
			TenantID: tenant, UnitIds: units, Lim: 20,
		})
		if err != nil {
			return fmt.Errorf("today: attention: %w", err)
		}
		for _, st := range attention {
			item, err := mapAttentionItem(ctx, q, p, st)
			if err != nil {
				return err
			}
			out.Attention = append(out.Attention, item)
		}

		recent, err := q.ListRecentChecklists(ctx, dbgen.ListRecentChecklistsParams{
			TenantID: tenant, UnitIds: units,
		})
		if err != nil {
			return fmt.Errorf("today: recentes: %w", err)
		}
		for _, r := range recent {
			item := genapi.RecentChecklist{
				Id:           r.ID,
				Result:       genapi.ChecklistResult(r.Result),
				CompletedAt:  r.CompletedAt.Time,
				VehiclePlate: r.VehiclePlate,
				UnitName:     r.UnitName,
			}
			if r.InspectorName.Valid {
				item.InspectorName = &r.InspectorName.String
			}
			out.RecentChecklists = append(out.RecentChecklists, item)
		}

		alerts, err := q.ListAlerts(ctx, dbgen.ListAlertsParams{
			TenantID: tenant, UnitIds: units, Status: pgtype.Text{String: "triggered", Valid: true}, Lim: 20,
		})
		if err != nil {
			return fmt.Errorf("today: alertas: %w", err)
		}
		mapped, err := mapAlertsEnriched(ctx, q, alerts)
		if err != nil {
			return err
		}
		out.AlertsOpen = mapped

		dv, err := q.GetTenantDataVersion(ctx, tenant)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
			// tenant sem dados ainda: versão 0, freshness 0
		case err != nil:
			return fmt.Errorf("today: data version: %w", err)
		default:
			out.DataVersion = dv.Version
			versionUpdatedAt = dv.UpdatedAt.Time
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	if !versionUpdatedAt.IsZero() {
		out.FreshnessS = float32(time.Since(versionUpdatedAt).Seconds())
		if out.FreshnessS < 0 {
			out.FreshnessS = 0
		}
	}
	return genapi.GetToday200JSONResponse(out), nil
}

// mapAttentionItem monta o item de attention: Vehicle completo, reason =
// label do maior health_component e ações sugeridas pelo estado.
func mapAttentionItem(ctx context.Context, q *dbgen.Queries, p httpx.Principal, st dbgen.VehicleState) (genapi.AttentionItem, error) {
	v, err := q.GetVehicle(ctx, st.VehicleID)
	if err != nil {
		return genapi.AttentionItem{}, fmt.Errorf("today: vehicle do attention: %w", err)
	}
	var components []HealthComponent
	_ = json.Unmarshal(st.HealthComponents, &components)

	reason := ""
	if st.Blocked {
		reason = "Veículo bloqueado"
	}
	worst := 0
	for _, c := range components {
		if c.Delta < worst {
			worst = c.Delta
			reason = c.Label
		}
	}
	if reason == "" {
		reason = "Health score abaixo de 60"
	}

	return genapi.AttentionItem{
		Vehicle:     mapVehicle(v),
		HealthScore: int(st.HealthScore),
		Reason:      reason,
		Actions:     attentionActions(p, st.Blocked),
	}, nil
}

func attentionActions(p httpx.Principal, blocked bool) []genapi.TodayAction {
	actions := []genapi.TodayAction{genapi.OpenChecklist}
	if !p.HasRole(genapi.MembershipRoleManager, genapi.MembershipRoleTenantAdmin) {
		return actions
	}
	actions = append(actions, genapi.CreateWorkOrder)
	if blocked {
		actions = append(actions, genapi.Unblock)
	} else {
		actions = append(actions, genapi.Block)
	}
	return actions
}

// mapAlertsEnriched resolve rule_name e subject_label (placa/nome legível).
func mapAlertsEnriched(ctx context.Context, q *dbgen.Queries, alerts []dbgen.Alert) ([]genapi.Alert, error) {
	out := make([]genapi.Alert, 0, len(alerts))
	for _, a := range alerts {
		var ruleName *string
		if a.RuleID != nil {
			if rule, err := q.GetAlertRule(ctx, *a.RuleID); err == nil {
				ruleName = &rule.Name
			}
		}
		subjectLabel := resolveSubjectLabel(ctx, q, a)
		out = append(out, mapAlert(a, ruleName, subjectLabel))
	}
	return out, nil
}

func resolveSubjectLabel(ctx context.Context, q *dbgen.Queries, a dbgen.Alert) *string {
	switch a.SubjectType {
	case "vehicle":
		if v, err := q.GetVehicle(ctx, a.SubjectID); err == nil {
			return &v.Plate
		}
	case "unit":
		if u, err := q.GetUnit(ctx, a.SubjectID); err == nil {
			return &u.Name
		}
	case "category":
		if c, err := q.GetNCCategory(ctx, a.SubjectID); err == nil {
			return &c.Label
		}
	}
	return nil
}
