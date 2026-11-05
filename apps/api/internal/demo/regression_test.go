package demo

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// TestFullScaleRealPathCalibration exercita os 4.900 planos reais do volume
// default. O estado simulado aplica a mesma regra persistida pelo seed: todos
// os críticos bloqueiam na ingestão; só os três forçados permanecem assim após
// a liquidação. O estado real em Postgres é coberto por TestSeedAcceptance.
func TestFullScaleRealPathCalibration(t *testing.T) {
	opts := SeedOptions{Days: 8, Scale: 100, Now: time.Date(2026, 11, 5, 12, 0, 0, 0, time.UTC)}
	tenant, err := buildTenantPlan(TenantTransnorte, TransnorteCadenceDays, TransnorteInspectors,
		TransnorteManagers, TransnorteTractors, TransnorteTrailers, opts)
	require.NoError(t, err)

	plans := make([]*checklistPlan, 0, TransnorteTractors*7)
	keep := map[uuid.UUID]bool{}
	for day := 6; day >= 0; day-- {
		dayPlans, err := tenant.dayPlans(day, opts, false)
		require.NoError(t, err)
		if day == 0 {
			require.GreaterOrEqual(t, len(dayPlans), blockedToday)
			for _, p := range dayPlans[:blockedToday] {
				keep[p.ClientID] = true
			}
		}
		plans = append(plans, dayPlans...)
	}
	require.Len(t, plans, 4900)

	blocked := map[uuid.UUID]bool{}
	criticals := 0
	for _, p := range plans {
		if !p.hasCriticalNOK() {
			continue
		}
		criticals++
		blocked[p.Vehicles[0].ID] = true
	}
	require.InDelta(t, seedCriticalRate, float64(criticals)/float64(len(plans)), 0.0015)
	require.Greater(t, len(blocked), blockedToday, "regressão: sem liquidação há bloqueios residuais")

	for _, p := range plans {
		if p.hasCriticalNOK() && !keep[p.ClientID] {
			delete(blocked, p.Vehicles[0].ID)
		}
	}
	// Um veículo com outro crítico forçado continua bloqueado.
	for _, p := range plans {
		if p.hasCriticalNOK() && keep[p.ClientID] {
			blocked[p.Vehicles[0].ID] = true
		}
	}
	require.Len(t, blocked, blockedToday)
}

