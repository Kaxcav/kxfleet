package ops

import (
	"context"
	"errors"
	"log/slog"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// preventive_calculators.go — Calculador de Preventivas como cadastro: filtros de ativos, tipo
// (KM ou Tempo), planos aplicados, horário de ativação; execução manual e no horário; logs.

type CalcFilter struct {
	Field string `json:"field"` // family | model | brand | category
	Op    string `json:"op"`    // eq | neq | contains | not_contains
	Value string `json:"value"`
}

type CalcPlanRef struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type CalcRun struct {
	ID             string  `json:"id"`
	CalculatorID   string  `json:"calculator_id"`
	CalculatorName string  `json:"calculator_name"`
	Trigger        string  `json:"trigger"`
	TriggeredBy    string  `json:"triggered_by_name"`
	StartedAt      string  `json:"started_at"`
	FinishedAt     *string `json:"finished_at"`
	Status         string  `json:"status"`
	Evaluated      int     `json:"evaluated"`
	OpenedOrders   int     `json:"opened_orders"`
	Error          string  `json:"error"`
}

// Calculator serve de leitura e de escrita (id, plans, last_run e updated_at são ignorados na escrita).
type Calculator struct {
	ID             string        `json:"id"`
	Name           string        `json:"name"`
	Enabled        bool          `json:"enabled"`
	RunTime        *string       `json:"run_time"`
	AnalysisType   string        `json:"analysis_type"`
	Filters        []CalcFilter  `json:"filters"`
	PlanIDs        []string      `json:"plan_ids"`
	Plans          []CalcPlanRef `json:"plans"`
	AutoOpenOrders bool          `json:"auto_open_orders"`
	UpdatedAt      string        `json:"updated_at"`
	LastRun        *CalcRun      `json:"last_run"`
}

type CalcLog struct {
	ID           string  `json:"id"`
	RunID        string  `json:"run_id"`
	RunAt        string  `json:"run_at"`
	RunStatus    string  `json:"run_status"`
	RunTrigger   string  `json:"run_trigger"`
	TriggeredBy  string  `json:"triggered_by_name"`
	FilterText   string  `json:"filter_text"`
	VehicleID    *string `json:"vehicle_id"`
	VehiclePlate string  `json:"vehicle_plate"`
	FleetNumber  string  `json:"fleet_number"`
	PlanID       *string `json:"plan_id"`
	PlanName     string  `json:"plan_name"`
	AnalysisType string  `json:"analysis_type"`
	LastDoneDate *string `json:"last_done_date"`
	LastDoneKM   *int    `json:"last_done_km"`
	IntervalText string  `json:"interval_text"`
	NextKM       *int    `json:"next_km"`
	NextDate     *string `json:"next_date"`
	CurrentKM    int     `json:"current_km"`
	RemainingKM  *int    `json:"remaining_km"`
	RemainingDay *int    `json:"remaining_days"`
	Status       string  `json:"status"`
	Rule         string  `json:"rule"`
	Note         string  `json:"note"`
	OrderCode    *string `json:"order_code"`
}

var runTimeRe = regexp.MustCompile(`^([01][0-9]|2[0-3]):[0-5][0-9]$`)

var filterFieldLabel = map[string]string{"family": "Família", "model": "Modelo", "brand": "Marca", "category": "Categoria"}
var filterOpLabel = map[string]string{"eq": "igual a", "neq": "diferente de", "contains": "contém", "not_contains": "não contém"}

var familyLabel = map[string]string{
	"tractor": "Cavalo", "trailer": "Carreta", "truck": "Caminhão", "van": "Van", "utility": "Utilitário", "other": "Outro",
}
var categoryLabel = map[string]string{"tractor": "Cavalo", "trailer": "Carreta", "light": "Leve"}

func filterText(fs []CalcFilter) string {
	if len(fs) == 0 {
		return "Todos os ativos"
	}
	parts := make([]string, 0, len(fs))
	for _, f := range fs {
		parts = append(parts, filterFieldLabel[f.Field]+" "+filterOpLabel[f.Op]+" "+f.Value)
	}
	return strings.Join(parts, "; ")
}

func (f CalcFilter) matches(v evalVehicle) bool {
	var attr string
	switch f.Field {
	case "family":
		attr = familyLabel[v.Kind]
	case "category":
		attr = categoryLabel[normalizeVehicleKind(v.Kind)]
	case "model":
		attr = v.Model
	case "brand":
		attr = v.Brand
	}
	a, want := trimLower(attr), trimLower(f.Value)
	switch f.Op {
	case "eq":
		return a == want
	case "neq":
		return a != want
	case "contains":
		return strings.Contains(a, want)
	case "not_contains":
		return !strings.Contains(a, want)
	}
	return false
}

func filtersMatch(fs []CalcFilter, v evalVehicle) bool {
	for _, f := range fs {
		if !f.matches(v) {
			return false
		}
	}
	return true
}

func (c *Calculator) normalize() error {
	c.Name = strings.TrimSpace(c.Name)
	if c.Name == "" {
		return friendly("Dê um nome ao calculador.")
	}
	if c.AnalysisType != "km" && c.AnalysisType != "time" {
		return friendly("Escolha o tipo de análise: KM ou Tempo.")
	}
	if c.RunTime != nil {
		t := strings.TrimSpace(*c.RunTime)
		if t == "" {
			c.RunTime = nil
		} else if !runTimeRe.MatchString(t) {
			return friendly("O horário precisa estar no formato HH:MM.")
		} else {
			c.RunTime = &t
		}
	}
	if c.Filters == nil {
		c.Filters = []CalcFilter{}
	}
	for i := range c.Filters {
		f := &c.Filters[i]
		f.Value = strings.TrimSpace(f.Value)
		if filterFieldLabel[f.Field] == "" || filterOpLabel[f.Op] == "" {
			return friendly("Filtro inválido: escolha o campo e a condição.")
		}
		if f.Value == "" {
			return friendly("Preencha o valor de cada filtro.")
		}
	}
	seen := map[string]bool{}
	ids := []string{}
	for _, id := range c.PlanIDs {
		id = strings.ToLower(strings.TrimSpace(id))
		if id != "" && !seen[id] {
			seen[id] = true
			ids = append(ids, id)
		}
	}
	if len(ids) == 0 {
		return friendly("Escolha ao menos um plano para o calculador.")
	}
	c.PlanIDs = ids
	return nil
}

const calcSelect = `
  select c.id::text, c.name, c.enabled, to_char(c.run_time, 'HH24:MI'), c.analysis_type, c.filters, c.auto_open_orders, c.updated_at
    from preventive_calculators c`

func loadCalculators(ctx context.Context, tx pgx.Tx, id string) ([]Calculator, error) {
	q, args := calcSelect, []any{}
	if id != "" {
		q += ` where c.id = $1::uuid`
		args = append(args, id)
	}
	rows, err := tx.Query(ctx, q+` order by lower(c.name), c.id`, args...)
	if err != nil {
		return nil, mapWriteError(err)
	}
	defer rows.Close()
	out := []Calculator{}
	index := map[string]int{}
	for rows.Next() {
		var (
			c       Calculator
			rawF    []byte
			updated time.Time
		)
		if err := rows.Scan(&c.ID, &c.Name, &c.Enabled, &c.RunTime, &c.AnalysisType, &rawF, &c.AutoOpenOrders, &updated); err != nil {
			return nil, err
		}
		c.Filters = []CalcFilter{}
		if len(rawF) > 0 {
			_ = jsonUnmarshal(rawF, &c.Filters)
		}
		c.PlanIDs, c.Plans = []string{}, []CalcPlanRef{}
		c.UpdatedAt = updated.UTC().Format(time.RFC3339)
		index[c.ID] = len(out)
		out = append(out, c)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows.Close()
	if len(out) == 0 {
		return out, nil
	}
	pr, err := tx.Query(ctx, `select cp.calculator_id::text, p.id::text, p.name
		from preventive_calculator_plans cp join preventive_plans p on p.id = cp.plan_id
		where p.deleted_at is null order by cp.calculator_id, cp.position, p.name`)
	if err != nil {
		return nil, err
	}
	defer pr.Close()
	for pr.Next() {
		var cid, pid, pname string
		if err := pr.Scan(&cid, &pid, &pname); err != nil {
			return nil, err
		}
		if i, ok := index[cid]; ok {
			out[i].PlanIDs = append(out[i].PlanIDs, pid)
			out[i].Plans = append(out[i].Plans, CalcPlanRef{ID: pid, Name: pname})
		}
	}
	if err := pr.Err(); err != nil {
		return nil, err
	}
	pr.Close()
	for i := range out {
		run, err := lastRun(ctx, tx, out[i].ID)
		if err != nil {
			return nil, err
		}
		out[i].LastRun = run
	}
	return out, nil
}

const runSelect = `
  select r.id::text, r.calculator_id::text, c.name, r.trigger, coalesce(u.name, ''), r.started_at, r.finished_at,
         r.status, r.evaluated, r.opened_orders, r.error
    from preventive_calculator_runs r
    join preventive_calculators c on c.id = r.calculator_id
    left join users u on u.id = r.triggered_by`

func scanRun(row pgx.Row) (CalcRun, error) {
	var (
		r        CalcRun
		started  time.Time
		finished *time.Time
	)
	if err := row.Scan(&r.ID, &r.CalculatorID, &r.CalculatorName, &r.Trigger, &r.TriggeredBy, &started, &finished,
		&r.Status, &r.Evaluated, &r.OpenedOrders, &r.Error); err != nil {
		return r, err
	}
	r.StartedAt = started.UTC().Format(time.RFC3339)
	if finished != nil {
		f := finished.UTC().Format(time.RFC3339)
		r.FinishedAt = &f
	}
	return r, nil
}

func lastRun(ctx context.Context, tx pgx.Tx, calcID string) (*CalcRun, error) {
	r, err := scanRun(tx.QueryRow(ctx, runSelect+` where r.calculator_id = $1::uuid order by r.started_at desc, r.id desc limit 1`, calcID))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &r, nil
}

func checkCalcWrite(ctx context.Context, tx pgx.Tx, c Calculator, exceptID string) error {
	var exists bool
	if err := tx.QueryRow(ctx, `select exists (select 1 from preventive_calculators where lower(name) = lower($1) and ($2 = '' or id <> $2::uuid))`,
		c.Name, exceptID).Scan(&exists); err != nil {
		return err
	}
	if exists {
		return friendly("Já existe um calculador com este nome.")
	}
	var n int
	if err := tx.QueryRow(ctx, `select count(*) from preventive_plans where deleted_at is null and id::text = any($1)`, c.PlanIDs).Scan(&n); err != nil {
		return mapWriteError(err)
	}
	if n != len(c.PlanIDs) {
		return friendly("Um dos planos escolhidos não foi encontrado.")
	}
	return nil
}

func writeCalcPlans(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, calcID string, ids []string) error {
	if _, err := tx.Exec(ctx, `delete from preventive_calculator_plans where calculator_id = $1::uuid`, calcID); err != nil {
		return err
	}
	for i, pid := range ids {
		if _, err := tx.Exec(ctx, `insert into preventive_calculator_plans (tenant_id, calculator_id, plan_id, position)
			values ($1::uuid, $2::uuid, $3::uuid, $4)`, scope.TenantID.String(), calcID, pid, i); err != nil {
			return mapWriteError(err)
		}
	}
	return nil
}

func (s *Service) ListCalculators(ctx context.Context, scope kxdb.Scope) ([]Calculator, error) {
	var out []Calculator
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) (err error) {
		out, err = loadCalculators(ctx, tx, "")
		return
	})
	return out, err
}

