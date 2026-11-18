package metrics

// Motor de alertas da Parte 9 — consumidor "alerts" + varredura por tempo.
//
// Regras por evento (Apply): critical_nc, nc_rate_above_baseline e
// category_spike a cada nonconformity.opened; vehicle_blocked a cada
// vehicle.blocked. Regra por tempo (no_checklist_days): ticker de 15 min
// (SweepNoChecklistRules).
//
// Dedupe diário: dedupe_key = rule_id:subject_id:yyyy-mm-dd no fuso do
// tenant (unique tenant+dedupe_key no banco) — um alerta por regra/sujeito/
// dia, sem duplicar. Toda inserção efetiva emite alert.triggered na mesma
// tx (consumido por notifications e sse). Baseline zero NÃO dispara
// nc_rate/category_spike (sem histórico não há anomalia de taxa).

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"kxfleet/api/internal/access"
	dbgen "kxfleet/api/internal/gen/db"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/events"
)

// AlertEngine é o consumidor "alerts" do runner.
type AlertEngine struct {
	pools  *kxdb.Pools
	policy access.Reader
}

func NewAlertEngine(pools *kxdb.Pools) *AlertEngine { return &AlertEngine{pools: pools} }

// SetPolicy injeta o leitor da política da Central de controle (chave mod.alertas):
// com o módulo desligado nenhuma regra de alerta dispara. Opcional: sem ele, ligado.
func (e *AlertEngine) SetPolicy(r access.Reader) { e.policy = r }

// alertsEnabled lê mod.alertas do tenant. Erro de leitura sobe: o consumidor tenta
// o evento de novo (alerta atrasado é melhor que alerta indevido ou perdido).
func (e *AlertEngine) alertsEnabled(ctx context.Context, tenantID uuid.UUID) (bool, error) {
	return access.Enabled(ctx, e.policy, tenantID, access.KeyAlertas)
}

func (e *AlertEngine) Name() string          { return "alerts" }
func (e *AlertEngine) StartFromLatest() bool { return false }

// Apply avalia as regras disparadas por evento.
func (e *AlertEngine) Apply(ctx context.Context, tx pgx.Tx, q *dbgen.Queries, ev dbgen.Event) error {
	if ev.Type == "nonconformity.opened" || ev.Type == "vehicle.blocked" {
		// uma leitura da política por evento (pool próprio: não aborta a tx do consumidor)
		on, err := e.alertsEnabled(ctx, ev.TenantID)
		if err != nil {
			return err
		}
		if !on {
			return nil
		}
	}
	switch ev.Type {
	case "nonconformity.opened":
		var p nonconformityEventPayload
		if err := parsePayload(ev.Payload, &p); err != nil {
			return err
		}
		if p.Severity == "critical" {
			if err := e.evalCriticalNC(ctx, tx, q, ev.TenantID, p); err != nil {
				return err
			}
		}
		if err := e.evalNCRate(ctx, tx, q, ev.TenantID, p); err != nil {
			return err
		}
		return e.evalCategorySpike(ctx, tx, q, ev.TenantID, p)
	case "vehicle.blocked":
		var p vehicleStateEventPayload
		if err := parsePayload(ev.Payload, &p); err != nil {
			return err
		}
		return e.evalVehicleBlocked(ctx, tx, q, ev.TenantID, p)
	default:
		return nil
	}
}

// --- regras por evento ---------------------------------------------------------

func (e *AlertEngine) evalCriticalNC(ctx context.Context, tx pgx.Tx, q *dbgen.Queries, tenantID uuid.UUID, p nonconformityEventPayload) error {
	rules, err := e.rulesOfType(ctx, q, tenantID, "critical_nc")
	if err != nil {
		return err
	}
	for _, rule := range rules {
		if err := e.trigger(ctx, tx, q, rule, p.UnitID, "vehicle", p.VehicleID,
			paramSeverity(rule.Params, "critical"),
			map[string]any{"observed": 1.0, "threshold": 1.0, "window": "event"}); err != nil {
			return err
		}
	}
	return nil
}

