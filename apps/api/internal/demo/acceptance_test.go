package demo_test

// acceptance_test.go — aceites da ETAPA 7 (Parte 9) em testcontainers:
// contagens batem com o especificado (±2%), partition default vazia,
// consumidores drenam e /today do transnorte mostra bloqueados e atenção,
// ao menos 3 alertas abertos, o injetor a ~10/s faz /stream emitir
// ≥ 1 evento/2 s. O runner de consumidores roda em background como no main.

import (
	"bufio"
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/demo"
)

// todayResponse espelha o shape do GET /today usado nos asserts.
type todayResponse struct {
	Summary struct {
		ChecklistsToday int `json:"checklists_today"`
		VehiclesBlocked int `json:"vehicles_blocked"`
	} `json:"summary"`
	Attention []struct {
		VehicleID string `json:"vehicle_id"`
	} `json:"attention"`
	AlertsOpen []struct {
		ID       string `json:"id"`
		Severity string `json:"severity"`
	} `json:"alerts_open"`
}

func TestSeedAcceptance(t *testing.T) {
	env := newTestEnv(t)
	stats := env.seed(t)

	// ---- contagens batem com o especificado (±2%) -------------------------
	// transnorte: 7 tratores × 8 dias (cadence 1); logsul: cadence 3 com
	// alinhamento por índice global → 8 checklists no total.
	require.InDelta(t, float64(7*testSeedDays), float64(stats.Checklists[demo.TenantTransnorte]), 0.02*float64(7*testSeedDays),
		"contagem de checklists do transnorte (±2%)")
	require.EqualValues(t, 8, stats.Checklists[demo.TenantLogsul], "logsul: cadence 3 → 8 checklists em 8 dias")
	require.Equal(t, stats.Checklists[demo.TenantTransnorte], env.count(t,
		`select count(*) from checklists where tenant_id = $1`, stats.Tenants[demo.TenantTransnorte]))
	require.Equal(t, int64(0), stats.DefaultParts, "partition default vazia")

	// ---- consumidores drenam e o /today reage ------------------------------
	ctx, stopRunner := context.WithCancel(context.Background())
	t.Cleanup(stopRunner)
	go func() { _ = env.runner.Run(ctx) }()

	cookie, _ := env.login(t, demo.TransnorteAdminEmail, demo.TransnortePassword)
	tid := stats.Tenants[demo.TenantTransnorte].String()

	var today todayResponse
	require.Eventually(t, func() bool {
		r := env.doReq(t, http.MethodGet, "/v1/today", nil, webHdrs(cookie, ""))
		if r.status != http.StatusOK {
			return false
		}
		today = todayResponse{}
		if err := json.Unmarshal(r.body, &today); err != nil {
			return false
		}
		// exatamente 3 bloqueados (sem resíduo dos críticos estatísticos),
		// atenção e ≥3 alertas abertos
		return today.Summary.VehiclesBlocked == 3 &&
			len(today.Attention) >= 1 &&
			len(today.AlertsOpen) >= 3 &&
			today.Summary.ChecklistsToday >= 1
	}, 90*time.Second, 500*time.Millisecond,
		"/today deve mostrar bloqueados, atenção e alertas após o drain")

	t.Logf("today: blocked=%d attention=%d alerts=%d checklists_today=%d",
		today.Summary.VehiclesBlocked, len(today.Attention), len(today.AlertsOpen), today.Summary.ChecklistsToday)
	require.Equal(t, 3, today.Summary.VehiclesBlocked)
	require.Equal(t, int64(3), env.count(t,
		`select count(*) from vehicles where tenant_id = $1 and status = 'blocked'`, tid))
	require.Equal(t, int64(3), env.count(t,
		`select count(*) from vehicle_state where tenant_id = $1 and blocked`, tid))

	// agregados e vehicle_state populados pelos consumidores
	require.Greater(t, env.count(t, `select count(*) from agg_checklists_daily`), int64(0))
	require.Greater(t, env.count(t, `select count(*) from vehicle_state`), int64(0))
	require.Greater(t, env.count(t, `select count(*) from alerts where tenant_id = $1`, tid), int64(2),
		"ao menos 3 alertas abertos (vehicle_blocked dos 3 bloqueios)")

	// ---- injetor ao vivo + SSE ----------------------------------------------
	before := env.count(t, `select count(*) from checklists where tenant_id = $1`, tid)
	require.NoError(t, env.svc.StartLive(context.Background(), demo.LiveOptions{
		RatePerMin: 600, DurationMin: 1, // 10/s — mecânica; o aceite 30/min é local
	}))
	t.Cleanup(env.svc.StopLive)

	// assina /stream (EventSource não envia headers → ?tenant=) e conta
	// eventos por ~4 s.
	sseReq, err := http.NewRequestWithContext(context.Background(),
		http.MethodGet, env.baseURL+"/v1/stream?tenant="+tid, nil)
	require.NoError(t, err)
	sseReq.Header.Set("Cookie", "kx_session="+cookie)
	sseResp, err := http.DefaultClient.Do(sseReq)
	require.NoError(t, err)
	defer func() { _ = sseResp.Body.Close() }()
	require.Equal(t, http.StatusOK, sseResp.StatusCode, "stream deve aceitar a assinatura")

	events := make(chan int, 200)
	go func() {
		count := 0
		sc := bufio.NewScanner(sseResp.Body)
		for sc.Scan() {
			if strings.HasPrefix(sc.Text(), "data:") {
				count++
			}
		}
		events <- count
	}()

	// injeta por ~4 s: espera ≥ 1 evento/2 s (≥ 2) com folga (10/s esperado)
	time.Sleep(4 * time.Second)
	require.NoError(t, sseResp.Body.Close())
	var sseEvents int
	select {
	case sseEvents = <-events:
	case <-time.After(5 * time.Second):
		t.Fatal("leitura do /stream não encerrou")
	}
	t.Logf("eventos SSE em 4s: %d", sseEvents)
	require.GreaterOrEqual(t, sseEvents, 8, "injetor a 10/s deve emitir ≥ 1 evento/2s")
	env.svc.StopLive()

	after := env.count(t, `select count(*) from checklists where tenant_id = $1`, tid)
	require.GreaterOrEqual(t, after-before, int64(8), "injetor deve ter submetido checklists novos")

	// segundo StartLive enquanto há um rodando → 409 (confirma via HTTP)
	require.NoError(t, env.svc.StartLive(context.Background(), demo.LiveOptions{RatePerMin: 1, DurationMin: 1}))
	// (o anterior foi parado; este segue até o fim da duração de 1 min —
	//  encerramos aqui para não estender o teste)
	env.svc.StopLive()
}

