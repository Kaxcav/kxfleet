package metrics

// POST /dashboards/{id}/query (shape 3.4): widgets calculados SÓ sobre
// agg_checklists_daily / agg_nc_daily / agg_vehicle_daily (+ dimensões para
// labels). Cache Redis por dash:{tenant}:{id}:{filtersHash}:{dataVersion}
// com TTL de 10 min — a data_version na chave invalida na hora a cada novo
// dado; o TTL é o backstop. generated_at e freshness_s são recomputados em
// toda resposta (cache guarda só o map de results).
//
// group_by é validado e entra no hash do cache, mas o agrupamento de cada
// widget é fixo pelo seu id (decisão #26). A falha de um widget vira
// {error: Problem} dentro de results, sem derrubar os demais.

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"sort"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/redis/go-redis/v9"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/httpx"
)

const dashboardCacheTTL = 10 * time.Minute

func (h *API) QueryDashboard(ctx context.Context, request genapi.QueryDashboardRequestObject) (genapi.QueryDashboardResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.QueryDashboard401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !canViewDashboards(p) {
		return genapi.QueryDashboarddefaultApplicationProblemPlusJSONResponse{
			StatusCode: 403, Body: problemOf(ErrForbidden)}, nil
	}
	if request.Body == nil {
		return genapi.QueryDashboard400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("body", "corpo ausente")))}, nil
	}
	body := request.Body
	from := body.From.Time
	to := body.To.Time
	if to.Before(from) {
		return genapi.QueryDashboard400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("to", "to deve ser >= from")))}, nil
	}

	// unit_ids efetivas = filtro do request ∩ escopo do principal.
	unitIDs, err := h.effectiveUnitIDs(p, body.UnitIds)
	if err != nil {
		return genapi.QueryDashboarddefaultApplicationProblemPlusJSONResponse{
			StatusCode: 403, Body: problemOf(err)}, nil
	}

	out := genapi.DashboardQueryResponse{
		GeneratedAt: time.Now().UTC(),
		Results:     map[string]genapi.WidgetResult{},
	}
	if unitIDs != nil && len(unitIDs) == 0 {
		return genapi.QueryDashboard200JSONResponse(out), nil // escopo sem unidades
	}

	var dataVersion int64
	var versionUpdatedAt time.Time
	err = h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		dv, err := q.GetTenantDataVersion(ctx, p.ActiveTenantID)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
		case err != nil:
			return fmt.Errorf("dashboard: data version: %w", err)
		default:
			dataVersion = dv.Version
			versionUpdatedAt = dv.UpdatedAt.Time
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	out.DataVersion = dataVersion
	if !versionUpdatedAt.IsZero() {
		out.FreshnessS = max32(float32(time.Since(versionUpdatedAt).Seconds()), 0)
	}

	filtersHash := hashFilters(body, unitIDs)
	cacheKey := fmt.Sprintf("dash:%s:%s:%s:%d", p.ActiveTenantID, request.Id, filtersHash, dataVersion)
	if h.svc.redis != nil {
		if cached, err := h.svc.redis.Get(ctx, cacheKey).Bytes(); err == nil {
			var results map[string]genapi.WidgetResult
			if json.Unmarshal(cached, &results) == nil && results != nil {
				out.Results = results
				return genapi.QueryDashboard200JSONResponse(out), nil
			}
		} else if !errors.Is(err, redis.Nil) {
			// Cache é best effort: falha de Redis nunca derruba a query.
			slog.WarnContext(ctx, "dashboard: cache get falhou", "err", err)
		}
	}

	results := h.computeWidgets(ctx, p, from, to, unitIDs, body.Widgets)
	out.Results = results

	if h.svc.redis != nil {
		if b, err := json.Marshal(results); err == nil {
			if err := h.svc.redis.Set(ctx, cacheKey, b, dashboardCacheTTL).Err(); err != nil {
				slog.WarnContext(ctx, "dashboard: cache set falhou", "err", err)
			}
		}
	}
	return genapi.QueryDashboard200JSONResponse(out), nil
}

// effectiveUnitIDs cruza o filtro do request com o escopo do principal.
func (h *API) effectiveUnitIDs(p httpx.Principal, requested *[]uuid.UUID) ([]uuid.UUID, error) {
	var scope []uuid.UUID // nil = tenant-wide
	if !isTenantWide(p) {
		scope = p.Scope.UnitIDs
	}
	if requested == nil || len(*requested) == 0 {
		return scope, nil
	}
	if scope == nil {
		return *requested, nil
	}
	allowed := map[uuid.UUID]bool{}
	for _, id := range scope {
		allowed[id] = true
	}
	out := []uuid.UUID{}
	for _, id := range *requested {
		if !allowed[id] {
			return nil, ErrForbidden
		}
		out = append(out, id)
	}
	return out, nil
}