func (s *Service) GetCalculator(ctx context.Context, scope kxdb.Scope, id string) (Calculator, error) {
	var out Calculator
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		cs, err := loadCalculators(ctx, tx, id)
		if err != nil {
			return err
		}
		if len(cs) == 0 {
			return ErrNotFound
		}
		out = cs[0]
		return nil
	})
	return out, err
}

func normalizeCalcTrigger(trigger string) string {
	if strings.TrimSpace(trigger) == "schedule" {
		return "schedule"
	}
	return "manual"
}

// initialScheduledDate evita disparo agendado retroativo no mesmo dia quando o calculador é criado
// ou tem seu horário alterado para uma hora que já passou hoje no fuso da empresa (evitando que
// o agendador dispare segundos depois e encubra uma execução manual).
func initialScheduledDate(now time.Time, tz string, runTime *string) *string {
	if runTime == nil || strings.TrimSpace(*runTime) == "" {
		return nil
	}
	loc, err := time.LoadLocation(tz)
	if err != nil || tz == "" {
		loc, _ = time.LoadLocation("America/Sao_Paulo")
		if loc == nil {
			loc = time.UTC
		}
	}
	ln := now.In(loc)
	if ln.Format("15:04") >= strings.TrimSpace(*runTime) {
		d := ln.Format("2006-01-02")
		return &d
	}
	return nil
}

