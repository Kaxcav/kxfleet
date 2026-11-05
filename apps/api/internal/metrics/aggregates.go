package metrics

// Consumidor "metrics" (Parte 9): aplica eventos do outbox aos agregados
// agg_checklists_daily / agg_nc_daily / agg_vehicle_daily (day no fuso da
// unidade), recalcula vehicle_state (health score puro da Parte 8.3),
// incrementa tenant_data_version por evento e emite vehicle.state por
// veículo cujo health/blocked mudou. Ao fim da leva (AfterBatch), emite
// metrics.updated por tenant tocado — esses dois tipos persistidos são o
// que o SSE republica e o replay por Last-Event-ID cobre.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/events"
)

// inspectorSentinel — linha agregada "sem inspetor" (checklist com
// inspector_user_id nulo); nunca somar sentinela + inspetor (Parte 8.3).
var inspectorSentinel = uuid.Nil

// StartFromLatest: metrics constrói agregados do histórico (começa em 0).
func (s *Service) Name() string          { return "metrics" }
func (s *Service) StartFromLatest() bool { return false }

// Apply despacha o evento de domínio para o agregador correspondente;
// tipos alheios ao consumidor são ignorados (marcados applied no runner).
func (s *Service) Apply(ctx context.Context, tx pgx.Tx, q *dbgen.Queries, ev dbgen.Event) error {
	switch ev.Type {
	case "checklist.submitted":
		return s.applyChecklistSubmitted(ctx, tx, q, ev)
	case "photo.uploaded":
		return s.applyPhotoUploaded(ctx, tx, q, ev)
	case "nonconformity.opened":
		return s.applyNCOpened(ctx, tx, q, ev)
	case "nonconformity.resolved", "nonconformity.dismissed":
		return s.applyNCClosed(ctx, tx, q, ev)
	case "vehicle.blocked", "vehicle.unblocked":
		return s.applyVehicleEvent(ctx, tx, q, ev)
	case "vehicle.created":
		return s.applyVehicleEvent(ctx, tx, q, ev)
	default:
		return nil
	}
}

// --- checklist.submitted -----------------------------------------------------

func (s *Service) applyChecklistSubmitted(ctx context.Context, tx pgx.Tx, q *dbgen.Queries, ev dbgen.Event) error {
	var p checklistSubmittedPayload
	if err := parsePayload(ev.Payload, &p); err != nil {
		return err
	}
	completedAt, err := parseCompletedAt(p.CompletedAt)
	if err != nil {
		return err
	}
	loc, err := unitLocation(ctx, q, p.UnitID)
	if err != nil {
		return err
	}
	day := pgtype.Date{Time: completedAt.In(loc), Valid: true}

	inspector := inspectorSentinel
	if p.InspectorUserID != "" {
		if id, err := uuid.Parse(p.InspectorUserID); err == nil {
			inspector = id
		}
	}

	inc := dbgen.UpsertAggChecklistsDailyParams{
		TenantID: ev.TenantID, UnitID: p.UnitID, Day: day,
		InspectorUserID: inspector, Total: 1,
	}
	switch p.Result {
	case "approved":
		inc.Approved = 1
	case "approved_with_restrictions":
		inc.ApprovedRestricted = 1
	case "rejected":
		inc.Rejected = 1
	}
	if p.DaysSincePrev != nil {
		inc.DaysBetweenSum = *p.DaysSincePrev
		inc.DaysBetweenCount = 1
	}
	if err := q.UpsertAggChecklistsDaily(ctx, inc); err != nil {
		return fmt.Errorf("metrics: agg checklists daily: %w", err)
	}

	states := make([]vehicleStateCalc, 0, len(p.VehicleIDs))
	for _, vehicleID := range p.VehicleIDs {
		vinc := dbgen.UpsertAggVehicleDailyParams{
			TenantID: ev.TenantID, VehicleID: vehicleID, UnitID: p.UnitID, Day: day, Total: 1,
			Approved: inc.Approved, ApprovedRestricted: inc.ApprovedRestricted, Rejected: inc.Rejected,
		}
		if err := q.UpsertAggVehicleDaily(ctx, vinc); err != nil {
			return fmt.Errorf("metrics: agg vehicle daily: %w", err)
		}
		st, err := s.computeVehicleState(ctx, q, ev.TenantID, vehicleID)
		if err != nil {
			return err
		}
		states = append(states, st)
	}
	return s.commitVehicleStates(ctx, tx, q, ev.TenantID, states)
}

// --- photo.uploaded ----------------------------------------------------------

