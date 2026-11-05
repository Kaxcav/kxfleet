package metrics_test

// Fluxos ponta a ponta: ingest → consumidor → /today, health score com
// componentes, regras de alerta com dedupe diário e ack/resolve.

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// TestIngestToToday — aceite: checklist ingerido aparece no /today em
// segundos (aqui, via drain síncrono do consumidor metrics).
func TestIngestToToday(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	drain(t, env) // vehicle.created → state inicial

	start := time.Now()
	postChecklist(t, env, fx, okItems())
	drain(t, env)

	cookie, _ := loginWeb(t, env, fx.viewer.email)
	r := doReq(t, env, http.MethodGet, "/v1/today", nil, webHdrs(cookie, ""))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var today struct {
		Summary struct {
			ChecklistsToday int `json:"checklists_today"`
		} `json:"summary"`
		RecentChecklists []struct {
			VehiclePlate string `json:"vehicle_plate"`
		} `json:"recent_checklists"`
		DataVersion int64 `json:"data_version"`
	}
	require.NoError(t, json.Unmarshal(r.body, &today))
	require.Equal(t, 1, today.Summary.ChecklistsToday)
	require.NotEmpty(t, today.RecentChecklists)
	require.Equal(t, fx.vehicleA, today.RecentChecklists[0].VehiclePlate)
	require.Positive(t, today.DataVersion)

	elapsed := time.Since(start)
	t.Logf("ingest → /today: %s", elapsed)
	require.Less(t, elapsed, 10*time.Second, "ingest→today deve ser questão de segundos")
}

// TestVehicleHealthScore — aceite: 1 NC crítica + 1 NC alta abertas = 65,
// com os componentes da explicação. O checklist que abriu as NCs é rejeitado
// (−15 enquanto ele for o último); um checklist OK posterior mantém as NCs
// abertas e tira o fator rejeição: 100 − 25 − 10 = 65.
func TestVehicleHealthScore(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	drain(t, env)

	postChecklist(t, env, fx, nokItems("freio_servico", "pneus"))
	drain(t, env)

	cookie, _ := loginWeb(t, env, fx.viewer.email)
	getHealth := func() (int, map[string]int, struct {
		OpenNC         *int `json:"open_nc"`
		OpenNCCritical *int `json:"open_nc_critical"`
	},
	) {
		r := doReq(t, env, http.MethodGet, "/v1/vehicles/"+fx.vehicleAID.String()+"/health", nil, webHdrs(cookie, ""))
		require.Equal(t, http.StatusOK, r.status, string(r.body))
		var health struct {
			HealthScore int `json:"health_score"`
			Components  []struct {
				Kind  string `json:"kind"`
				Delta int    `json:"delta"`
			} `json:"components"`
			OpenNC         *int `json:"open_nc"`
			OpenNCCritical *int `json:"open_nc_critical"`
		}
		require.NoError(t, json.Unmarshal(r.body, &health))
		deltas := map[string]int{}
		for _, c := range health.Components {
			deltas[c.Kind] = c.Delta
		}
		return health.HealthScore, deltas, struct {
			OpenNC         *int `json:"open_nc"`
			OpenNCCritical *int `json:"open_nc_critical"`
		}{health.OpenNC, health.OpenNCCritical}
	}

	// logo após o NOK: último checklist rejeitado também pesa (−15)
	score, deltas, counts := getHealth()
	require.Equal(t, 50, score)
	require.Equal(t, -25, deltas["nc_open_critical"])
	require.Equal(t, -10, deltas["nc_open_high"])
	require.Equal(t, -15, deltas["last_result_rejected"])
	require.NotNil(t, counts.OpenNC)
	require.Equal(t, 2, *counts.OpenNC)
	require.NotNil(t, counts.OpenNCCritical)
	require.Equal(t, 1, *counts.OpenNCCritical)

	// checklist OK posterior: NCs seguem abertas, rejeição sai → aceite 65
	postChecklist(t, env, fx, okItems())
	drain(t, env)

	score, deltas, counts = getHealth()
	require.Equal(t, 65, score)
	require.Equal(t, -25, deltas["nc_open_critical"])
	require.Equal(t, -10, deltas["nc_open_high"])
	_, rejected := deltas["last_result_rejected"]
	require.False(t, rejected, "último checklist aprovado não pode pesar rejeição")
	require.Equal(t, 2, *counts.OpenNC)
	require.Equal(t, 1, *counts.OpenNCCritical)
}