func tenantTimezone(ctx context.Context, tx pgx.Tx, scope kxdb.Scope) string {
	var tz string
	_ = tx.QueryRow(ctx, `select coalesce((select settings->>'timezone' from tenants where id = $1::uuid), 'America/Sao_Paulo')`,
		scope.TenantID.String()).Scan(&tz)
	if strings.TrimSpace(tz) == "" {
		return "America/Sao_Paulo"
	}
	return tz
}

func (s *Service) CreateCalculator(ctx context.Context, scope kxdb.Scope, in Calculator) (Calculator, error) {
	if err := in.normalize(); err != nil {
		return Calculator{}, err
	}
	var out Calculator
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if err := checkCalcWrite(ctx, tx, in, ""); err != nil {
			return err
		}
		initialLastOn := initialScheduledDate(time.Now().UTC(), tenantTimezone(ctx, tx, scope), in.RunTime)
		var id string
		if err := tx.QueryRow(ctx, `
			insert into preventive_calculators (tenant_id, name, enabled, run_time, last_scheduled_on, analysis_type, filters, auto_open_orders, created_by, updated_by)
			values ($1::uuid, $2, $3, nullif($4, '')::time, nullif($9, '')::date, $5, $6, $7,
			        (select x.id from users x where x.id = $8::uuid), (select x.id from users x where x.id = $8::uuid))
			returning id::text`,
			scope.TenantID.String(), in.Name, in.Enabled, strOrEmpty(in.RunTime), in.AnalysisType, jsonMarshal(in.Filters),
			in.AutoOpenOrders, scope.UserID.String(), strOrEmpty(initialLastOn)).Scan(&id); err != nil {
			return mapWriteError(err)
		}
		if err := writeCalcPlans(ctx, tx, scope, id, in.PlanIDs); err != nil {
			return err
		}
		cs, err := loadCalculators(ctx, tx, id)
		if err != nil {
			return err
		}
		out = cs[0]
		return nil
	})
	return out, err
}