func (e *AlertEngine) evalNCRate(ctx context.Context, tx pgx.Tx, q *dbgen.Queries, tenantID uuid.UUID, p nonconformityEventPayload) error {
	if p.UnitID == nil {
		return nil // alerta de taxa é por unidade
	}
	rules, err := e.rulesOfType(ctx, q, tenantID, "nc_rate_above_baseline")
	if err != nil {
		return err
	}
	for _, rule := range rules {
		params := paramsOf(rule.Params)
		windowDays := intParam(params, "window_days", 7)
		baselineDays := intParam(params, "baseline_days", 28)
		factor := floatParam(params, "factor", 2)
		now := time.Now()
		windowStart := now.AddDate(0, 0, -windowDays)
		baselineStart := windowStart.AddDate(0, 0, -baselineDays)
		obsN, err := q.CountNCsOpenedBetween(ctx, dbgen.CountNCsOpenedBetweenParams{
			TenantID: tenantID, UnitID: p.UnitID,
			FromTs: pgtype.Timestamptz{Time: windowStart, Valid: true},
			ToTs:   pgtype.Timestamptz{Time: now, Valid: true},
		})
		if err != nil {
			return fmt.Errorf("alerts: nc rate janela: %w", err)
		}
		baseN, err := q.CountNCsOpenedBetween(ctx, dbgen.CountNCsOpenedBetweenParams{
			TenantID: tenantID, UnitID: p.UnitID,
			FromTs: pgtype.Timestamptz{Time: baselineStart, Valid: true},
			ToTs:   pgtype.Timestamptz{Time: windowStart, Valid: true},
		})
		if err != nil {
			return fmt.Errorf("alerts: nc rate baseline: %w", err)
		}
		observed := float64(obsN) / float64(windowDays)
		baseline := float64(baseN) / float64(baselineDays)
		threshold := baseline * factor
		if baseline <= 0 || observed < threshold {
			continue // sem histórico não há anomalia de taxa (decisão #25)
		}
		if err := e.trigger(ctx, tx, q, rule, p.UnitID, "unit", *p.UnitID,
			paramSeverity(rule.Params, "high"),
			map[string]any{"observed": observed, "baseline": baseline, "threshold": threshold,
				"window": fmt.Sprintf("%dd", windowDays)}); err != nil {
			return err
		}
	}
	return nil
}

func (e *AlertEngine) evalCategorySpike(ctx context.Context, tx pgx.Tx, q *dbgen.Queries, tenantID uuid.UUID, p nonconformityEventPayload) error {
	if p.NcCategoryID == nil {
		return nil // sem categoria não há spike por categoria
	}
	rules, err := e.rulesOfType(ctx, q, tenantID, "category_spike")
	if err != nil {
		return err
	}
	for _, rule := range rules {
		params := paramsOf(rule.Params)
		// regra pode mirar uma categoria específica (params.nc_category_id)
		if focus := strParam(params, "nc_category_id"); focus != "" {
			id, err := uuid.Parse(focus)
			if err != nil || id != *p.NcCategoryID {
				continue
			}
		}
		windowDays := intParam(params, "window_days", 7)
		baselineDays := intParam(params, "baseline_days", 28)
		factor := floatParam(params, "factor", 2)
		now := time.Now()
		windowStart := now.AddDate(0, 0, -windowDays)
		baselineStart := windowStart.AddDate(0, 0, -baselineDays)
		obsN, err := q.CountNCsOpenedBetween(ctx, dbgen.CountNCsOpenedBetweenParams{
			TenantID: tenantID, UnitID: p.UnitID, NcCategoryID: p.NcCategoryID,
			FromTs: pgtype.Timestamptz{Time: windowStart, Valid: true},
			ToTs:   pgtype.Timestamptz{Time: now, Valid: true},
		})
		if err != nil {
			return fmt.Errorf("alerts: category spike janela: %w", err)
		}
		baseN, err := q.CountNCsOpenedBetween(ctx, dbgen.CountNCsOpenedBetweenParams{
			TenantID: tenantID, UnitID: p.UnitID, NcCategoryID: p.NcCategoryID,
			FromTs: pgtype.Timestamptz{Time: baselineStart, Valid: true},
			ToTs:   pgtype.Timestamptz{Time: windowStart, Valid: true},
		})
		if err != nil {
			return fmt.Errorf("alerts: category spike baseline: %w", err)
		}
		observed := float64(obsN) / float64(windowDays)
		baseline := float64(baseN) / float64(baselineDays)
		threshold := baseline * factor
		if baseline <= 0 || observed < threshold {
			continue
		}
		if err := e.trigger(ctx, tx, q, rule, p.UnitID, "category", *p.NcCategoryID,
			paramSeverity(rule.Params, "medium"),
			map[string]any{"observed": observed, "baseline": baseline, "threshold": threshold,
				"window": fmt.Sprintf("%dd", windowDays)}); err != nil {
			return err
		}
	}
	return nil
}