// TestAlertRulesDedupe — regra critical_nc: duas NCs críticas no mesmo
// veículo no mesmo dia geram UM alerta (dedupe rule:subject:day), com
// explanation preenchida.
func TestAlertRulesDedupe(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	drain(t, env)

	cookie, csrf := loginWeb(t, env, fx.admin.email)
	r := doReq(t, env, http.MethodPost, "/v1/alert-rules",
		map[string]any{"name": "NC crítica", "type": "critical_nc", "channels": []string{"inapp"}},
		webHdrs(cookie, csrf))
	require.Equal(t, http.StatusCreated, r.status, string(r.body))

	postChecklist(t, env, fx, nokItems("freio_servico"))
	postChecklist(t, env, fx, nokItems("freio_servico"))
	drain(t, env)

	r = doReq(t, env, http.MethodGet, "/v1/alerts?status=triggered", nil, webHdrs(cookie, ""))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var page struct {
		Items []struct {
			ID          string `json:"id"`
			Severity    string `json:"severity"`
			SubjectType string `json:"subject_type"`
			Explanation *struct {
				Observed  *float32 `json:"observed"`
				Threshold *float32 `json:"threshold"`
				Window    *string  `json:"window"`
			} `json:"explanation"`
		} `json:"items"`
	}
	require.NoError(t, json.Unmarshal(r.body, &page))
	require.Len(t, page.Items, 1, "dedupe diário: 2 NCs críticas no mesmo veículo = 1 alerta")
	alert := page.Items[0]
	require.Equal(t, "critical", alert.Severity)
	require.Equal(t, "vehicle", alert.SubjectType)
	require.NotNil(t, alert.Explanation)
	require.NotNil(t, alert.Explanation.Window)
	require.Equal(t, "event", *alert.Explanation.Window)
}