func (s *Service) UpdateCalculator(ctx context.Context, scope kxdb.Scope, id string, in Calculator) (Calculator, error) {
	if err := in.normalize(); err != nil {
		return Calculator{}, err
	}
	var out Calculator
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var locked string
		if err := tx.QueryRow(ctx, `select id::text from preventive_calculators where id = $1::uuid for update`, id).Scan(&locked); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return mapWriteError(err)
		}
		if err := checkCalcWrite(ctx, tx, in, id); err != nil {
			return err
		}
		initialLastOn := initialScheduledDate(time.Now().UTC(), tenantTimezone(ctx, tx, scope), in.RunTime)
		// trocar para um horário futuro libera o disparo de hoje; se o novo horário já passou hoje, agenda para amanhã
		if _, err := tx.Exec(ctx, `
			update preventive_calculators
			   set name = $2, enabled = $3,
			       last_scheduled_on = case when run_time is distinct from nullif($4, '')::time then nullif($9, '')::date else last_scheduled_on end,
			       run_time = nullif($4, '')::time, analysis_type = $5, filters = $6, auto_open_orders = $7,
			       updated_by = (select x.id from users x where x.id = $8::uuid), updated_at = now()
			 where id = $1::uuid`,
			id, in.Name, in.Enabled, strOrEmpty(in.RunTime), in.AnalysisType, jsonMarshal(in.Filters), in.AutoOpenOrders, scope.UserID.String(), strOrEmpty(initialLastOn)); err != nil {
			return mapWriteError(err)
		}
		if err := writeCalcPlans(ctx, tx, scope, id, in.PlanIDs); err != nil {
			return err
		}
		cs, err := loadCalculators(ctx, tx, id)
		if err != nil {
			return err
		}
		out = cs[0]
		return nil
	})
	return out, err
}