func hashFilters(body *genapi.DashboardQueryRequest, unitIDs []uuid.UUID) string {
	parts := []string{
		body.From.String(), body.To.String(),
	}
	if body.GroupBy != nil {
		parts = append(parts, string(*body.GroupBy))
	}
	ids := make([]string, 0, len(unitIDs))
	for _, id := range unitIDs {
		ids = append(ids, id.String())
	}
	sort.Strings(ids)
	parts = append(parts, ids...)
	widgets := make([]string, 0, len(body.Widgets))
	for _, w := range body.Widgets {
		widgets = append(widgets, string(w))
	}
	sort.Strings(widgets)
	parts = append(parts, widgets...)
	sum := sha256.Sum256([]byte(fmt.Sprintf("%v", parts)))
	return hex.EncodeToString(sum[:8])
}

// --- widgets ---------------------------------------------------------------------

// computeWidgets carrega os ranges de agregados uma vez e calcula cada
// widget de forma independente: erro em um vira WidgetResult{Error}.
func (h *API) computeWidgets(ctx context.Context, p httpx.Principal, from, to time.Time, unitIDs []uuid.UUID, widgets []genapi.WidgetId) map[string]genapi.WidgetResult {
	results := map[string]genapi.WidgetResult{}
	for _, w := range widgets {
		results[string(w)] = h.computeWidget(ctx, p, w, from, to, unitIDs)
	}
	return results
}

func (h *API) computeWidget(ctx context.Context, p httpx.Principal, w genapi.WidgetId, from, to time.Time, unitIDs []uuid.UUID) genapi.WidgetResult {
	data, wtype, err := h.widgetData(ctx, p, w, from, to, unitIDs)
	if err != nil {
		prob := problemOf(err)
		return genapi.WidgetResult{Error: &prob}
	}
	return genapi.WidgetResult{Type: &wtype, Data: &data}
}