func (s *Service) applyPhotoUploaded(ctx context.Context, tx pgx.Tx, q *dbgen.Queries, ev dbgen.Event) error {
	var p photoUploadedPayload
	if err := parsePayload(ev.Payload, &p); err != nil {
		return err
	}
	cl, err := q.GetChecklistByID(ctx, p.ChecklistID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil // checklist fora do tenant ou removido: nada a agregar
	}
	if err != nil {
		return fmt.Errorf("metrics: checklist da foto: %w", err)
	}
	if cl.TenantID != ev.TenantID || cl.UnitID == nil {
		return nil
	}
	loc, err := unitLocation(ctx, q, *cl.UnitID)
	if err != nil {
		return err
	}
	inspector := inspectorSentinel
	if cl.InspectorUserID != nil {
		inspector = *cl.InspectorUserID
	}
	if err := q.UpsertAggChecklistsDaily(ctx, dbgen.UpsertAggChecklistsDailyParams{
		TenantID: ev.TenantID, UnitID: *cl.UnitID,
		Day: pgtype.Date{Time: cl.CompletedAt.Time.In(loc), Valid: true},
		InspectorUserID: inspector, Photos: 1,
	}); err != nil {
		return fmt.Errorf("metrics: agg foto: %w", err)
	}
	_, err = s.touchDataVersion(ctx, q, ev.TenantID)
	return err
}

// --- nonconformities ----------------------------------------------------------

func (s *Service) applyNCOpened(ctx context.Context, tx pgx.Tx, q *dbgen.Queries, ev dbgen.Event) error {
	var p nonconformityEventPayload
	if err := parsePayload(ev.Payload, &p); err != nil {
		return err
	}
	// day da abertura = completed_at da NC (copiado do checklist) no fuso da
	// unidade — o recomputador brute-force usa a mesma regra.
	nc, err := q.GetNonconformity(ctx, ev.AggregateID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("metrics: nc opened: %w", err)
	}
	if nc.TenantID != ev.TenantID || nc.UnitID == nil {
		return nil
	}
	loc, err := unitLocation(ctx, q, *nc.UnitID)
	if err != nil {
		return err
	}
	critical := int32(0)
	if p.Severity == "critical" {
		critical = 1
	}
	if err := q.UpsertAggNCDaily(ctx, dbgen.UpsertAggNCDailyParams{
		TenantID: ev.TenantID, UnitID: *nc.UnitID,
		Day:          pgtype.Date{Time: nc.CompletedAt.Time.In(loc), Valid: true},
		NcCategoryID: ncCategoryOrSentinel(nc.NcCategoryID),
		VehicleID:    nc.VehicleID, Opened: 1, Critical: critical,
	}); err != nil {
		return fmt.Errorf("metrics: agg nc daily: %w", err)
	}
	st, err := s.computeVehicleState(ctx, q, ev.TenantID, nc.VehicleID)
	if err != nil {
		return err
	}
	return s.commitVehicleStates(ctx, tx, q, ev.TenantID, []vehicleStateCalc{st})
}

func (s *Service) applyNCClosed(ctx context.Context, tx pgx.Tx, q *dbgen.Queries, ev dbgen.Event) error {
	var p nonconformityEventPayload
	if err := parsePayload(ev.Payload, &p); err != nil {
		return err
	}
	nc, err := q.GetNonconformity(ctx, ev.AggregateID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("metrics: nc closed: %w", err)
	}
	if nc.TenantID != ev.TenantID || nc.UnitID == nil {
		return nil
	}
	loc, err := unitLocation(ctx, q, *nc.UnitID)
	if err != nil {
		return err
	}
	// day da resolução = resolved_at (dismissed também grava resolved_at) no
	// fuso da unidade; fallback defensivo para agora.
	at := time.Now()
	if nc.ResolvedAt.Valid {
		at = nc.ResolvedAt.Time
	}
	if err := q.UpsertAggNCDaily(ctx, dbgen.UpsertAggNCDailyParams{
		TenantID: ev.TenantID, UnitID: *nc.UnitID,
		Day:          pgtype.Date{Time: at.In(loc), Valid: true},
		NcCategoryID: ncCategoryOrSentinel(nc.NcCategoryID),
		VehicleID:    nc.VehicleID, Resolved: 1,
	}); err != nil {
		return fmt.Errorf("metrics: agg nc resolved: %w", err)
	}
	st, err := s.computeVehicleState(ctx, q, ev.TenantID, nc.VehicleID)
	if err != nil {
		return err
	}
	return s.commitVehicleStates(ctx, tx, q, ev.TenantID, []vehicleStateCalc{st})
}

// --- veículos (created/blocked/unblocked) --------------------------------------