func (s *Service) SetCalculatorEnabled(ctx context.Context, scope kxdb.Scope, id string, enabled bool) (Calculator, error) {
	var out Calculator
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `update preventive_calculators set enabled = $2, updated_at = now() where id = $1::uuid`, id, enabled)
		if err != nil {
			return mapWriteError(err)
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		cs, err := loadCalculators(ctx, tx, id)
		if err != nil {
			return err
		}
		out = cs[0]
		return nil
	})
	return out, err
}

func (s *Service) DuplicateCalculator(ctx context.Context, scope kxdb.Scope, id string) (Calculator, error) {
	src, err := s.GetCalculator(ctx, scope, id)
	if err != nil {
		return Calculator{}, err
	}
	for n := 1; n < 50; n++ {
		cp := src
		cp.Name = src.Name + " (cópia)"
		if n > 1 {
			cp.Name = src.Name + " (cópia " + itoa(n) + ")"
		}
		out, err := s.CreateCalculator(ctx, scope, cp)
		if err != nil && strings.Contains(err.Error(), "Já existe um calculador") {
			continue
		}
		return out, err
	}
	return Calculator{}, friendly("Não foi possível escolher um nome para a cópia.")
}

func (s *Service) DeleteCalculator(ctx context.Context, scope kxdb.Scope, id string) error {
	return s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `delete from preventive_calculators where id = $1::uuid`, id)
		if err != nil {
			return mapWriteError(err)
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}

func (s *Service) ListCalculatorRuns(ctx context.Context, scope kxdb.Scope, id string) ([]CalcRun, error) {
	out := []CalcRun{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var ok bool
		if err := tx.QueryRow(ctx, `select exists (select 1 from preventive_calculators where id = $1::uuid)`, id).Scan(&ok); err != nil {
			return mapWriteError(err)
		}
		if !ok {
			return ErrNotFound
		}
		rows, err := tx.Query(ctx, runSelect+` where r.calculator_id = $1::uuid order by r.started_at desc, r.id desc limit 30`, id)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			r, err := scanRun(rows)
			if err != nil {
				return err
			}
			out = append(out, r)
		}
		return rows.Err()
	})
	return out, err
}