// TestAlertAckResolve — triggered → acknowledged → resolved; transição
// repetida devolve 409; eventos alert.acknowledged/alert.resolved são
// emitidos na mesma tx.
func TestAlertAckResolve(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	drain(t, env)

	cookie, csrf := loginWeb(t, env, fx.admin.email)
	r := doReq(t, env, http.MethodPost, "/v1/alert-rules",
		map[string]any{"name": "NC crítica", "type": "critical_nc", "channels": []string{"inapp"}},
		webHdrs(cookie, csrf))
	require.Equal(t, http.StatusCreated, r.status, string(r.body))

	postChecklist(t, env, fx, nokItems("freio_servico"))
	drain(t, env)

	r = doReq(t, env, http.MethodGet, "/v1/alerts", nil, webHdrs(cookie, ""))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var page struct {
		Items []struct {
			ID     string `json:"id"`
			Status string `json:"status"`
		} `json:"items"`
	}
	require.NoError(t, json.Unmarshal(r.body, &page))
	require.Len(t, page.Items, 1)
	alertID := page.Items[0].ID
	require.Equal(t, "triggered", page.Items[0].Status)

	mcookie, mcsrf := loginWeb(t, env, fx.manager.email)

	r = doReq(t, env, http.MethodPost, "/v1/alerts/"+alertID+"/ack", nil, webHdrs(mcookie, mcsrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var acked struct {
		Status string `json:"status"`
	}
	require.NoError(t, json.Unmarshal(r.body, &acked))
	require.Equal(t, "acknowledged", acked.Status)

	// ack repetido → 409 (status incompatível)
	r = doReq(t, env, http.MethodPost, "/v1/alerts/"+alertID+"/ack", nil, webHdrs(mcookie, mcsrf))
	require.Equal(t, http.StatusConflict, r.status, string(r.body))

	r = doReq(t, env, http.MethodPost, "/v1/alerts/"+alertID+"/resolve", nil, webHdrs(mcookie, mcsrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))

	// resolve repetido → 409
	r = doReq(t, env, http.MethodPost, "/v1/alerts/"+alertID+"/resolve", nil, webHdrs(mcookie, mcsrf))
	require.Equal(t, http.StatusConflict, r.status, string(r.body))

	// viewer não gerencia alertas → 403
	vcookie, vcsrf := loginWeb(t, env, fx.viewer.email)
	r = doReq(t, env, http.MethodPost, "/v1/alerts/"+alertID+"/ack", nil, webHdrs(vcookie, vcsrf))
	require.Equal(t, http.StatusForbidden, r.status, string(r.body))

	// eventos na mesma tx (outbox): alert.acknowledged + alert.resolved
	var count int
	require.NoError(t, env.admin.QueryRow(context.Background(),
		`select count(*) from events where tenant_id = $1 and type in ('alert.acknowledged','alert.resolved')`,
		fx.tenantA).Scan(&count))
	require.Equal(t, 2, count)
}

// TestVehicleTimeline — a linha do tempo do veículo inclui o checklist e a NC.
func TestVehicleTimeline(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	drain(t, env)

	postChecklist(t, env, fx, nokItems("luzes"))
	drain(t, env)

	cookie, _ := loginWeb(t, env, fx.viewer.email)
	r := doReq(t, env, http.MethodGet, "/v1/vehicles/"+fx.vehicleAID.String()+"/timeline", nil, webHdrs(cookie, ""))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var page struct {
		Items []struct {
			Type        string `json:"type"`
			Description string `json:"description"`
		} `json:"items"`
	}
	require.NoError(t, json.Unmarshal(r.body, &page))
	types := map[string]bool{}
	for _, it := range page.Items {
		types[it.Type] = true
		require.NotEmpty(t, it.Description)
	}
	require.True(t, types["checklist.submitted"], "timeline sem o checklist: %v", types)
	require.True(t, types["nonconformity.opened"], "timeline sem a NC: %v", types)
}

// TestDashboardsQuery — widgets leem agg_*; kpi_total, kpi_nc_month e a
// série nc_by_period batem com o que foi ingerido.
func TestDashboardsQuery(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	drain(t, env)

	postChecklist(t, env, fx, okItems())
	postChecklist(t, env, fx, nokItems("luzes"))
	drain(t, env)

	cookie, csrf := loginWeb(t, env, fx.admin.email)
	from := time.Now().Add(-24 * time.Hour).UTC().Format("2006-01-02")
	to := time.Now().Add(24 * time.Hour).UTC().Format("2006-01-02")
	// o id do dashboard é opaco para a API (entra só na chave de cache) —
	// os dashboards conhecidos são montados no cliente
	dashID := "018c2f3a-0000-7000-8000-0000000000aa"
	r := doReq(t, env, http.MethodPost, "/v1/dashboards/"+dashID+"/query",
		map[string]any{
			"from":    from,
			"to":      to,
			"widgets": []string{"kpi_total", "kpi_nc_month", "nc_by_period"},
		},
		webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var dash struct {
		Results map[string]struct {
			Data  *map[string]any `json:"data"`
			Error *struct {
				Title string `json:"title"`
			} `json:"error"`
		} `json:"results"`
		GeneratedAt time.Time `json:"generated_at"`
	}
	require.NoError(t, json.Unmarshal(r.body, &dash))
	for id, w := range dash.Results {
		require.Nil(t, w.Error, "widget %s com erro", id)
		require.NotNil(t, w.Data, "widget %s sem data", id)
	}
	require.Equal(t, 2.0, (*dash.Results["kpi_total"].Data)["value"])
	require.Equal(t, 1.0, (*dash.Results["kpi_nc_month"].Data)["value"])
	require.NotEmpty(t, (*dash.Results["nc_by_period"].Data)["rows"])
}

// TestAggregatesMatchRecompute — aceite central: os agregados construídos
// pelos eventos batem com o recompute brute-force a partir das tabelas-base.
func TestAggregatesMatchRecompute(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	drain(t, env)

	ctx := context.Background()
	// 20 checklists em dias distintos + NCs abertas/resolvidas
	for i := range 20 {
		completedAt := time.Now().Add(-time.Duration(i%5) * 24 * time.Hour)
		items := okItems()
		if i%3 == 0 {
			items = nokItems("luzes")
		}
		if i%7 == 0 {
			items = nokItems("freio_servico")
		}
		var devID uuid.UUID
		require.NoError(t, env.admin.QueryRow(ctx,
			`select id from devices where user_id = $1 order by created_at desc limit 1`, fx.inspector.id).Scan(&devID))
		cl := mkChecklist(t, fx, fx.vehicleAID, completedAt, items)
		body, err := json.Marshal(map[string]any{
			"client_batch_id": uuid.Must(uuid.NewV7()).String(),
			"device_id":       devID.String(),
			"checklists":      []any{cl},
		})
		require.NoError(t, err)
		r := doReq(t, env, http.MethodPost, "/v1/sync/batches", body, bearerHdrs(fx.inspToken))
		require.Equal(t, http.StatusOK, r.status, string(r.body))
	}
	drain(t, env)

	// Recompute brute-force de agg_checklists_daily (dia no fuso da unidade).
	type aggKey struct {
		Day string
	}
	fromDB := map[aggKey]int{}
	rows, err := env.admin.Query(ctx,
		`select day::text, sum(total)::int from agg_checklists_daily where tenant_id = $1 group by day`, fx.tenantA)
	require.NoError(t, err)
	defer rows.Close()
	for rows.Next() {
		var d string
		var total int
		require.NoError(t, rows.Scan(&d, &total))
		fromDB[aggKey{Day: d}] = total
	}
	require.NoError(t, rows.Err())

	recomputed := map[aggKey]int{}
	rows2, err := env.admin.Query(ctx,
		`select (completed_at at time zone coalesce(
		   (select timezone from units where id = c.unit_id), 'America/Sao_Paulo'))::date::text
		 from checklists c where c.tenant_id = $1`, fx.tenantA)
	require.NoError(t, err)
	defer rows2.Close()
	for rows2.Next() {
		var d string
		require.NoError(t, rows2.Scan(&d))
		recomputed[aggKey{Day: d}]++
	}
	require.NoError(t, rows2.Err())
	require.Equal(t, recomputed, fromDB, "agg_checklists_daily diverge do recompute")

	// agg_nc_daily.opened bate com nonconformities por dia (completed_at da NC
	// no fuso da unidade).
	ncDB := 0
	require.NoError(t, env.admin.QueryRow(ctx,
		`select coalesce(sum(opened),0)::int from agg_nc_daily where tenant_id = $1`, fx.tenantA).Scan(&ncDB))
	ncBase := 0
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*)::int from nonconformities where tenant_id = $1`, fx.tenantA).Scan(&ncBase))
	require.Equal(t, ncBase, ncDB, "agg_nc_daily.opened diverge do recompute")

	// vehicle_state.open_nc bate com as NCs abertas do veículo.
	var openNC int
	require.NoError(t, env.admin.QueryRow(ctx,
		`select open_nc from vehicle_state where vehicle_id = $1`, fx.vehicleAID).Scan(&openNC))
	var openBase int
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*)::int from nonconformities where vehicle_id = $1 and status in ('open','in_progress')`,
		fx.vehicleAID).Scan(&openBase))
	require.Equal(t, openBase, openNC, "vehicle_state.open_nc diverge do recompute")
}

