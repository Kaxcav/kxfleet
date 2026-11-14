package ops

import (
	"context"
	"encoding/json"
	"errors"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// preventive.go — Núcleo relacional do Módulo Manutenção Preventiva (migration 0020).
// Planos preventivos são cadastrados no banco; calculadoras e régua de status são
// derivadas diretamente dos veículos reais e do histórico de OS concluídas sob RLS.

func normalizeVehicleKind(kind string) string {
	switch kind {
	case "tractor":
		return "tractor"
	case "trailer":
		return "trailer"
	case "truck", "van", "utility", "other":
		return "light"
	default:
		return ""
	}
}

func computeNextStepLabel(steps []PreventiveSequenceStep, intervalKM int, currentKM, lastServiceKM int) string {
	if len(steps) == 0 {
		return "Revisão base"
	}
	sortedSteps := make([]PreventiveSequenceStep, len(steps))
	copy(sortedSteps, steps)
	sort.Slice(sortedSteps, func(i, j int) bool {
		return sortedSteps[i].Order < sortedSteps[j].Order
	})

	diff := float64(currentKM - lastServiceKM)
	interval := float64(intervalKM)

	var bestStep *PreventiveSequenceStep
	for i := range sortedSteps {
		step := &sortedSteps[i]
		if (interval * step.Multiplier) > diff {
			if bestStep == nil || step.Multiplier < bestStep.Multiplier {
				bestStep = step
			}
		}
	}
	if bestStep != nil {
		return bestStep.Label
	}
	return sortedSteps[0].Label
}

// ListPreventive lista planos preventivos, calculadoras derivadas e a régua de status
// projetada a partir dos veículos reais e ordens de serviço.
func (s *Service) ListPreventive(ctx context.Context, scope kxdb.Scope) ([]PreventivePlan, []PreventiveCalculator, []PreventiveStatusRow, error) {
	plans := []PreventivePlan{}
	calculators := []PreventiveCalculator{}
	ruler := []PreventiveStatusRow{}

	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var tractorCount, trailerCount, lightCount int
		err := tx.QueryRow(ctx, `
			select
				coalesce(count(*) filter (where kind = 'tractor'), 0)::int,
				coalesce(count(*) filter (where kind = 'trailer'), 0)::int,
				coalesce(count(*) filter (where kind in ('truck', 'van', 'utility', 'other')), 0)::int
			from vehicles
		`).Scan(&tractorCount, &trailerCount, &lightCount)
		if err != nil {
			return err
		}

		rows, err := tx.Query(ctx, `
			select id::text, name, vehicle_kind, brand_model, interval_km, interval_hours, interval_days,
			       warning_km, sequence_steps, trigger_mode, auto_open_os, enabled, last_run_at, triggered_count
			from preventive_plans
			order by created_at desc
		`)
		if err != nil {
			return err
		}
		defer rows.Close()

		type planAux struct {
			plan         PreventivePlan
			triggerMode  string
			autoOpenOS   bool
			lastRunAt    *time.Time
			triggeredCnt int
		}
		var planAuxList []planAux

		for rows.Next() {
			var (
				p            PreventivePlan
				rawSteps     []byte
				triggerMode  string
				autoOpenOS   bool
				lastRunAt    *time.Time
				triggeredCnt int
			)
			if err := rows.Scan(
				&p.ID, &p.Name, &p.VehicleKind, &p.BrandModel, &p.IntervalKM, &p.IntervalHours, &p.IntervalDays,
				&p.WarningKM, &rawSteps, &triggerMode, &autoOpenOS, &p.Enabled, &lastRunAt, &triggeredCnt,
			); err != nil {
				return err
			}

			p.SequenceSteps = []PreventiveSequenceStep{}
			if len(rawSteps) > 0 {
				if err := json.Unmarshal(rawSteps, &p.SequenceSteps); err != nil {
					p.SequenceSteps = []PreventiveSequenceStep{}
				}
			}

			switch p.VehicleKind {
			case "tractor":
				p.ActiveVehicles = tractorCount
			case "trailer":
				p.ActiveVehicles = trailerCount
			case "light":
				p.ActiveVehicles = lightCount
			default:
				p.ActiveVehicles = 0
			}

			plans = append(plans, p)
			planAuxList = append(planAuxList, planAux{
				plan:         p,
				triggerMode:  triggerMode,
				autoOpenOS:   autoOpenOS,
				lastRunAt:    lastRunAt,
				triggeredCnt: triggeredCnt,
			})
		}
		if err := rows.Err(); err != nil {
			return err
		}

		for _, aux := range planAuxList {
			var lastRunAtStr string
			if aux.lastRunAt != nil {
				lastRunAtStr = aux.lastRunAt.UTC().Format(time.RFC3339)
			}
			calculators = append(calculators, PreventiveCalculator{
				ID:                aux.plan.ID,
				Name:              "Calculadora — " + aux.plan.Name,
				PlanID:            aux.plan.ID,
				PlanName:          aux.plan.Name,
				TriggerMode:       aux.triggerMode,
				AutoOpenOS:        aux.autoOpenOS,
				Enabled:           aux.plan.Enabled,
				LastRunAt:         lastRunAtStr,
				EvaluatedVehicles: aux.plan.ActiveVehicles,
				TriggeredCount:    aux.triggeredCnt,
			})
		}

		enabledPlansByKind := make(map[string]PreventivePlan)
		for _, aux := range planAuxList {
			if aux.plan.Enabled {
				if _, exists := enabledPlansByKind[aux.plan.VehicleKind]; !exists {
					enabledPlansByKind[aux.plan.VehicleKind] = aux.plan
				}
			}
		}

		if len(enabledPlansByKind) == 0 {
			return nil
		}

		lastServiceMap := make(map[string]int)
		orderRows, err := tx.Query(ctx, `
			select vehicle_id::text, coalesce(max(odometer_km), 0)::int
			from service_orders
			where kind = 'preventive' and step = 'completed'
			group by vehicle_id
		`)
		if err != nil {
			return err
		}
		defer orderRows.Close()

		for orderRows.Next() {
			var vid string
			var km int
			if err := orderRows.Scan(&vid, &km); err != nil {
				return err
			}
			lastServiceMap[vid] = km
		}
		if err := orderRows.Err(); err != nil {
			return err
		}

		vRows, err := tx.Query(ctx, `
			select v.id::text, v.plate, coalesce(v.fleet_number, ''), coalesce(v.odometer_km, 0)::int,
			       coalesce(u.name, ''), v.kind
			from vehicles v
			left join units u on u.id = v.unit_id
			order by coalesce(v.odometer_km, 0) desc
			limit 300
		`)
		if err != nil {
			return err
		}
		defer vRows.Close()

		for vRows.Next() {
			var (
				vID         string
				plate       string
				fleetNumber string
				odometerKM  int
				unitName    string
				kind        string
			)
			if err := vRows.Scan(&vID, &plate, &fleetNumber, &odometerKM, &unitName, &kind); err != nil {
				return err
			}

			normKind := normalizeVehicleKind(kind)
			plan, ok := enabledPlansByKind[normKind]
			if !ok {
				continue
			}

			currentKM := odometerKM
			lastKM := lastServiceMap[vID]
			nextKM := lastKM + plan.IntervalKM
			remainingKM := nextKM - currentKM

			var status string
			if remainingKM < 0 {
				status = "vencida"
			} else if remainingKM <= plan.WarningKM {
				status = "proxima"
			} else {
				status = "em_dia"
			}

			nextStepLabel := computeNextStepLabel(plan.SequenceSteps, plan.IntervalKM, currentKM, lastKM)

			ruler = append(ruler, PreventiveStatusRow{
				VehicleID:     vID,
				VehiclePlate:  plate,
				FleetNumber:   fleetNumber,
				UnitName:      unitName,
				PlanName:      plan.Name,
				CurrentKM:     currentKM,
				LastServiceKM: lastKM,
				NextServiceKM: nextKM,
				RemainingKM:   remainingKM,
				Status:        status,
				NextStepLabel: nextStepLabel,
			})
		}
		if err := vRows.Err(); err != nil {
			return err
		}

		sort.Slice(ruler, func(i, j int) bool {
			return ruler[i].RemainingKM < ruler[j].RemainingKM
		})

		return nil
	})

	return plans, calculators, ruler, err
}