// ListCalculatorLogs devolve as linhas do log de uma execução (a última, se runID vazio).
func (s *Service) ListCalculatorLogs(ctx context.Context, scope kxdb.Scope, id, runID, status string, limit int) ([]CalcLog, error) {
	if limit <= 0 || limit > 2000 {
		limit = 500
	}
	if status != "" && status != "success" && status != "error" && status != "running" {
		return nil, friendly("Situação de execução inválida.")
	}
	out := []CalcLog{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var ok bool
		if err := tx.QueryRow(ctx, `select exists (select 1 from preventive_calculators where id = $1::uuid)`, id).Scan(&ok); err != nil {
			return mapWriteError(err)
		}
		if !ok {
			return ErrNotFound
		}
		q := `
		  select l.id::text, l.run_id::text, r.started_at, r.status, r.trigger, coalesce(u.name, ''),
		         l.filter_text, l.vehicle_id::text, l.vehicle_plate, l.fleet_number,
		         l.plan_id::text, l.plan_name, l.analysis_type, l.last_done_date, l.last_done_km, l.interval_text, l.next_km, l.next_date,
		         l.current_km, l.remaining_km, l.remaining_days, l.status, l.rule, l.note, nullif(l.order_code, '')
		    from preventive_calculator_logs l
		    join preventive_calculator_runs r on r.id = l.run_id
		    left join users u on u.id = r.triggered_by
		   where l.calculator_id = $1::uuid`
		args := []any{id}
		if runID != "" {
			args = append(args, runID)
			q += ` and l.run_id = $2::uuid`
		} else {
			q += ` and l.run_id = (select r2.id from preventive_calculator_runs r2 where r2.calculator_id = $1::uuid order by r2.started_at desc, r2.id desc limit 1)`
		}
		if status != "" {
			args = append(args, status)
			q += ` and r.status = $` + itoa(len(args))
		}
		args = append(args, limit)
		q += ` order by l.created_at, l.id limit $` + itoa(len(args))
		rows, err := tx.Query(ctx, q, args...)
		if err != nil {
			return mapWriteError(err)
		}
		defer rows.Close()
		for rows.Next() {
			var (
				l        CalcLog
				runAt    time.Time
				lastDone *time.Time
				nextDate *time.Time
			)
			if err := rows.Scan(&l.ID, &l.RunID, &runAt, &l.RunStatus, &l.RunTrigger, &l.TriggeredBy,
				&l.FilterText, &l.VehicleID, &l.VehiclePlate, &l.FleetNumber,
				&l.PlanID, &l.PlanName, &l.AnalysisType, &lastDone, &l.LastDoneKM, &l.IntervalText, &l.NextKM, &nextDate,
				&l.CurrentKM, &l.RemainingKM, &l.RemainingDay, &l.Status, &l.Rule, &l.Note, &l.OrderCode); err != nil {
				return err
			}
			l.RunAt = runAt.UTC().Format(time.RFC3339)
			if lastDone != nil {
				l.LastDoneDate = dateStr(*lastDone)
			}
			if nextDate != nil {
				l.NextDate = dateStr(*nextDate)
			}
			out = append(out, l)
		}
		return rows.Err()
	})
	return out, err
}

// ---------------------------------------------------------------------------------
// Execução

