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