// CreatePreventivePlan cria um plano preventivo com etapas sequenciais.
func (s *Service) CreatePreventivePlan(ctx context.Context, scope kxdb.Scope, in PreventivePlan) (PreventivePlan, error) {
	if strings.TrimSpace(in.Name) == "" {
		return PreventivePlan{}, validationError("name é obrigatório")
	}
	if len(in.SequenceSteps) == 0 {
		return PreventivePlan{}, validationError("sequence_steps deve conter ao menos um passo")
	}
	switch in.VehicleKind {
	case "tractor", "trailer", "light":
	default:
		return PreventivePlan{}, validationError("vehicle_kind inválido: deve ser tractor, trailer ou light")
	}

	intervalKM := in.IntervalKM
	if intervalKM <= 0 {
		intervalKM = 10000
	}
	intervalHours := in.IntervalHours
	if intervalHours <= 0 {
		intervalHours = 250
	}
	intervalDays := in.IntervalDays
	if intervalDays <= 0 {
		intervalDays = 45
	}
	warningKM := in.WarningKM
	if warningKM <= 0 {
		warningKM = 1500
	}

	enabled := in.Enabled
	// Default enabled = true se não definido ou se vier da struct padrão
	if !in.Enabled {
		enabled = true
	}

	rawSteps, err := json.Marshal(in.SequenceSteps)
	if err != nil {
		return PreventivePlan{}, validationError("sequence_steps inválido")
	}

	var out PreventivePlan
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var id string
		err := tx.QueryRow(ctx, `
			insert into preventive_plans
				(tenant_id, name, vehicle_kind, brand_model, interval_km, interval_hours, interval_days,
				 warning_km, sequence_steps, trigger_mode, auto_open_os, enabled)
			values ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, 'hybrid', true, $10)
			returning id::text`,
			scope.TenantID.String(), in.Name, in.VehicleKind, in.BrandModel, intervalKM, intervalHours,
			intervalDays, warningKM, rawSteps, enabled,
		).Scan(&id)
		if err != nil {
			return mapWriteError(err)
		}

		var activeVehicles int
		var countErr error
		switch in.VehicleKind {
		case "tractor":
			countErr = tx.QueryRow(ctx, `select count(*) from vehicles where kind = 'tractor'`).Scan(&activeVehicles)
		case "trailer":
			countErr = tx.QueryRow(ctx, `select count(*) from vehicles where kind = 'trailer'`).Scan(&activeVehicles)
		case "light":
			countErr = tx.QueryRow(ctx, `select count(*) from vehicles where kind in ('truck', 'van', 'utility', 'other')`).Scan(&activeVehicles)
		}
		if countErr != nil {
			return countErr
		}

		out = PreventivePlan{
			ID:             id,
			Name:           in.Name,
			VehicleKind:    in.VehicleKind,
			BrandModel:     in.BrandModel,
			IntervalKM:     intervalKM,
			IntervalHours:  intervalHours,
			IntervalDays:   intervalDays,
			WarningKM:      warningKM,
			SequenceSteps:  in.SequenceSteps,
			ActiveVehicles: activeVehicles,
			Enabled:        enabled,
		}
		return nil
	})
	if err != nil {
		return PreventivePlan{}, err
	}
	return out, nil
}