// runCalculatorTx avalia os ativos do calculador, grava a execução e uma linha de log por ativo
// avaliado e, se configurado, abre a O.S. de preventiva dos vencidos.
func (s *Service) runCalculatorTx(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, calcID, trigger string, now time.Time) (CalcRun, error) {
	trigger = normalizeCalcTrigger(trigger)
	cs, err := loadCalculators(ctx, tx, calcID)
	if err != nil {
		return CalcRun{}, err
	}
	if len(cs) == 0 {
		return CalcRun{}, ErrNotFound
	}
	calc := cs[0]
	if !calc.Enabled {
		return CalcRun{}, friendly("Este calculador está desativado. Ative-o para executar.")
	}
	ruler, _, _, _, err := s.loadRuler(ctx, tx)
	if err != nil {
		return CalcRun{}, err
	}
	allPlans, err := loadPlans(ctx, tx, "")
	if err != nil {
		return CalcRun{}, err
	}
	byID := map[string]PlanDetail{}
	for _, p := range allPlans {
		byID[p.ID] = p
	}
	var plans []PlanDetail // na ordem do calculador; só planos ativos
	for _, id := range calc.PlanIDs {
		if p, ok := byID[id]; ok && p.Enabled {
			plans = append(plans, p)
		}
	}
	vehicles, err := loadEvalVehicles(ctx, tx)
	if err != nil {
		return CalcRun{}, err
	}
	records, err := loadLastRecords(ctx, tx)
	if err != nil {
		return CalcRun{}, err
	}
	open, err := loadOpenPreventiveOrders(ctx, tx)
	if err != nil {
		return CalcRun{}, err
	}

	var runID string
	if err := tx.QueryRow(ctx, `
		insert into preventive_calculator_runs (tenant_id, calculator_id, trigger, triggered_by, started_at)
		values ($1::uuid, $2::uuid, $3, (select x.id from users x where x.id = $4::uuid), $5) returning id::text`,
		scope.TenantID.String(), calcID, trigger, scope.UserID.String(), now).Scan(&runID); err != nil {
		return CalcRun{}, mapWriteError(err)
	}

	only := analysisKM
	if calc.AnalysisType == "time" {
		only = analysisTime
	}
	ftext := filterText(calc.Filters)
	evaluated, opened := 0, 0
	for _, v := range vehicles {
		if !filtersMatch(calc.Filters, v) {
			continue
		}
		var plan *PlanDetail
		for i := range plans {
			if vehicleMatchesPlan(v.Kind, v.Brand, v.Model, plans[i].VehicleKind, plans[i].BrandModel) {
				plan = &plans[i]
				break
			}
		}
		if plan == nil {
			continue
		}
		evaluated++
		iv := plan.intervals()
		var last *preventiveHistory
		if h, ok := records[recordKey(v.ID, plan.ID)]; ok {
			hh := h
			last = &hh
		}
		res := classifyPreventive(preventiveInput{Intervals: iv, CurrentKM: v.KM, Last: last, Today: now, Ruler: ruler, Only: only})

		note := ""
		switch {
		case last == nil:
			note = "Sem histórico de preventiva"
		case res.Status == preventiveSemHistorico && only == analysisKM && iv.KM == 0:
			note = "O plano não tem intervalo em KM"
		case res.Status == preventiveSemHistorico && only == analysisTime && iv.Days == 0 && iv.Months == 0:
			note = "O plano não tem intervalo em dias ou meses"
		case res.Status == preventiveSemHistorico:
			note = "Falta a KM ou a data da última preventiva"
		}
		orderCode := ""
		var orderID *string
		if calc.AutoOpenOrders && res.Status == preventiveVencida {
			if _, has := open[v.ID]; has {
				note = "Vencida; já existe O.S. de preventiva aberta"
			} else if opened >= maxOrdersPerRun {
				note = "Vencida; limite de 50 O.S. por execução atingido"
			} else {
				id, code, _, err := openPreventiveOrderTx(ctx, tx, scope, v, *plan, calcID, "Aberta pelo calculador "+calc.Name)
				if err != nil {
					return CalcRun{}, err
				}
				open[v.ID] = [2]string{id, code}
				orderCode, orderID = code, &id
				opened++
				note = "O.S. de preventiva aberta"
			}
		}
		var lastDate *time.Time
		var lastKM *int
		if last != nil {
			if !last.Date.IsZero() {
				d := last.Date
				lastDate = &d
			}
			if last.KM > 0 {
				k := last.KM
				lastKM = &k
			}
		}
		if _, err := tx.Exec(ctx, `
			insert into preventive_calculator_logs
			  (tenant_id, run_id, calculator_id, vehicle_id, vehicle_plate, fleet_number, plan_id, plan_name, analysis_type, filter_text,
			   last_done_date, last_done_km, interval_text, next_km, next_date, current_km, remaining_km, remaining_days,
			   status, rule, note, order_id, order_code)
			values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7::uuid, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18,
			        $19, $20, $21, $22::uuid, $23)`,
			scope.TenantID.String(), runID, calcID, v.ID, v.Plate, v.Fleet, plan.ID, plan.Name, calc.AnalysisType, ftext,
			lastDate, lastKM, intervalText(iv, only), res.NextKM, res.NextDate, v.KM, res.RemainingKM, res.RemainingDays,
			res.Status, ruleForStatus(res.Status), note, orderID, orderCode); err != nil {
			return CalcRun{}, mapWriteError(err)
		}
	}
	if _, err := tx.Exec(ctx, `update preventive_calculator_runs set status = 'success', finished_at = now(), evaluated = $2, opened_orders = $3 where id = $1::uuid`,
		runID, evaluated, opened); err != nil {
		return CalcRun{}, err
	}
	return scanRun(tx.QueryRow(ctx, runSelect+` where r.id = $1::uuid`, runID))
}