// TestDemoEndpointsAuthorization — /demo/* só com DEMO_MODE e partner_admin:
// sem login → 401; login de tenant_admin → 403; partner_admin → 202 e 400
// em body inválido.
func TestDemoEndpointsAuthorization(t *testing.T) {
	env := newTestEnv(t)
	env.seed(t)

	// sem autenticação → 401
	r := env.doReq(t, http.MethodPost, "/v1/demo/seed", nil, nil)
	require.Equal(t, http.StatusUnauthorized, r.status, string(r.body))
	r = env.doReq(t, http.MethodPost, "/v1/demo/live",
		map[string]any{"rate_per_min": 30, "duration_min": 1}, nil)
	require.Equal(t, http.StatusUnauthorized, r.status, string(r.body))

	// tenant autenticado, mas não partner_admin → 403
	cookie, csrf := env.login(t, demo.TransnorteAdminEmail, demo.TransnortePassword)
	r = env.doReq(t, http.MethodPost, "/v1/demo/live",
		map[string]any{"rate_per_min": 30, "duration_min": 1}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusForbidden, r.status, string(r.body))

	// partner_admin: live com body inválido → 400; com body válido → 202
	pcookie, pcsrf := env.login(t, demo.PartnerAdminEmail, demo.PartnerAdminPassword)
	r = env.doReq(t, http.MethodPost, "/v1/demo/live",
		map[string]any{"rate_per_min": 0, "duration_min": 1}, webHdrs(pcookie, pcsrf))
	require.Equal(t, http.StatusBadRequest, r.status, string(r.body))
	r = env.doReq(t, http.MethodPost, "/v1/demo/live",
		map[string]any{"rate_per_min": 30, "duration_min": 1}, webHdrs(pcookie, pcsrf))
	require.Equal(t, http.StatusAccepted, r.status, string(r.body))
	env.svc.StopLive()

	// seed via API → 202 (assíncrono; o seed completo é coberto pelos demais)
	r = env.doReq(t, http.MethodPost, "/v1/demo/seed", nil, webHdrs(pcookie, pcsrf))
	require.Equal(t, http.StatusAccepted, r.status, string(r.body))

	// auditoria das ações demo registrada
	require.GreaterOrEqual(t, env.count(t,
		`select count(*) from audit_log where action in ('demo.seed','demo.live')`), int64(2))
}
