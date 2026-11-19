package ops

import (
	"context"
	"sort"
	"time"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// preventive_overview.go — Visão geral da régua: uma linha por ativo e plano aplicável.

type evalVehicle struct {
	ID, Plate, Fleet, UnitID, UnitName, Kind, Brand, Model string
	KM                                                     int
}

func loadEvalVehicles(ctx context.Context, tx pgx.Tx) ([]evalVehicle, error) {
	rows, err := tx.Query(ctx, `
		select v.id::text, v.plate, coalesce(v.fleet_number, ''), coalesce(v.unit_id::text, ''), coalesce(u.name, ''),
		       v.kind, coalesce(v.brand, ''), coalesce(v.model, ''), coalesce(v.odometer_km, 0)::int
		  from vehicles v left join units u on u.id = v.unit_id
		 order by v.plate`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []evalVehicle
	for rows.Next() {
		var v evalVehicle
		if err := rows.Scan(&v.ID, &v.Plate, &v.Fleet, &v.UnitID, &v.UnitName, &v.Kind, &v.Brand, &v.Model, &v.KM); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

func recordKey(vehicleID, planID string) string { return vehicleID + "|" + planID }

// loadLastRecords lê a última preventiva registrada de cada ativo e plano.
func loadLastRecords(ctx context.Context, tx pgx.Tx) (map[string]preventiveHistory, error) {
	rows, err := tx.Query(ctx, `
		select distinct on (vehicle_id, plan_id) vehicle_id::text, plan_id::text, done_at, coalesce(km, 0)
		  from preventive_records
		 order by vehicle_id, plan_id, done_at desc, created_at desc`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]preventiveHistory{}
	for rows.Next() {
		var vid, pid string
		var d time.Time
		var km int
		if err := rows.Scan(&vid, &pid, &d, &km); err != nil {
			return nil, err
		}
		out[recordKey(vid, pid)] = preventiveHistory{KM: km, Date: d}
	}
	return out, rows.Err()
}

// loadOpenPreventiveOrders devolve, por ativo, a O.S. de preventiva aberta mais recente (id e código).
func loadOpenPreventiveOrders(ctx context.Context, tx pgx.Tx) (map[string][2]string, error) {
	rows, err := tx.Query(ctx, `
		select distinct on (vehicle_id) vehicle_id::text, id::text, code
		  from service_orders
		 where kind = 'preventive' and step not in ('completed', 'cancelled')
		 order by vehicle_id, created_at desc, id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string][2]string{}
	for rows.Next() {
		var vid, id, code string
		if err := rows.Scan(&vid, &id, &code); err != nil {
			return nil, err
		}
		out[vid] = [2]string{id, code}
	}
	return out, rows.Err()
}

// loadOpenPreventiveOrdersByPlan devolve, por ativo e plano (recordKey), a O.S. de preventiva aberta mais recente.
func loadOpenPreventiveOrdersByPlan(ctx context.Context, tx pgx.Tx) (map[string][2]string, error) {
	rows, err := tx.Query(ctx, `
		select distinct on (po.vehicle_id, po.plan_id) po.vehicle_id::text, po.plan_id::text, so.id::text, so.code
		  from preventive_orders po
		  join service_orders so on so.id = po.service_order_id
		 where so.kind = 'preventive' and so.step not in ('completed', 'cancelled')
		 order by po.vehicle_id, po.plan_id, so.created_at desc, so.id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string][2]string{}
	for rows.Next() {
		var vid, pid, id, code string
		if err := rows.Scan(&vid, &pid, &id, &code); err != nil {
			return nil, err
		}
		out[recordKey(vid, pid)] = [2]string{id, code}
	}
	return out, rows.Err()
}

// PreventiveOpenOrder identifica uma O.S. de preventiva aberta do ativo (para vincular outros planos).
type PreventiveOpenOrder struct {
	ID   string `json:"id"`
	Code string `json:"code"`
}

// PreventiveOverview é a resposta de GET /preventive/overview.
type PreventiveOverview struct {
	Ruler             []PreventiveRulerRow           `json:"ruler"`
	Counts            map[string]int                 `json:"counts"`
	Settings          RulerSettingsView              `json:"settings"`
	VehicleOpenOrders map[string]PreventiveOpenOrder `json:"vehicle_open_orders,omitempty"`
}

func rowFromResult(v evalVehicle, plan PlanDetail, last *preventiveHistory, res preventiveResult) PreventiveRulerRow {
	row := PreventiveRulerRow{
		VehicleID: v.ID, VehiclePlate: v.Plate, FleetNumber: v.Fleet, UnitName: v.UnitName,
		PlanID: plan.ID, PlanName: plan.Name, CurrentKM: v.KM,
		NextKM: res.NextKM, RemainingKM: res.RemainingKM, RemainingDays: res.RemainingDays,
		Status: res.Status, DecidedBy: res.DecidedBy,
	}
	if last != nil {
		row.LastDoneDate = dateStr(last.Date)
		if last.KM > 0 {
			km := last.KM
			row.LastDoneKM = &km
		}
	}
	if res.NextDate != nil {
		row.NextDate = dateStr(*res.NextDate)
	}
	return row
}

// buildPreventiveOverview monta as linhas da régua ligando cada O.S. aberta apenas ao plano que a abriu
// (ou ao qual foi vinculada em preventive_orders), expondo à parte a O.S. preventiva aberta do ativo
// para permitir "Vincular a O.S existente" nos demais planos do mesmo ativo.
func buildPreventiveOverview(
	vehicles []evalVehicle,
	plans []PlanDetail,
	records map[string]preventiveHistory,
	openByPlan map[string][2]string,
	openByVehicle map[string][2]string,
	ruler RulerSettings,
	settingsView RulerSettingsView,
	now time.Time,
) PreventiveOverview {
	out := PreventiveOverview{
		Ruler: []PreventiveRulerRow{},
		Counts: map[string]int{
			preventiveEmDia: 0, preventivePrevista: 0, preventivePerto: 0, preventiveVencida: 0, preventiveSemHistorico: 0,
		},
		Settings: settingsView,
	}
	var active []PlanDetail
	for _, p := range plans {
		if p.Enabled {
			active = append(active, p)
		}
	}
	if len(active) == 0 {
		return out
	}
	for _, v := range vehicles {
		matchedVehicle := false
		for _, p := range active {
			if !vehicleMatchesPlan(v.Kind, v.Brand, v.Model, p.VehicleKind, p.BrandModel) {
				continue
			}
			matchedVehicle = true
			var last *preventiveHistory
			if h, ok := records[recordKey(v.ID, p.ID)]; ok {
				hh := h
				last = &hh
			}
			res := classifyPreventive(preventiveInput{
				Intervals: p.intervals(), CurrentKM: v.KM, Last: last, Today: now, Ruler: ruler,
			})
			row := rowFromResult(v, p, last, res)
			if o, ok := openByPlan[recordKey(v.ID, p.ID)]; ok {
				id, code := o[0], o[1]
				row.OpenOrderID, row.OpenOrderCode = &id, &code
			}
			out.Counts[row.Status]++
			out.Ruler = append(out.Ruler, row)
		}
		if matchedVehicle {
			if vo, ok := openByVehicle[v.ID]; ok {
				if out.VehicleOpenOrders == nil {
					out.VehicleOpenOrders = map[string]PreventiveOpenOrder{}
				}
				out.VehicleOpenOrders[v.ID] = PreventiveOpenOrder{ID: vo[0], Code: vo[1]}
			}
		}
	}
	sort.SliceStable(out.Ruler, func(i, j int) bool {
		a, b := out.Ruler[i], out.Ruler[j]
		if ra, rb := severityRank(a.Status), severityRank(b.Status); ra != rb {
			return ra > rb
		}
		if (a.RemainingKM == nil) != (b.RemainingKM == nil) {
			return a.RemainingKM != nil
		}
		if a.RemainingKM != nil && *a.RemainingKM != *b.RemainingKM {
			return *a.RemainingKM < *b.RemainingKM
		}
		if (a.RemainingDays == nil) != (b.RemainingDays == nil) {
			return a.RemainingDays != nil
		}
		if a.RemainingDays != nil && *a.RemainingDays != *b.RemainingDays {
			return *a.RemainingDays < *b.RemainingDays
		}
		return a.VehiclePlate < b.VehiclePlate
	})
	return out
}

// PreventiveOverview calcula a régua para todos os ativos e planos ativos aplicáveis.
func (s *Service) PreventiveOverview(ctx context.Context, scope kxdb.Scope) (PreventiveOverview, error) {
	out := PreventiveOverview{Ruler: []PreventiveRulerRow{}, Counts: map[string]int{
		preventiveEmDia: 0, preventivePrevista: 0, preventivePerto: 0, preventiveVencida: 0, preventiveSemHistorico: 0,
	}}
	now := time.Now().UTC()
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		ruler, isDf, by, at, err := s.loadRuler(ctx, tx)
		if err != nil {
			return err
		}
		settingsView := rulerView(ruler, isDf, by, at)
		plans, err := loadPlans(ctx, tx, "")
		if err != nil {
			return err
		}
		hasActive := false
		for _, p := range plans {
			if p.Enabled {
				hasActive = true
				break
			}
		}
		if !hasActive {
			out.Settings = settingsView
			return nil
		}
		vehicles, err := loadEvalVehicles(ctx, tx)
		if err != nil {
			return err
		}
		records, err := loadLastRecords(ctx, tx)
		if err != nil {
			return err
		}
		openByPlan, err := loadOpenPreventiveOrdersByPlan(ctx, tx)
		if err != nil {
			return err
		}
		openByVehicle, err := loadOpenPreventiveOrders(ctx, tx)
		if err != nil {
			return err
		}
		out = buildPreventiveOverview(vehicles, plans, records, openByPlan, openByVehicle, ruler, settingsView, now)
		return nil
	})
	return out, err
}