// RunCalculator executa o calculador agora (execução manual) e devolve a execução e quantas O.S. abriu.
func (s *Service) RunCalculator(ctx context.Context, scope kxdb.Scope, id, trigger string) (CalcRun, error) {
	trigger = normalizeCalcTrigger(trigger)
	var run CalcRun
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) (err error) {
		run, err = s.runCalculatorTx(ctx, tx, scope, id, trigger, time.Now().UTC())
		return
	})
	if err != nil && !errors.Is(err, ErrNotFound) && !errors.Is(err, ErrValidation) {
		// a execução desfeita não deixa rastro: registra a falha numa transação à parte
		msg := "A execução falhou. Tente de novo."
		if rerr := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
			_, e := tx.Exec(ctx, `insert into preventive_calculator_runs (tenant_id, calculator_id, trigger, triggered_by, status, finished_at, error)
				select $1::uuid, c.id, $3, (select x.id from users x where x.id = $4::uuid), 'error', now(), $5
				  from preventive_calculators c where c.id = $2::uuid`,
				scope.TenantID.String(), id, trigger, scope.UserID.String(), msg)
			return e
		}); rerr != nil {
			slog.ErrorContext(ctx, "preventiva: registrar falha da execução", "err", rerr)
		}
	}
	return run, err
}

// RunDuePreventiveCalculators roda os calculadores cujo horário (no fuso da empresa) já passou hoje.
// Cada calculador dispara uma vez por dia; vale para várias instâncias da API ao mesmo tempo.
func (s *Service) RunDuePreventiveCalculators(ctx context.Context, now time.Time) (int, error) {
	type due struct {
		id, tenant, tz, runTime string
		lastOn                  *string
	}
	var candidates []due
	err := s.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			select c.id::text, c.tenant_id::text, coalesce(t.settings->>'timezone', 'America/Sao_Paulo'),
			       to_char(c.run_time, 'HH24:MI'), c.last_scheduled_on::text
			  from preventive_calculators c join tenants t on t.id = c.tenant_id
			 where c.enabled and c.run_time is not null and t.status = 'active'`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var d due
			if err := rows.Scan(&d.id, &d.tenant, &d.tz, &d.runTime, &d.lastOn); err != nil {
				return err
			}
			candidates = append(candidates, d)
		}
		return rows.Err()
	})
	if err != nil {
		return 0, err
	}
	ran := 0
	for _, d := range candidates {
		local := localDate(now, d.tz)
		today := local.Format("2006-01-02")
		if d.lastOn != nil && *d.lastOn == today {
			continue
		}
		loc, lerr := time.LoadLocation(d.tz)
		if lerr != nil {
			loc, _ = time.LoadLocation("America/Sao_Paulo")
			if loc == nil {
				loc = time.UTC
			}
		}
		ln := now.In(loc)
		if ln.Format("15:04") < d.runTime {
			continue
		}
		var claimed bool
		if err := s.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
			tag, err := tx.Exec(ctx, `update preventive_calculators set last_scheduled_on = $2::date
				where id = $1::uuid and enabled and last_scheduled_on is distinct from $2::date`, d.id, today)
			claimed = err == nil && tag.RowsAffected() == 1
			return err
		}); err != nil {
			slog.Error("preventiva: reservar execução agendada", "calculator", d.id, "err", err)
			continue
		}
		if !claimed {
			continue
		}
		tid, err := parseUUID(d.tenant)
		if err != nil {
			continue
		}
		if _, err := s.RunCalculator(ctx, kxdb.Scope{TenantID: tid}, d.id, "schedule"); err != nil {
			slog.Error("preventiva: execução agendada falhou", "calculator", d.id, "err", err)
			continue
		}
		ran++
	}
	return ran, nil
}

// RunPreventiveScheduler confere a cada minuto se algum calculador chegou ao horário de ativação.
// Bloqueia até o ctx ser cancelado; ligado em cmd/api com `go opsSvc.RunPreventiveScheduler(...)`.
func (s *Service) RunPreventiveScheduler(ctx context.Context) {
	tick := time.NewTicker(time.Minute)
	defer tick.Stop()
	for {
		if _, err := s.RunDuePreventiveCalculators(ctx, time.Now()); err != nil && ctx.Err() == nil {
			slog.ErrorContext(ctx, "preventiva: calculadores no horário", "err", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}