func (s *Service) applyVehicleEvent(ctx context.Context, tx pgx.Tx, q *dbgen.Queries, ev dbgen.Event) error {
	var p vehicleCreatedPayload // vehicle_id + unit_id: prefixo comum dos 3 tipos
	if err := parsePayload(ev.Payload, &p); err != nil {
		return err
	}
	st, err := s.computeVehicleState(ctx, q, ev.TenantID, p.VehicleID)
	if err != nil {
		return err
	}
	return s.commitVehicleStates(ctx, tx, q, ev.TenantID, []vehicleStateCalc{st})
}

// --- vehicle_state / health ---------------------------------------------------

// vehicleStateCalc é o estado recomputado de um veículo (antes do upsert).
type vehicleStateCalc struct {
	Found           bool // false = veículo inexistente ou de outro tenant
	VehicleID       uuid.UUID
	UnitID          *uuid.UUID
	LastChecklistAt pgtype.Timestamptz
	LastResult      pgtype.Text
	OpenNC          int
	OpenNCCritical  int
	HealthScore     int
	Components      []HealthComponent
	Blocked         bool
	// Changed: health_score ou blocked mudou em relação ao estado gravado
	// (ou o estado não existia) — só esses emitem vehicle.state.
	Changed bool
}

// computeVehicleState relê as fontes (NCs abertas, último checklist,
// cadência do tenant, status do veículo) e calcula o health score puro.
func (s *Service) computeVehicleState(ctx context.Context, q *dbgen.Queries, tenantID, vehicleID uuid.UUID) (vehicleStateCalc, error) {
	st := vehicleStateCalc{VehicleID: vehicleID}
	v, err := q.GetVehicle(ctx, vehicleID)
	if errors.Is(err, pgx.ErrNoRows) {
		return st, nil
	}
	if err != nil {
		return st, fmt.Errorf("metrics: vehicle: %w", err)
	}
	if v.TenantID != tenantID {
		return st, nil
	}
	st.Found = true
	st.UnitID = v.UnitID
	st.Blocked = v.Status == "blocked"

	sevs, err := q.CountOpenNCsBySeverity(ctx, dbgen.CountOpenNCsBySeverityParams{
		TenantID: tenantID, VehicleID: vehicleID,
	})
	if err != nil {
		return st, fmt.Errorf("metrics: ncs abertas: %w", err)
	}
	openBySeverity := map[string]int{}
	for _, row := range sevs {
		openBySeverity[row.Severity] = int(row.N)
		st.OpenNC += int(row.N)
		if row.Severity == "critical" {
			st.OpenNCCritical = int(row.N)
		}
	}

	last, err := q.GetVehicleLastChecklist(ctx, dbgen.GetVehicleLastChecklistParams{
		TenantID: tenantID, VehicleID: vehicleID,
	})
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return st, fmt.Errorf("metrics: último checklist: %w", err)
	}
	lastResult := ""
	if err == nil {
		st.LastChecklistAt = pgtype.Timestamptz{Time: last.CompletedAt.Time, Valid: true}
		st.LastResult = pgtype.Text{String: last.Result, Valid: true}
		lastResult = last.Result
	}

	loc := tenantLocationFallback
	if st.UnitID != nil {
		l, err := unitLocation(ctx, q, *st.UnitID)
		if err != nil {
			return st, err
		}
		loc = l
	}
	cadence, err := q.GetTenantChecklistCadence(ctx, tenantID)
	if err != nil {
		return st, fmt.Errorf("metrics: cadência: %w", err)
	}
	var daysWithout int
	if st.LastChecklistAt.Valid {
		daysWithout = civilDaysBetween(st.LastChecklistAt.Time.In(loc), time.Now().In(loc))
	} else {
		// Nunca inspecionado: conta a partir do created_at do veículo
		// (mesma referência do expected/overdue do /today).
		daysWithout = civilDaysBetween(v.CreatedAt.Time.In(loc), time.Now().In(loc))
	}

	score, components := ComputeHealth(HealthInput{
		OpenBySeverity:       openBySeverity,
		DaysWithoutChecklist: daysWithout,
		CadenceDays:          int(cadence),
		LastResult:           lastResult,
	})
	st.HealthScore = score
	st.Components = components

	prev, err := q.GetVehicleState(ctx, vehicleID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		st.Changed = true
	case err != nil:
		return st, fmt.Errorf("metrics: vehicle state atual: %w", err)
	default:
		st.Changed = int(prev.HealthScore) != score || prev.Blocked != st.Blocked
	}
	return st, nil
}