// TestGetTodayPerformance — /today com 10k checklists no mês corrente:
// p95 < 50 ms (aceite da Parte 9).
func TestGetTodayPerformance(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	drain(t, env)

	ctx := context.Background()
	// 10k checklists aceitos hoje (fixture de volume; particionamento cai no
	// mês corrente). payload_hash único por linha (unique tenant+client_id).
	_, err := env.admin.Exec(ctx, `
		insert into checklists (tenant_id, unit_id, template_version_id, inspector_user_id,
			client_id, result, started_at, completed_at, payload_hash)
		select $1, $2, $3, $4, gen_random_uuid(), 'approved',
		       now() - interval '10 minutes', now(), decode(md5(g::text), 'hex')
		from generate_series(1, 10000) g`,
		fx.tenantA, fx.unitA, fx.versionID, fx.inspector.id)
	require.NoError(t, err)

	cookie, _ := loginWeb(t, env, fx.viewer.email)

	// warmup
	for range 3 {
		r := doReq(t, env, http.MethodGet, "/v1/today", nil, webHdrs(cookie, ""))
		require.Equal(t, http.StatusOK, r.status, string(r.body))
	}
	const n = 20
	lat := make([]time.Duration, 0, n)
	for range n {
		start := time.Now()
		r := doReq(t, env, http.MethodGet, "/v1/today", nil, webHdrs(cookie, ""))
		lat = append(lat, time.Since(start))
		require.Equal(t, http.StatusOK, r.status, string(r.body))
	}
	// p95 sobre as 20 amostras
	max := time.Duration(0)
	for _, d := range lat {
		if d > max {
			max = d
		}
	}
	t.Logf("/today p95(max)=%s com 10k checklists", max)
	require.Less(t, max, 50*time.Millisecond, "/today p95 deve ser < 50ms")
}
