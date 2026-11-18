package ops

import (
	"context"
	"encoding/json"
	"errors"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// preventive.go — Núcleo relacional do Módulo Manutenção Preventiva (migration 0020).
// Planos preventivos são cadastrados no banco; calculadoras e régua de status são
// derivadas diretamente dos veículos reais e do histórico de OS concluídas sob RLS.
//
// Fórmulas da régua:
//   - Próxima KM = Última KM + Intervalo de KM;  KM Faltante = Próxima KM − KM Atual
//   - Data da próxima preventiva = Última data da preventiva + Intervalo em dias
//
// O ativo fica na pior situação entre KM e tempo. Ativo sem preventiva concluída
// não é "vencida": fica em "sem_historico", fora da régua e da contagem de vencidas.

// Situações da régua da preventiva.
const (
	preventiveEmDia        = "em_dia"
	preventiveProxima      = "proxima"
	preventiveVencida      = "vencida"
	preventiveSemHistorico = "sem_historico"
)

// Quem decidiu a situação do ativo.
const (
	preventiveByKM     = "km"
	preventiveByTime   = "tempo"
	preventiveByBoth   = "km_e_tempo"
	preventiveByNobody = ""
)

// PreventiveRulerRow é uma linha da régua. Os campos opcionais ficam nulos quando
// não há base para calcular (nada é inventado no lugar).
type PreventiveRulerRow struct {
	VehicleID       string  `json:"vehicle_id"`
	VehiclePlate    string  `json:"vehicle_plate"`
	FleetNumber     string  `json:"fleet_number"`
	UnitName        string  `json:"unit_name"`
	PlanName        string  `json:"plan_name"`
	CurrentKM       int     `json:"current_km"`
	LastServiceKM   *int    `json:"last_service_km"`
	NextServiceKM   *int    `json:"next_service_km"`
	RemainingKM     *int    `json:"remaining_km"`
	LastServiceDate *string `json:"last_service_date"`
	NextServiceDate *string `json:"next_service_date"`
	RemainingDays   *int    `json:"remaining_days"`
	Status          string  `json:"status"`
	DecidedBy       string  `json:"decided_by"`
	NextStepLabel   string  `json:"next_step_label"`
	planID          string
}

// preventiveHistory é a última preventiva concluída de um ativo.
type preventiveHistory struct {
	KM   int
	Date time.Time
}

type preventiveInput struct {
	IntervalKM   int
	IntervalDays int
	WarningKM    int
	CurrentKM    int
	Last         *preventiveHistory
	Today        time.Time
}

type preventiveResult struct {
	Status        string
	DecidedBy     string
	NextKM        *int
	RemainingKM   *int
	NextDate      *time.Time
	RemainingDays *int
}

func severityRank(status string) int {
	switch status {
	case preventiveVencida:
		return 3
	case preventiveProxima:
		return 2
	case preventiveEmDia:
		return 1
	default:
		return 0
	}
}

func startOfDayUTC(t time.Time) time.Time {
	t = t.UTC()
	return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
}

// warningDays é o aviso do tempo: a mesma fração do ciclo que o aviso de KM
// representa (Aviso em KM ÷ Intervalo de KM × Intervalo em dias). Sem intervalo de
// KM ou sem aviso, o plano não tem aviso por tempo: vai direto de Em dia a Vencida.
func warningDays(intervalKM, intervalDays, warningKM int) int {
	if intervalKM <= 0 || intervalDays <= 0 || warningKM <= 0 {
		return 0
	}
	return int(math.Round(float64(intervalDays) * float64(warningKM) / float64(intervalKM)))
}

// classifyPreventive calcula a situação do ativo pela pior situação entre KM e tempo.
func classifyPreventive(in preventiveInput) preventiveResult {
	res := preventiveResult{Status: preventiveSemHistorico, DecidedBy: preventiveByNobody}
	if in.Last == nil {
		return res
	}

	kmStatus, timeStatus := "", ""
	if in.IntervalKM > 0 && in.Last.KM > 0 {
		next := in.Last.KM + in.IntervalKM
		remaining := next - in.CurrentKM
		res.NextKM, res.RemainingKM = &next, &remaining
		switch {
		case remaining < 0:
			kmStatus = preventiveVencida
		case remaining <= in.WarningKM:
			kmStatus = preventiveProxima
		default:
			kmStatus = preventiveEmDia
		}
	}
	if in.IntervalDays > 0 && !in.Last.Date.IsZero() {
		next := startOfDayUTC(in.Last.Date).AddDate(0, 0, in.IntervalDays)
		remaining := int(math.Round(next.Sub(startOfDayUTC(in.Today)).Hours() / 24))
		res.NextDate, res.RemainingDays = &next, &remaining
		switch {
		case remaining < 0:
			timeStatus = preventiveVencida
		case remaining <= warningDays(in.IntervalKM, in.IntervalDays, in.WarningKM):
			timeStatus = preventiveProxima
		default:
			timeStatus = preventiveEmDia
		}
	}

	switch {
	case kmStatus == "" && timeStatus == "":
		return res
	case timeStatus == "":
		res.Status, res.DecidedBy = kmStatus, preventiveByKM
	case kmStatus == "":
		res.Status, res.DecidedBy = timeStatus, preventiveByTime
	case severityRank(kmStatus) > severityRank(timeStatus):
		res.Status, res.DecidedBy = kmStatus, preventiveByKM
	case severityRank(timeStatus) > severityRank(kmStatus):
		res.Status, res.DecidedBy = timeStatus, preventiveByTime
	default:
		res.Status, res.DecidedBy = kmStatus, preventiveByBoth
	}
	return res
}

// preventiveTriggerMode diz por quais intervalos o plano calcula.
func preventiveTriggerMode(intervalKM, intervalDays int) string {
	switch {
	case intervalKM > 0 && intervalDays > 0:
		return "hybrid"
	case intervalKM > 0:
		return "odometer"
	default:
		return "calendar"
	}
}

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

// loadPreventiveHistory lê, por ativo, a última preventiva concluída: o maior
// odômetro registrado e a data de conclusão mais recente.
func loadPreventiveHistory(ctx context.Context, tx pgx.Tx) (map[string]preventiveHistory, error) {
	out := make(map[string]preventiveHistory)
	rows, err := tx.Query(ctx, `
		select vehicle_id::text, coalesce(max(odometer_km), 0)::int, max(coalesce(completed_at, updated_at))
		from service_orders
		where kind = 'preventive' and step = 'completed'
		group by vehicle_id
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var (
			vid  string
			km   int
			date *time.Time
		)
		if err := rows.Scan(&vid, &km, &date); err != nil {
			return nil, err
		}
		h := preventiveHistory{KM: km}
		if date != nil {
			h.Date = *date
		}
		out[vid] = h
	}
	return out, rows.Err()
}

// ListPreventive lista planos preventivos, calculadoras derivadas e a régua de status
// projetada a partir dos veículos reais e ordens de serviço.
func (s *Service) ListPreventive(ctx context.Context, scope kxdb.Scope) ([]PreventivePlan, []PreventiveCalculator, []PreventiveRulerRow, error) {
	plans := []PreventivePlan{}
	calculators := []PreventiveCalculator{}
	ruler := []PreventiveRulerRow{}
	now := time.Now().UTC()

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
				ID:             aux.plan.ID,
				Name:           "Calculadora — " + aux.plan.Name,
				PlanID:         aux.plan.ID,
				PlanName:       aux.plan.Name,
				TriggerMode:    aux.triggerMode,
				AutoOpenOS:     aux.autoOpenOS,
				Enabled:        aux.plan.Enabled,
				LastRunAt:      lastRunAtStr,
				TriggeredCount: aux.triggeredCnt,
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

		history, err := loadPreventiveHistory(ctx, tx)
		if err != nil {
			return err
		}

		vRows, err := tx.Query(ctx, `
			select v.id::text, v.plate, coalesce(v.fleet_number, ''), coalesce(v.odometer_km, 0)::int,
			       coalesce(u.name, ''), v.kind
			from vehicles v
			left join units u on u.id = v.unit_id
			order by v.plate
		`)
		if err != nil {
			return err
		}
		defer vRows.Close()

		evaluatedByPlan := make(map[string]int)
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

			plan, ok := enabledPlansByKind[normalizeVehicleKind(kind)]
			if !ok {
				continue
			}

			in := preventiveInput{
				IntervalKM:   plan.IntervalKM,
				IntervalDays: plan.IntervalDays,
				WarningKM:    plan.WarningKM,
				CurrentKM:    odometerKM,
				Today:        now,
			}
			var lastKM int
			if h, has := history[vID]; has {
				hh := h
				in.Last = &hh
				lastKM = h.KM
			}
			res := classifyPreventive(in)

			row := PreventiveRulerRow{
				VehicleID:     vID,
				VehiclePlate:  plate,
				FleetNumber:   fleetNumber,
				UnitName:      unitName,
				PlanName:      plan.Name,
				CurrentKM:     odometerKM,
				NextServiceKM: res.NextKM,
				RemainingKM:   res.RemainingKM,
				RemainingDays: res.RemainingDays,
				Status:        res.Status,
				DecidedBy:     res.DecidedBy,
				planID:        plan.ID,
			}
			if res.NextKM != nil {
				row.LastServiceKM = &lastKM
				row.NextStepLabel = computeNextStepLabel(plan.SequenceSteps, plan.IntervalKM, odometerKM, lastKM)
			}
			if in.Last != nil && !in.Last.Date.IsZero() {
				d := startOfDayUTC(in.Last.Date).Format("2006-01-02")
				row.LastServiceDate = &d
			}
			if res.NextDate != nil {
				d := res.NextDate.Format("2006-01-02")
				row.NextServiceDate = &d
			}
			ruler = append(ruler, row)
			evaluatedByPlan[plan.ID]++
		}
		if err := vRows.Err(); err != nil {
			return err
		}

		// Pior situação primeiro; dentro dela, o que falta menos KM e depois menos dias.
		sort.SliceStable(ruler, func(i, j int) bool {
			a, b := ruler[i], ruler[j]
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
			if a.RemainingDays != nil {
				return *a.RemainingDays < *b.RemainingDays
			}
			return false
		})

		// "Ativos avaliados" = quantos ativos a régua realmente avaliou por plano.
		for i := range calculators {
			calculators[i].EvaluatedVehicles = evaluatedByPlan[calculators[i].PlanID]
		}
		return nil
	})

	return plans, calculators, ruler, err
}

// CreatePreventivePlan cria um plano preventivo com etapas sequenciais.
// O plano precisa de ao menos um intervalo (KM, dias ou os dois); nenhum valor
// é preenchido por conta do servidor.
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
	if in.IntervalKM < 0 || in.IntervalDays < 0 || in.WarningKM < 0 {
		return PreventivePlan{}, validationError("intervalos e aviso não podem ser negativos")
	}
	if in.IntervalKM == 0 && in.IntervalDays == 0 {
		return PreventivePlan{}, validationError("informe o intervalo em KM, em dias ou nos dois")
	}

	intervalKM, intervalDays, warningKM := in.IntervalKM, in.IntervalDays, in.WarningKM
	// O horímetro não é lido de nenhum lugar: o plano não calcula por horas.
	intervalHours := 0
	enabled := in.Enabled
	triggerMode := preventiveTriggerMode(intervalKM, intervalDays)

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
			values ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10, true, $11)
			returning id::text`,
			scope.TenantID.String(), in.Name, in.VehicleKind, in.BrandModel, intervalKM, intervalHours,
			intervalDays, warningKM, rawSteps, triggerMode, enabled,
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
// Ativo sem preventiva concluída registrada não conta como vencido e não gera O.S.
func (s *Service) ExecuteCalculator(ctx context.Context, scope kxdb.Scope, planID string) (map[string]any, error) {
	if strings.TrimSpace(planID) == "" {
		return nil, ErrNotFound
	}
	var (
		calc            PreventiveCalculator
		generatedOrders int
	)
	now := time.Now().UTC()

	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var (
			planName       string
			vehicleKind    string
			intervalKM     int
			intervalDays   int
			warningKM      int
			triggerMode    string
			autoOpenOS     bool
			enabled        bool
			triggeredCount int
		)
		err := tx.QueryRow(ctx, `
			select name, vehicle_kind, interval_km, interval_days, warning_km, trigger_mode, auto_open_os, enabled, triggered_count
			from preventive_plans
			where id = $1::uuid
		`, planID).Scan(&planName, &vehicleKind, &intervalKM, &intervalDays, &warningKM, &triggerMode, &autoOpenOS, &enabled, &triggeredCount)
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

		history, err := loadPreventiveHistory(ctx, tx)
		if err != nil {
			return err
		}

		var overdueVehicles []vehicleInfo
		for _, vi := range targetVehicles {
			h, has := history[vi.id]
			if !has {
				continue
			}
			res := classifyPreventive(preventiveInput{
				IntervalKM:   intervalKM,
				IntervalDays: intervalDays,
				WarningKM:    warningKM,
				CurrentKM:    vi.odometerKM,
				Last:         &h,
				Today:        now,
			})
			if res.Status == preventiveVencida {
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