// ExecuteCalculator avalia veículos com manutenção vencida do plano e gera ordens de serviço preventivas.
func (s *Service) ExecuteCalculator(ctx context.Context, scope kxdb.Scope, planID string) (map[string]any, error) {
	if strings.TrimSpace(planID) == "" {
		return nil, ErrNotFound
	}
	var (
		calc            PreventiveCalculator
		generatedOrders int
	)

	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var (
			planName       string
			vehicleKind    string
			intervalKM     int
			warningKM      int
			triggerMode    string
			autoOpenOS     bool
			enabled        bool
			triggeredCount int
		)
		err := tx.QueryRow(ctx, `
			select name, vehicle_kind, interval_km, warning_km, trigger_mode, auto_open_os, enabled, triggered_count
			from preventive_plans
			where id = $1::uuid
		`, planID).Scan(&planName, &vehicleKind, &intervalKM, &warningKM, &triggerMode, &autoOpenOS, &enabled, &triggeredCount)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return mapWriteError(err)
		}

		var totalActiveVehicles int
		var vehicleFilterSQL string
		switch vehicleKind {
		case "tractor":
			vehicleFilterSQL = "kind = 'tractor'"
		case "trailer":
			vehicleFilterSQL = "kind = 'trailer'"
		case "light":
			vehicleFilterSQL = "kind in ('truck', 'van', 'utility', 'other')"
		default:
			vehicleFilterSQL = "1=0"
		}

		err = tx.QueryRow(ctx, `select count(*) from vehicles where `+vehicleFilterSQL).Scan(&totalActiveVehicles)
		if err != nil {
			return err
		}

		type vehicleInfo struct {
			id         string
			unitID     string
			odometerKM int
		}
		var targetVehicles []vehicleInfo

		vRows, err := tx.Query(ctx, `
			select id::text, coalesce(unit_id::text, ''), coalesce(odometer_km, 0)::int
			from vehicles
			where `+vehicleFilterSQL+`
			order by coalesce(odometer_km, 0) desc
		`)
		if err != nil {
			return err
		}
		defer vRows.Close()

		for vRows.Next() {
			var vi vehicleInfo
			if err := vRows.Scan(&vi.id, &vi.unitID, &vi.odometerKM); err != nil {
				return err
			}
			targetVehicles = append(targetVehicles, vi)
		}
		if err := vRows.Err(); err != nil {
			return err
		}

		lastServiceMap := make(map[string]int)
		orderRows, err := tx.Query(ctx, `
			select vehicle_id::text, coalesce(max(odometer_km), 0)::int
			from service_orders
			where kind = 'preventive' and step = 'completed'
			group by vehicle_id
		`)
		if err != nil {
			return err
		}
		defer orderRows.Close()

		for orderRows.Next() {
			var vid string
			var km int
			if err := orderRows.Scan(&vid, &km); err != nil {
				return err
			}
			lastServiceMap[vid] = km
		}
		if err := orderRows.Err(); err != nil {
			return err
		}

		var overdueVehicles []vehicleInfo
		for _, vi := range targetVehicles {
			lastKM := lastServiceMap[vi.id]
			nextKM := lastKM + intervalKM
			remainingKM := nextKM - vi.odometerKM
			if remainingKM < 0 {
				overdueVehicles = append(overdueVehicles, vi)
			}
		}

		if autoOpenOS && len(overdueVehicles) > 0 {
			openOSMap := make(map[string]bool)
			openRows, err := tx.Query(ctx, `
				select distinct vehicle_id::text
				from service_orders
				where kind = 'preventive' and step <> 'completed'
			`)
			if err != nil {
				return err
			}
			defer openRows.Close()

			for openRows.Next() {
				var vid string
				if err := openRows.Scan(&vid); err != nil {
					return err
				}
				openOSMap[vid] = true
			}
			if err := openRows.Err(); err != nil {
				return err
			}

			title := "Preventiva programada — " + planName
			for _, vi := range overdueVehicles {
				if openOSMap[vi.id] {
					continue
				}
				if generatedOrders >= 50 {
					break
				}

				_, err := tx.Exec(ctx, `
					insert into service_orders
						(tenant_id, vehicle_id, unit_id, kind, category, step, title, odometer_km, sla_hours)
					values
						($1::uuid, $2::uuid, nullif($3, '')::uuid, 'preventive', 'Preventiva', 'open', $4, $5, 24)
				`, scope.TenantID.String(), vi.id, vi.unitID, title, vi.odometerKM)
				if err != nil {
					return mapWriteError(err)
				}

				generatedOrders++
				openOSMap[vi.id] = true
			}
		}

		var (
			nowTime           time.Time
			newTriggeredCount int
		)
		err = tx.QueryRow(ctx, `
			update preventive_plans
			   set last_run_at = now(),
			       triggered_count = triggered_count + $2,
			       updated_at = now()
			 where id = $1::uuid
			returning last_run_at, triggered_count
		`, planID, generatedOrders).Scan(&nowTime, &newTriggeredCount)
		if err != nil {
			return mapWriteError(err)
		}

		calc = PreventiveCalculator{
			ID:                planID,
			Name:              "Calculadora — " + planName,
			PlanID:            planID,
			PlanName:          planName,
			TriggerMode:       triggerMode,
			AutoOpenOS:        autoOpenOS,
			Enabled:           enabled,
			LastRunAt:         nowTime.UTC().Format(time.RFC3339),
			EvaluatedVehicles: totalActiveVehicles,
			TriggeredCount:    newTriggeredCount,
		}

		return nil
	})

	if err != nil {
		return nil, err
	}

	return map[string]any{
		"executed":         true,
		"calculator":       calc,
		"generated_orders": generatedOrders,
	}, nil
}