func (e *AlertEngine) evalVehicleBlocked(ctx context.Context, tx pgx.Tx, q *dbgen.Queries, tenantID uuid.UUID, p vehicleStateEventPayload) error {
	rules, err := e.rulesOfType(ctx, q, tenantID, "vehicle_blocked")
	if err != nil {
		return err
	}
	for _, rule := range rules {
		if err := e.trigger(ctx, tx, q, rule, p.UnitID, "vehicle", p.VehicleID,
			paramSeverity(rule.Params, "high"),
			map[string]any{"observed": 1.0, "threshold": 1.0, "window": "event"}); err != nil {
			return err
		}
	}
	return nil
}

// --- regra por tempo (ticker 15 min) --------------------------------------------

// SweepNoChecklistRules avalia no_checklist_days para todos os tenants:
// veículos active cuja referência (último checklist ou created_at) está há
// pelo menos params.days dias civis sem checklist (fuso da unidade).
// Cada disparo é uma tx própria — um erro não aborta a varredura.
func (e *AlertEngine) SweepNoChecklistRules(ctx context.Context) error {
	q := dbgen.New(e.pools.Worker)
	tenants, err := q.ListTenantsRetention(ctx)
	if err != nil {
		return fmt.Errorf("alerts sweep: tenants: %w", err)
	}
	for _, t := range tenants {
		on, err := e.alertsEnabled(ctx, t.ID)
		if err != nil {
			return fmt.Errorf("alerts sweep: política: %w", err)
		}
		if !on {
			continue
		}
		rules, err := q.ListEnabledAlertRules(ctx, dbgen.ListEnabledAlertRulesParams{
			TenantID: t.ID, RuleType: pgtype.Text{String: "no_checklist_days", Valid: true},
		})
		if err != nil {
			return fmt.Errorf("alerts sweep: regras: %w", err)
		}
		if len(rules) == 0 {
			continue
		}
		states, err := q.ListVehicleStateForSweep(ctx, t.ID)
		if err != nil {
			return fmt.Errorf("alerts sweep: vehicle state: %w", err)
		}
		for _, rule := range rules {
			days := intParam(paramsOf(rule.Params), "days", 2)
			for _, st := range states {
				if st.VehicleStatus != "active" {
					continue
				}
				if len(rule.UnitIds) > 0 && (st.UnitID == nil || !containsUUID(rule.UnitIds, *st.UnitID)) {
					continue
				}
				loc, err := time.LoadLocation(st.UnitTimezone)
				if err != nil {
					loc = tenantLocationFallback
				}
				ref := st.VehicleCreatedAt
				if st.LastChecklistAt.Valid {
					ref = st.LastChecklistAt
				}
				daysWithout := civilDaysBetween(ref.Time.In(loc), time.Now().In(loc))
				if daysWithout < days {
					continue
				}
				today := time.Now().In(loc).Format("2006-01-02")
				if err := e.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
					return e.trigger(ctx, tx, dbgen.New(tx), rule, st.UnitID, "vehicle", st.VehicleID,
						paramSeverity(rule.Params, "medium"),
						map[string]any{"observed": float64(daysWithout), "threshold": float64(days),
							"window": "day:" + today})
				}); err != nil {
					return fmt.Errorf("alerts sweep: disparar regra %s: %w", rule.ID, err)
				}
			}
		}
	}
	return nil
}

// --- trigger comum ----------------------------------------------------------------

