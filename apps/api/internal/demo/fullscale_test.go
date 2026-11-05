package demo_test

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/demo"
	"kxfleet/api/internal/metrics"
)

// TestSeedFullScalePostgres é o aceite real opt-in de 180 dias. O teste unitário
// TestFullScaleHistoricalCriticalCollision sempre cobre a mesma colisão; este
// aceite é opt-in porque cria 126 mil checklists e drena todo o outbox real.
func TestSeedFullScalePostgres(t *testing.T) {
	if os.Getenv("KXFLEET_FULL_SCALE") != "1" {
		t.Skip("aceite full-scale opt-in: execute com KXFLEET_FULL_SCALE=1 e Docker saudável")
	}
	env := newTestEnv(t) // falha/skip do provider permanece visível com -v
	stats, err := env.svc.Seed(context.Background(), demo.SeedOptions{
		Days: 180, Scale: 100, Workers: 16,
		Now: time.Date(2026, 11, 5, 12, 0, 0, 0, time.UTC),
	})
	require.NoError(t, err)
	tid := stats.Tenants[demo.TenantTransnorte]
	require.InDelta(t, 126000, stats.Checklists[demo.TenantTransnorte], 126000*0.02)
	require.Equal(t, int64(0), stats.DefaultParts)
	require.Equal(t, int64(3), env.count(t,
		`select count(*) from vehicles where tenant_id = $1 and status = 'blocked'`, tid))
	require.Equal(t, int64(3), env.count(t,
		`select count(*) from nonconformities where tenant_id = $1 and severity = 'critical'
		 and status in ('open', 'in_progress')`, tid))
	require.Equal(t, int64(1), env.count(t,
		`select count(*) from vehicles where id = 'b9d42870-86c9-588d-8733-9b72102801a8' and status = 'active'`))

	var criticalChecklists int64
	require.NoError(t, env.admin.QueryRow(context.Background(),
		`select count(distinct checklist_id) from nonconformities
		 where tenant_id = $1 and severity = 'critical'`, tid).Scan(&criticalChecklists))
	require.InDelta(t, 0.003, float64(criticalChecklists)/float64(stats.Checklists[demo.TenantTransnorte]), 0.0005)

	runner := metrics.NewRunner(env.pools, env.metricsSvc)
	runnerCtx, stopRunner := context.WithCancel(context.Background())
	runnerDone := make(chan error, 1)
	go func() { runnerDone <- runner.Run(runnerCtx) }()
	waitFullScaleRunnerDrained(t, env)
	stopRunner()
	require.NoError(t, <-runnerDone)

	for slug, tenantID := range stats.Tenants {
		var aggOpened, aggResolved, dbOpened, dbResolved int64
		require.NoError(t, env.admin.QueryRow(context.Background(),
			`select coalesce(sum(opened), 0), coalesce(sum(resolved), 0)
			 from agg_nc_daily where tenant_id = $1`, tenantID).Scan(&aggOpened, &aggResolved))
		require.NoError(t, env.admin.QueryRow(context.Background(),
			`select count(*), count(*) filter (where status in ('resolved', 'dismissed'))
			 from nonconformities where tenant_id = $1`, tenantID).Scan(&dbOpened, &dbResolved))
		require.Equal(t, dbOpened, aggOpened, "%s: agg_nc_daily.opened", slug)
		require.Equal(t, dbResolved, aggResolved, "%s: agg_nc_daily.resolved", slug)
	}
	require.Equal(t, int64(3), env.count(t,
		`select count(*) from vehicle_state where tenant_id = $1 and blocked`, tid))
	require.Equal(t, int64(1), env.count(t,
		`select count(*) from vehicle_state where vehicle_id = 'b9d42870-86c9-588d-8733-9b72102801a8' and not blocked`))

	cookie, _ := env.login(t, demo.TransnorteAdminEmail, demo.TransnortePassword)
	response := env.doReq(t, http.MethodGet, "/v1/today", nil, webHdrs(cookie, ""))
	require.Equal(t, http.StatusOK, response.status, string(response.body))
	var today todayResponse
	require.NoError(t, json.Unmarshal(response.body, &today))
	require.Equal(t, 3, today.Summary.VehiclesBlocked)
	t.Logf("full-scale: checklists=%d critical_checklists=%d blocked=%d elapsed=%s",
		stats.Checklists[demo.TenantTransnorte], criticalChecklists, today.Summary.VehiclesBlocked, stats.Elapsed)
}

func waitFullScaleRunnerDrained(t *testing.T, env *testEnv) {
	t.Helper()
	require.Eventually(t, func() bool {
		var drained bool
		err := env.admin.QueryRow(context.Background(), `
			with safe as (
			  select coalesce(max(seq), 0)::bigint as max_seq from events
			  where xmin::text::bigint < pg_snapshot_xmin(pg_current_snapshot())::text::bigint
			)
			select (select coalesce(max(last_seq), 0) from event_cursors where consumer = 'metrics') >= safe.max_seq
			from safe`).Scan(&drained)
		return err == nil && drained
	}, 20*time.Minute, time.Second, "runner deve drenar o outbox full-scale")
}