// TestFullScaleHistoricalCriticalCollision reproduz a colisão encontrada na R2:
// uma crítica bulk antiga aberta impedia o desbloqueio de uma crítica real já
// liquidada. Além dos 126.000 planos, confere a paridade das decisões de NC com
// os acumuladores usados pelo COPY de agg_nc_daily.
func TestFullScaleHistoricalCriticalCollision(t *testing.T) {
	opts := SeedOptions{Days: 180, Scale: 100, Now: time.Date(2026, 11, 5, 12, 0, 0, 0, time.UTC)}
	tenant, err := buildTenantPlan(TenantTransnorte, TransnorteCadenceDays, TransnorteInspectors,
		TransnorteManagers, TransnorteTractors, TransnorteTrailers, opts)
	require.NoError(t, err)
	residual := uuid.MustParse("b9d42870-86c9-588d-8733-9b72102801a8")

	keep := map[uuid.UUID]bool{}
	today, err := tenant.dayPlans(0, opts, false)
	require.NoError(t, err)
	require.GreaterOrEqual(t, len(today), blockedToday)
	for _, p := range today[:blockedToday] {
		keep[p.ClientID] = true
	}

	total, criticals := 0, 0
	legacyHistoricalOpen, historicalOpen, realNonKeep, forced := 0, 0, 0, 0
	dbOpened, dbResolved, aggOpened, aggResolved := 0, 0, 0, 0
	sawHistoricalCollision, sawRealCollision := false, false
	openHistorical := map[uuid.UUID]bool{}
	realCritical := map[uuid.UUID]bool{}
	finalBlocked := map[uuid.UUID]bool{}

	for day := opts.Days - 1; day >= 0; day-- {
		plans, err := tenant.dayPlans(day, opts, false)
		require.NoError(t, err)
		aggs := newDayAggs()
		for _, p := range plans {
			total++
			vehicleID := p.Vehicles[0].ID
			if p.hasCriticalNOK() {
				criticals++
				switch {
				case day >= 8:
					if legacyBulkCriticalOpen(p) {
						legacyHistoricalOpen++
						if vehicleID == residual {
							sawHistoricalCollision = true
						}
					}
				case keep[p.ClientID]:
					forced++
					finalBlocked[vehicleID] = true
				default:
					realNonKeep++
					realCritical[vehicleID] = true
					if vehicleID == residual {
						sawRealCollision = true
					}
				}
			}

			if day < 7 {
				continue
			}
			for _, d := range decideNCs(tenant, p) {
				dbOpened++
				if d.resolved {
					dbResolved++
				} else if d.item.Severity == "critical" {
					historicalOpen++
					if day >= 8 {
						openHistorical[vehicleID] = true
					}
				}
			}
			pending := aggs.acc(p, tenant, day == opts.Days-1)
			aggResolved += len(pending)
		}
		if day < 7 {
			continue
		}
		for _, nc := range aggs.nc {
			aggOpened += nc.opened
			aggResolved += nc.resolved
		}
	}

	for vehicleID := range realCritical {
		if openHistorical[vehicleID] {
			finalBlocked[vehicleID] = true
		}
	}
	require.Equal(t, TransnorteTractors*180, total)
	require.InDelta(t, seedCriticalRate, float64(criticals)/float64(total), 0.0005)
	require.GreaterOrEqual(t, legacyHistoricalOpen, 61, "cenário determinístico da R2 deve permanecer identificável")
	require.Positive(t, realNonKeep)
	require.Equal(t, blockedToday, forced)
	require.True(t, sawHistoricalCollision, "veículo da R2 deve ter a crítica bulk que antes ficava aberta")
	require.True(t, sawRealCollision, "veículo da R2 deve ter a crítica real não forçada")
	require.Zero(t, historicalOpen, "nenhuma NC bloqueante histórica pode ficar aberta")
	require.Equal(t, dbOpened, aggOpened, "nonconformities × agg_nc_daily.opened")
	require.Equal(t, dbResolved, aggResolved, "nonconformities × agg_nc_daily.resolved")
	require.Len(t, finalBlocked, blockedToday)
	require.False(t, finalBlocked[residual], "colisão da R2 não pode deixar um quarto bloqueado")
}

// legacyBulkCriticalOpen identifica a decisão anterior à correção sem alterar
// o novo comportamento: o primeiro Float64 do stream decide os 80% históricos.
func legacyBulkCriticalOpen(p *checklistPlan) bool {
	for _, it := range p.Items {
		if it.Answer == "nok" && it.Severity == "critical" {
			rng := newStream(runSeed, "nc", p.ClientID.String(), it.ItemCode)
			return rng.Float64() >= ncResolveFrac
		}
	}
	return false
}

func TestLiveCriticalRate(t *testing.T) {
	const samples = 12000
	criticals, withNOK := 0, 0
	now := time.Date(2026, 11, 5, 12, 0, 0, 0, time.UTC)
	for i := range samples {
		p, err := Generate(liveGenerateOptions(tenantID(TenantTransnorte), 2, fakeVehicle(i), fakeInspector(), now, false))
		require.NoError(t, err)
		if p.hasCriticalNOK() {
			criticals++
		}
		if p.NOKCount > 0 {
			withNOK++
		}
	}
	require.InDelta(t, liveCriticalRate, float64(criticals)/samples, 0.004,
		"injetor deve produzir 2%% de críticos com tolerância estatística")
	require.InDelta(t, 0.45, float64(withNOK)/samples, 0.04)
}

type retryObjectStore struct {
	mu      sync.Mutex
	calls   map[string]int
	deleted map[string]bool
}

func (s *retryObjectStore) Delete(_ context.Context, key string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.calls[key]++
	if s.calls[key] < 3 {
		return errors.New("falha temporária")
	}
	s.deleted[key] = true
	return nil
}

func TestCleanupOldObjectsRetries(t *testing.T) {
	store := &retryObjectStore{calls: map[string]int{}, deleted: map[string]bool{}}
	svc := &Service{s3: store}
	svc.cleanupOldObjects(context.Background(), []string{"old-a", "old-b"})
	require.Equal(t, map[string]int{"old-a": 3, "old-b": 3}, store.calls)
	require.Equal(t, map[string]bool{"old-a": true, "old-b": true}, store.deleted)
}