// trigger aplica o escopo de unidades da regra, o dedupe diário (fuso do
// tenant) e, na inserção efetiva, emite alert.triggered com o alerta
// completo no payload (SSE envia {alert} como está; notifications lê).
func (e *AlertEngine) trigger(ctx context.Context, tx pgx.Tx, q *dbgen.Queries, rule dbgen.AlertRule, unitID *uuid.UUID, subjectType string, subjectID uuid.UUID, severity string, explanation map[string]any) error {
	// unit_ids da regra: vazio = todas as unidades; preenchida exige match.
	if len(rule.UnitIds) > 0 && (unitID == nil || !containsUUID(rule.UnitIds, *unitID)) {
		return nil
	}
	tz, err := q.GetTenantTimezone(ctx, rule.TenantID)
	if err != nil {
		return fmt.Errorf("alerts: timezone do tenant: %w", err)
	}
	loc, err := time.LoadLocation(tz)
	if err != nil {
		loc = tenantLocationFallback
	}
	day := time.Now().In(loc).Format("2006-01-02")
	explJSON, err := json.Marshal(explanation)
	if err != nil {
		return fmt.Errorf("alerts: explanation: %w", err)
	}
	row, err := q.InsertAlert(ctx, dbgen.InsertAlertParams{
		TenantID: rule.TenantID, RuleID: &rule.ID, UnitID: unitID,
		SubjectType: subjectType, SubjectID: subjectID, Severity: severity,
		Explanation: explJSON,
		DedupeKey:   rule.ID.String() + ":" + subjectID.String() + ":" + day,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil // dedupe do dia: já existe alerta para regra+sujeito
	}
	if err != nil {
		return fmt.Errorf("alerts: inserir: %w", err)
	}
	return events.Emit(ctx, tx, events.Event{
		TenantID: rule.TenantID, Type: "alert.triggered",
		AggregateType: "alert", AggregateID: row.ID,
		Payload: map[string]any{"alert": alertEventPayload(row, rule.Name)},
	})
}

// alertEventPayload é o alerta completo no envelope do SSE (Parte 3.4).
func alertEventPayload(a dbgen.Alert, ruleName string) map[string]any {
	var explanation map[string]any
	_ = json.Unmarshal(a.Explanation, &explanation)
	out := map[string]any{
		"id":           a.ID.String(),
		"tenant_id":    a.TenantID.String(),
		"subject_type": a.SubjectType,
		"subject_id":   a.SubjectID.String(),
		"severity":     a.Severity,
		"status":       a.Status,
		"explanation":  explanation,
		"dedupe_key":   a.DedupeKey,
		"triggered_at": a.TriggeredAt.Time.UTC().Format(time.RFC3339Nano),
		"rule_name":    ruleName,
	}
	if a.RuleID != nil {
		out["rule_id"] = a.RuleID.String()
	}
	if a.UnitID != nil {
		out["unit_id"] = a.UnitID.String()
	}
	return out
}

func (e *AlertEngine) rulesOfType(ctx context.Context, q *dbgen.Queries, tenantID uuid.UUID, ruleType string) ([]dbgen.AlertRule, error) {
	rules, err := q.ListEnabledAlertRules(ctx, dbgen.ListEnabledAlertRulesParams{
		TenantID: tenantID, RuleType: pgtype.Text{String: ruleType, Valid: true},
	})
	if err != nil {
		return nil, fmt.Errorf("alerts: listar regras %s: %w", ruleType, err)
	}
	return rules, nil
}

// --- params jsonb -----------------------------------------------------------------

func paramsOf(raw []byte) map[string]any {
	if len(raw) == 0 {
		return map[string]any{}
	}
	var m map[string]any
	if err := json.Unmarshal(raw, &m); err != nil {
		return map[string]any{}
	}
	return m
}

func intParam(m map[string]any, key string, def int) int {
	if v, ok := m[key].(float64); ok && v > 0 {
		return int(v)
	}
	return def
}

func floatParam(m map[string]any, key string, def float64) float64 {
	if v, ok := m[key].(float64); ok && v > 0 {
		return v
	}
	return def
}

func strParam(m map[string]any, key string) string {
	if v, ok := m[key].(string); ok {
		return v
	}
	return ""
}

// paramSeverity: params.severity sobrescreve o default da regra (decisão #24).
func paramSeverity(raw []byte, def string) string {
	if s := strParam(paramsOf(raw), "severity"); s != "" {
		switch s {
		case "critical", "high", "medium", "low":
			return s
		}
	}
	return def
}

func containsUUID(ids []uuid.UUID, id uuid.UUID) bool {
	for _, x := range ids {
		if x == id {
			return true
		}
	}
	return false
}