// commitVehicleStates incrementa a data_version do tenant UMA vez por
// evento, persiste os estados e emite vehicle.state para os que mudaram.
func (s *Service) commitVehicleStates(ctx context.Context, tx pgx.Tx, q *dbgen.Queries, tenantID uuid.UUID, states []vehicleStateCalc) error {
	version, err := s.touchDataVersion(ctx, q, tenantID)
	if err != nil {
		return err
	}
	for _, st := range states {
		if !st.Found {
			continue
		}
		componentsJSON, err := json.Marshal(st.Components)
		if err != nil {
			return fmt.Errorf("metrics: components: %w", err)
		}
		if err := q.UpsertVehicleState(ctx, dbgen.UpsertVehicleStateParams{
			TenantID: tenantID, VehicleID: st.VehicleID, UnitID: st.UnitID,
			LastChecklistAt: st.LastChecklistAt, LastResult: st.LastResult,
			OpenNc: int32(st.OpenNC), OpenNcCritical: int32(st.OpenNCCritical),
			HealthScore: int32(st.HealthScore), HealthComponents: componentsJSON,
			Blocked: st.Blocked, DataVersion: version,
		}); err != nil {
			return fmt.Errorf("metrics: upsert vehicle state: %w", err)
		}
		if st.Changed {
			if err := events.Emit(ctx, tx, events.Event{
				TenantID: tenantID, Type: "vehicle.state",
				AggregateType: "vehicle", AggregateID: st.VehicleID,
				Payload: map[string]any{
					"vehicle_id":   st.VehicleID.String(),
					"health_score": st.HealthScore,
					"blocked":      st.Blocked,
				},
			}); err != nil {
				return fmt.Errorf("metrics: emit vehicle.state: %w", err)
			}
		}
	}
	return nil
}

// --- tenant_data_version + metrics.updated -------------------------------------

// touchDataVersion incrementa a versão do tenant (1× por evento aplicado)
// e registra o tenant para o metrics.updated do fim da leva.
func (s *Service) touchDataVersion(ctx context.Context, q *dbgen.Queries, tenantID uuid.UUID) (int64, error) {
	row, err := q.IncrementTenantDataVersion(ctx, tenantID)
	if err != nil {
		return 0, fmt.Errorf("metrics: increment tenant data version: %w", err)
	}
	s.mu.Lock()
	if s.touched == nil {
		s.touched = map[uuid.UUID]int64{}
	}
	if row.Version > s.touched[tenantID] {
		s.touched[tenantID] = row.Version
	}
	s.mu.Unlock()
	return row.Version, nil
}

// AfterBatch emite metrics.updated por tenant tocado na leva (o SSE
// republica; o replay por Last-Event-ID cobre clientes que reconectam).
func (s *Service) AfterBatch(ctx context.Context) error {
	s.mu.Lock()
	m := s.touched
	s.touched = nil
	s.mu.Unlock()
	for tenantID, version := range m {
		err := s.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
			return events.Emit(ctx, tx, events.Event{
				TenantID: tenantID, Type: "metrics.updated",
				AggregateType: "tenant", AggregateID: tenantID,
				Payload: map[string]any{
					"dashboard_ids": []string{},
					"data_version":  version,
				},
			})
		})
		if err != nil {
			return fmt.Errorf("metrics: emit metrics.updated: %w", err)
		}
	}
	return nil
}

// --- helpers de data/fuso -------------------------------------------------------

// unitLocation carrega o fuso IANA da unidade.
func unitLocation(ctx context.Context, q *dbgen.Queries, unitID uuid.UUID) (*time.Location, error) {
	tz, err := q.GetUnitTimezone(ctx, unitID)
	if err != nil {
		return nil, fmt.Errorf("metrics: timezone da unidade: %w", err)
	}
	loc, err := time.LoadLocation(tz)
	if err != nil {
		return nil, fmt.Errorf("metrics: timezone inválido %q: %w", tz, err)
	}
	return loc, nil
}

var tenantLocationFallback = func() *time.Location {
	loc, err := time.LoadLocation("America/Sao_Paulo")
	if err != nil {
		return time.UTC
	}
	return loc
}()

// civilDaysBetween conta dias civis entre duas datas já no fuso local.
func civilDaysBetween(from, to time.Time) int {
	f := time.Date(from.Year(), from.Month(), from.Day(), 0, 0, 0, 0, from.Location())
	t := time.Date(to.Year(), to.Month(), to.Day(), 0, 0, 0, 0, to.Location())
	return int(t.Sub(f).Hours() / 24)
}

func ncCategoryOrSentinel(id *uuid.UUID) uuid.UUID {
	if id == nil {
		return uuid.Nil
	}
	return *id
}