func (h *API) widgetData(ctx context.Context, p httpx.Principal, w genapi.WidgetId, from, to time.Time, unitIDs []uuid.UUID) (map[string]interface{}, genapi.WidgetResultType, error) {
	var out map[string]interface{}
	var wtype genapi.WidgetResultType
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		tenant := p.ActiveTenantID
		rangeChecklists := func() ([]dbgen.AggChecklistsDaily, error) {
			return q.GetAggChecklistsRange(ctx, dbgen.GetAggChecklistsRangeParams{
				TenantID: tenant, UnitIds: unitIDs,
				FromDay: pgtype.Date{Time: from, Valid: true},
				ToDay:   pgtype.Date{Time: to, Valid: true},
			})
		}
		rangeNC := func() ([]dbgen.AggNcDaily, error) {
			return q.GetAggNCRange(ctx, dbgen.GetAggNCRangeParams{
				TenantID: tenant, UnitIds: unitIDs,
				FromDay: pgtype.Date{Time: from, Valid: true},
				ToDay:   pgtype.Date{Time: to, Valid: true},
			})
		}
		sum := func(rows []dbgen.AggChecklistsDaily, f func(dbgen.AggChecklistsDaily) int32) int64 {
			var n int64
			for _, r := range rows {
				n += int64(f(r))
			}
			return n
		}

		switch w {
		case genapi.KpiTotal, genapi.KpiApproved, genapi.KpiRejected:
			rows, err := rangeChecklists()
			if err != nil {
				return err
			}
			var n int64
			switch w {
			case genapi.KpiTotal:
				n = sum(rows, func(r dbgen.AggChecklistsDaily) int32 { return r.Total })
			case genapi.KpiApproved:
				n = sum(rows, func(r dbgen.AggChecklistsDaily) int32 { return r.Approved })
			case genapi.KpiRejected:
				n = sum(rows, func(r dbgen.AggChecklistsDaily) int32 { return r.Rejected })
			}
			out = map[string]interface{}{"value": n}
			wtype = genapi.Kpi

		case genapi.KpiDaysBetween:
			rows, err := rangeChecklists()
			if err != nil {
				return err
			}
			s := sum(rows, func(r dbgen.AggChecklistsDaily) int32 { return r.DaysBetweenSum })
			c := sum(rows, func(r dbgen.AggChecklistsDaily) int32 { return r.DaysBetweenCount })
			var avg float64
			if c > 0 {
				avg = float64(s) / float64(c)
			}
			out = map[string]interface{}{"value": avg}
			wtype = genapi.Kpi

		case genapi.KpiNc, genapi.KpiNcIndex:
			ncRows, err := rangeNC()
			if err != nil {
				return err
			}
			var opened int64
			for _, r := range ncRows {
				opened += int64(r.Opened)
			}
			if w == genapi.KpiNc {
				out = map[string]interface{}{"value": opened}
				wtype = genapi.Kpi
				return nil
			}
			clRows, err := rangeChecklists()
			if err != nil {
				return err
			}
			total := sum(clRows, func(r dbgen.AggChecklistsDaily) int32 { return r.Total })
			var index float64
			if total > 0 {
				index = float64(opened) / float64(total)
			}
			out = map[string]interface{}{"value": index}
			wtype = genapi.Kpi

		case genapi.KpiNcMonth:
			// NCs do mês corrente no fuso do tenant (independe de from/to).
			tz, err := q.GetTenantTimezone(ctx, tenant)
			if err != nil {
				return err
			}
			loc, err := time.LoadLocation(tz)
			if err != nil {
				loc = tenantLocationFallback
			}
			now := time.Now().In(loc)
			first := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, loc)
			ncRows, err := q.GetAggNCRange(ctx, dbgen.GetAggNCRangeParams{
				TenantID: tenant, UnitIds: unitIDs,
				FromDay: pgtype.Date{Time: first, Valid: true},
				ToDay:   pgtype.Date{Time: now, Valid: true},
			})
			if err != nil {
				return err
			}
			var opened int64
			for _, r := range ncRows {
				opened += int64(r.Opened)
			}
			out = map[string]interface{}{"value": opened}
			wtype = genapi.Kpi

		case genapi.ResultBreakdown:
			rows, err := rangeChecklists()
			if err != nil {
				return err
			}
			var approved, restricted, rejected int64
			for _, r := range rows {
				approved += int64(r.Approved)
				restricted += int64(r.ApprovedRestricted)
				rejected += int64(r.Rejected)
			}
			out = map[string]interface{}{"rows": []map[string]interface{}{
				{"result": "approved", "n": approved},
				{"result": "approved_with_restrictions", "n": restricted},
				{"result": "rejected", "n": rejected},
			}}
			wtype = genapi.Series

		case genapi.ByUnit:
			rows, err := rangeChecklists()
			if err != nil {
				return err
			}
			type acc struct{ total, approved, restricted, rejected int64 }
			byUnit := map[uuid.UUID]*acc{}
			for _, r := range rows {
				a := byUnit[r.UnitID]
				if a == nil {
					a = &acc{}
					byUnit[r.UnitID] = a
				}
				a.total += int64(r.Total)
				a.approved += int64(r.Approved)
				a.restricted += int64(r.ApprovedRestricted)
				a.rejected += int64(r.Rejected)
			}
			rowsOut := []map[string]interface{}{}
			for unitID, a := range byUnit {
				name := ""
				if u, err := q.GetUnit(ctx, unitID); err == nil {
					name = u.Name
				}
				rowsOut = append(rowsOut, map[string]interface{}{
					"unit_id": unitID.String(), "unit_name": name,
					"total": a.total, "approved": a.approved,
					"approved_restricted": a.restricted, "rejected": a.rejected,
				})
			}
			sort.Slice(rowsOut, func(i, j int) bool {
				return rowsOut[i]["unit_id"].(string) < rowsOut[j]["unit_id"].(string)
			})
			out = map[string]interface{}{"rows": rowsOut}
			wtype = genapi.Series

		case genapi.NcByType:
			ncRows, err := rangeNC()
			if err != nil {
				return err
			}
			type acc struct{ opened, resolved, critical int64 }
			byCat := map[uuid.UUID]*acc{}
			for _, r := range ncRows {
				a := byCat[r.NcCategoryID]
				if a == nil {
					a = &acc{}
					byCat[r.NcCategoryID] = a
				}
				a.opened += int64(r.Opened)
				a.resolved += int64(r.Resolved)
				a.critical += int64(r.Critical)
			}
			rowsOut := []map[string]interface{}{}
			for catID, a := range byCat {
				label := "Sem categoria"
				if catID != uuid.Nil {
					if c, err := q.GetNCCategory(ctx, catID); err == nil {
						label = c.Label
					}
				}
				rowsOut = append(rowsOut, map[string]interface{}{
					"nc_category_id": catID.String(), "label": label,
					"opened": a.opened, "resolved": a.resolved, "critical": a.critical,
				})
			}
			sort.Slice(rowsOut, func(i, j int) bool {
				return rowsOut[i]["opened"].(int64) > rowsOut[j]["opened"].(int64)
			})
			out = map[string]interface{}{"rows": rowsOut}
			wtype = genapi.Series

		case genapi.NcByPeriod:
			ncRows, err := rangeNC()
			if err != nil {
				return err
			}
			type acc struct{ opened, resolved int64 }
			byDay := map[string]*acc{}
			for _, r := range ncRows {
				day := r.Day.Time.Format("2006-01-02")
				a := byDay[day]
				if a == nil {
					a = &acc{}
					byDay[day] = a
				}
				a.opened += int64(r.Opened)
				a.resolved += int64(r.Resolved)
			}
			days := make([]string, 0, len(byDay))
			for d := range byDay {
				days = append(days, d)
			}
			sort.Strings(days)
			rowsOut := []map[string]interface{}{}
			for _, d := range days {
				rowsOut = append(rowsOut, map[string]interface{}{
					"day": d, "opened": byDay[d].opened, "resolved": byDay[d].resolved,
				})
			}
			out = map[string]interface{}{"rows": rowsOut}
			wtype = genapi.Series

		case genapi.NcIndexByVehicle:
			ncRows, err := rangeNC()
			if err != nil {
				return err
			}
			vRows, err := q.GetAggVehicleDailyRange(ctx, dbgen.GetAggVehicleDailyRangeParams{
				TenantID: tenant, UnitIds: unitIDs,
				FromDay: pgtype.Date{Time: from, Valid: true},
				ToDay:   pgtype.Date{Time: to, Valid: true},
			})
			if err != nil {
				return err
			}
			openedByVehicle := map[uuid.UUID]int64{}
			for _, r := range ncRows {
				openedByVehicle[r.VehicleID] += int64(r.Opened)
			}
			totalByVehicle := map[uuid.UUID]int64{}
			for _, r := range vRows {
				totalByVehicle[r.VehicleID] += int64(r.Total)
			}
			ids := map[uuid.UUID]bool{}
			for id := range openedByVehicle {
				ids[id] = true
			}
			for id := range totalByVehicle {
				ids[id] = true
			}
			rowsOut := []map[string]interface{}{}
			for id := range ids {
				if id == uuid.Nil {
					continue // sentinela "sem veículo" não é linha de ranking
				}
				plate := ""
				if v, err := q.GetVehicle(ctx, id); err == nil {
					plate = v.Plate
				}
				total := totalByVehicle[id]
				opened := openedByVehicle[id]
				var index float64
				if total > 0 {
					index = float64(opened) / float64(total)
				}
				rowsOut = append(rowsOut, map[string]interface{}{
					"vehicle_id": id.String(), "plate": plate,
					"total": total, "nc_opened": opened, "index": index,
				})
			}
			sort.Slice(rowsOut, func(i, j int) bool {
				return rowsOut[i]["index"].(float64) > rowsOut[j]["index"].(float64)
			})
			out = map[string]interface{}{"rows": rowsOut}
			wtype = genapi.Table

		case genapi.ByInspector:
			rows, err := rangeChecklists()
			if err != nil {
				return err
			}
			type acc struct{ total, approved, rejected int64 }
			byInsp := map[uuid.UUID]*acc{}
			for _, r := range rows {
				a := byInsp[r.InspectorUserID]
				if a == nil {
					a = &acc{}
					byInsp[r.InspectorUserID] = a
				}
				a.total += int64(r.Total)
				a.approved += int64(r.Approved)
				a.rejected += int64(r.Rejected)
			}
			rowsOut := []map[string]interface{}{}
			for inspID, a := range byInsp {
				name := "Sem inspetor"
				if inspID != uuid.Nil {
					if u, err := q.GetUser(ctx, inspID); err == nil {
						name = u.Name
					}
				}
				rowsOut = append(rowsOut, map[string]interface{}{
					"inspector_user_id": inspID.String(), "inspector_name": name,
					"total": a.total, "approved": a.approved, "rejected": a.rejected,
				})
			}
			sort.Slice(rowsOut, func(i, j int) bool {
				return rowsOut[i]["total"].(int64) > rowsOut[j]["total"].(int64)
			})
			out = map[string]interface{}{"rows": rowsOut}
			wtype = genapi.Series

		default:
			return fieldErr("widgets", "widget desconhecido: "+string(w))
		}
		return nil
	})
	if err != nil {
		return nil, "", err
	}
	return out, wtype, nil
}

func max32(a, b float32) float32 {
	if a > b {
		return a
	}
	return b
}
