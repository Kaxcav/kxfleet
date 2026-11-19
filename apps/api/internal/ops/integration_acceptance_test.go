package ops_test

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/metrics"
	"kxfleet/api/internal/ops"
	"kxfleet/api/internal/platform/events"
)

// destino de teste -----------------------------------------------------------------

type hit struct {
	header http.Header
	body   []byte
}

type destino struct {
	srv   *httptest.Server
	mu    sync.Mutex
	hits  []hit
	reply func(n int, w http.ResponseWriter, r *http.Request) // n = número do pedido (1, 2, ...)
}

func newDestino(t *testing.T, reply func(n int, w http.ResponseWriter, r *http.Request)) *destino {
	t.Helper()
	d := &destino{reply: reply}
	d.srv = httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		d.mu.Lock()
		d.hits = append(d.hits, hit{header: r.Header.Clone(), body: b})
		n := len(d.hits)
		d.mu.Unlock()
		if d.reply == nil {
			w.WriteHeader(http.StatusOK)
			return
		}
		d.reply(n, w, r)
	}))
	t.Cleanup(d.srv.Close)
	return d
}

func (d *destino) count() int {
	d.mu.Lock()
	defer d.mu.Unlock()
	return len(d.hits)
}

func (d *destino) last() hit {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.hits[len(d.hits)-1]
}

// ambiente -------------------------------------------------------------------------

type intFixture struct {
	*osFixture
	runner *metrics.Runner
	disp   *ops.IntegrationDispatcher
}

func newIntFixture(t *testing.T) *intFixture {
	t.Helper()
	f := &intFixture{osFixture: newOSFixture(t)}
	f.runner = metrics.NewRunner(f.env.pools, f.env.svc.IntegrationConsumer())
	f.disp = f.env.svc.NewIntegrationDispatcher()
	f.disp.InjectTune([]time.Duration{time.Millisecond}, 0)
	// inicia o cursor (o consumidor começa do último evento, nunca do histórico)
	_, err := f.runner.ProcessOnce(context.Background(), "webhooks")
	require.NoError(t, err)
	return f
}

func (f *intFixture) emit(t *testing.T, tenant uuid.UUID, typ, aggType string, aggID uuid.UUID, payload map[string]any) uuid.UUID {
	t.Helper()
	ctx := context.Background()
	require.NoError(t, f.env.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		return events.Emit(ctx, tx, events.Event{TenantID: tenant, Type: typ, AggregateType: aggType, AggregateID: aggID, Payload: payload})
	}))
	var id uuid.UUID
	require.NoError(t, f.env.pools.Worker.QueryRow(ctx, `select id from events where tenant_id = $1 and type = $2 order by seq desc limit 1`, tenant, typ).Scan(&id))
	_, err := f.runner.ProcessOnce(ctx, "webhooks")
	require.NoError(t, err)
	return id
}

func (f *intFixture) newOS(t *testing.T) ops.ServiceOrderItem {
	t.Helper()
	return f.orderIn(t, "Freios")
}

func (f *intFixture) create(t *testing.T, d *destino, events ...string) (ops.IntegrationView, string) {
	t.Helper()
	enabled := true
	v, secret, err := f.env.svc.CreateIntegration(context.Background(), f.scopeA, ops.IntegrationInput{
		Name: "ERP " + uuid.NewString()[:6], URL: d.srv.URL + "/hook", Events: events, Enabled: &enabled,
	})
	require.NoError(t, err)
	return v, secret
}

func (f *intFixture) deliveries(t *testing.T, id string) []ops.DeliveryView {
	t.Helper()
	page, err := f.env.svc.ListDeliveries(context.Background(), f.scopeA, id, "", 0)
	require.NoError(t, err)
	return page.Items
}

func (f *intFixture) dispatchAll(t *testing.T) {
	t.Helper()
	for i := 0; i < 20; i++ {
		n, err := f.disp.DispatchOnce(context.Background())
		require.NoError(t, err)
		if n == 0 {
			var due int
			require.NoError(t, f.env.pools.Worker.QueryRow(context.Background(),
				`select count(*) from webhook_deliveries where status = 'pending' and next_attempt_at <= now() + interval '1 second'`).Scan(&due))
			if due == 0 {
				return
			}
		}
		time.Sleep(5 * time.Millisecond)
	}
}

// testes ---------------------------------------------------------------------------

func TestIntegrationAddressRules(t *testing.T) {
	for ip, public := range map[string]bool{
		"127.0.0.1": false, "10.1.2.3": false, "172.16.0.1": false, "172.31.255.255": false, "192.168.1.1": false,
		"169.254.169.254": false, "100.100.100.200": false, "0.0.0.0": false, "224.0.0.1": false, "255.255.255.255": false,
		"::1": false, "fe80::1": false, "fc00::1": false, "fd00:ec2::254": false, "::ffff:127.0.0.1": false,
		"::ffff:10.0.0.1": false, "64:ff9b::7f00:1": false, "2002:7f00:1::1": false,
		"8.8.8.8": true, "172.32.0.1": true, "1.1.1.1": true, "2606:4700:4700::1111": true,
	} {
		require.Equal(t, public, ops.InjectIsPublicAddr(ip), ip)
	}
}

func TestIntegrationSaveRefusesInternalAddresses(t *testing.T) {
	ctx := context.Background()
	f := newIntFixture(t)
	restore := ops.InjectResolveAs(map[string][]netip.Addr{
		"erp.exemplo.com.br": {netip.MustParseAddr("93.184.216.34")},
		"rebind.exemplo.com": {netip.MustParseAddr("93.184.216.34"), netip.MustParseAddr("10.0.0.5")},
		"local.exemplo.com":  {netip.MustParseAddr("127.0.0.1")},
	})
	defer restore()
	in := func(url string) ops.IntegrationInput {
		return ops.IntegrationInput{Name: "x " + uuid.NewString()[:5], URL: url, Events: []string{"work_order.created"}}
	}
	for _, bad := range []string{
		"http://erp.exemplo.com.br/hook", "ftp://erp.exemplo.com.br/", "https://127.0.0.1/hook", "https://localhost/hook",
		"https://[::1]/hook", "https://10.0.0.1/", "https://172.16.5.5/", "https://192.168.0.10/", "https://169.254.169.254/latest/meta-data",
		"https://[fe80::1]/", "https://0.0.0.0/", "https://local.exemplo.com/x", "https://rebind.exemplo.com/x",
		"https://usuario:senha@erp.exemplo.com.br/", "https://erp.exemplo.com.br:22/x", "https://naoexiste.exemplo.com/x", "", "erp.exemplo.com.br",
	} {
		_, _, err := f.env.svc.CreateIntegration(ctx, f.scopeA, in(bad))
		require.ErrorIs(t, err, ops.ErrValidation, bad)
	}
	v, _, err := f.env.svc.CreateIntegration(ctx, f.scopeA, in("https://erp.exemplo.com.br/hook"))
	require.NoError(t, err)
	require.Equal(t, "https://erp.exemplo.com.br/hook", v.URL)
	// editar para um endereço interno também é recusado
	bad := in("https://10.0.0.1/hook")
	bad.Name = v.Name
	_, err = f.env.svc.UpdateIntegration(ctx, f.scopeA, v.ID, bad)
	require.ErrorIs(t, err, ops.ErrValidation)
}

func TestIntegrationHeaderRules(t *testing.T) {
	ctx := context.Background()
	f := newIntFixture(t)
	restore := ops.InjectResolveAs(map[string][]netip.Addr{"erp.exemplo.com.br": {netip.MustParseAddr("93.184.216.34")}})
	defer restore()
	try := func(h ...ops.IntegrationHeader) error {
		_, _, err := f.env.svc.CreateIntegration(ctx, f.scopeA, ops.IntegrationInput{
			Name: "h " + uuid.NewString()[:5], URL: "https://erp.exemplo.com.br/h", Events: []string{"work_order.created"}, Headers: &h})
		return err
	}
	for _, bad := range []ops.IntegrationHeader{
		{Name: "Host", Value: "interno"}, {Name: "content-length", Value: "1"}, {Name: "X-Hyperfleet-Signature", Value: "sha256=x"},
		{Name: "X-Hyperfleet-Timestamp", Value: "1"}, {Name: "Cookie", Value: "a=b"}, {Name: "Proxy-Authorization", Value: "x"},
		{Name: "Transfer-Encoding", Value: "chunked"}, {Name: "X-A", Value: "linha1\r\nX-B: 2"}, {Name: "X-A", Value: "a\nb"},
		{Name: "Nome Inválido", Value: "x"}, {Name: "X-Vazio", Value: ""},
	} {
		require.ErrorIs(t, try(bad), ops.ErrValidation, bad.Name)
	}
	require.NoError(t, try(ops.IntegrationHeader{Name: "Authorization", Value: "Bearer abc"}, ops.IntegrationHeader{Name: "X-Cliente", Value: "42"}))
}

func TestIntegrationDeliveryEndToEnd(t *testing.T) {
	ctx := context.Background()
	f := newIntFixture(t)
	defer ops.InjectAllowLoopback()()
	dest := newDestino(t, nil)

	headers := []ops.IntegrationHeader{{Name: "Authorization", Value: "Bearer segredo-do-destino"}}
	enabled := true
	view, secret, err := f.env.svc.CreateIntegration(ctx, f.scopeA, ops.IntegrationInput{
		Name: "ERP", URL: dest.srv.URL + "/hook", Events: []string{"work_order.created"}, Headers: &headers, Enabled: &enabled})
	require.NoError(t, err)
	require.True(t, strings.HasPrefix(secret, "whsec_"))
	// o segredo e o valor do cabeçalho nunca saem pela tela: nem na resposta, nem em claro no banco
	raw, _ := json.Marshal(view)
	require.NotContains(t, string(raw), secret)
	require.NotContains(t, string(raw), "segredo-do-destino")
	require.Equal(t, []string{"Authorization"}, view.HeaderNames)
	var enc, henc []byte
	require.NoError(t, f.env.pools.Worker.QueryRow(ctx, `select secret_enc, headers_enc from webhook_integrations where id = $1`, view.ID).Scan(&enc, &henc))
	require.False(t, bytes.Contains(enc, []byte(secret)))
	require.False(t, bytes.Contains(henc, []byte("segredo-do-destino")))

	// evento de outro tipo e de outra empresa não geram entrega
	f.emit(t, f.tenantA, "vehicle.blocked", "vehicle", f.vehicle1, map[string]any{"vehicle_id": f.vehicle1.String(), "reason": "x", "by": f.userA.String()})
	f.emit(t, f.tenantB, "work_order.created", "work_order", uuid.New(), map[string]any{"work_order_id": uuid.NewString()})
	require.Empty(t, f.deliveries(t, view.ID))

	// o evento da empresa dona gera uma entrega, enviada fora da transação do fato
	os := f.newOS(t) // a própria criação da O.S. emite work_order.created (com "by" no payload interno)
	f.process(t)
	var evID uuid.UUID
	require.NoError(t, f.env.pools.Worker.QueryRow(ctx, `select id from events where aggregate_id = $1 and type = 'work_order.created'`, uuid.MustParse(os.ID)).Scan(&evID))
	list := f.deliveries(t, view.ID)
	require.Len(t, list, 1)
	require.Equal(t, "pending", list[0].Status)
	require.Equal(t, 0, dest.count())
	f.dispatchAll(t)

	require.Equal(t, 1, dest.count())
	h := dest.last()
	require.Equal(t, "Bearer segredo-do-destino", h.header.Get("Authorization"))
	require.Equal(t, "application/json", h.header.Get("Content-Type"))
	require.Equal(t, "work_order.created", h.header.Get("X-Hyperfleet-Event"))
	ts, err := strconv.ParseInt(h.header.Get("X-Hyperfleet-Timestamp"), 10, 64)
	require.NoError(t, err)
	require.WithinDuration(t, time.Now(), time.Unix(ts, 0), time.Minute)
	// a assinatura confere com o segredo mostrado na criação (e só com ele)
	require.Equal(t, ops.SignIntegrationPayload(secret, ts, h.body), h.header.Get("X-Hyperfleet-Signature"))
	require.NotEqual(t, ops.SignIntegrationPayload(secret+"x", ts, h.body), h.header.Get("X-Hyperfleet-Signature"))
	var env struct {
		ID      string `json:"id"`
		EventID string `json:"event_id"`
		Event   string `json:"event"`
		Test                           bool
		Data                           map[string]any
	}
	require.NoError(t, json.Unmarshal(h.body, &env))
	require.Equal(t, h.header.Get("X-Hyperfleet-Delivery"), env.ID)
	require.Equal(t, list[0].ID, env.ID)
	require.Equal(t, evID.String(), env.EventID)
	require.False(t, env.Test)
	require.Equal(t, os.ID, env.Data["work_order_id"])
	require.Equal(t, os.Code, env.Data["code"])
	require.Equal(t, "OSA1B23", env.Data["vehicle_plate"])
	for _, forbidden := range []string{"by", "email", "actor", "inspector_user_id"} {
		require.NotContains(t, env.Data, forbidden)
	}
	require.NotContains(t, string(h.body), f.userA.String())

	got := f.deliveries(t, view.ID)[0]
	require.Equal(t, "sent", got.Status)
	require.Equal(t, 1, got.Attempts)
	require.NotNil(t, got.StatusCode)
	require.Equal(t, 200, *got.StatusCode)
	detail, err := f.env.svc.GetDelivery(ctx, f.scopeA, view.ID, got.ID)
	require.NoError(t, err)
	require.JSONEq(t, string(h.body), detail.Body)
	require.Len(t, detail.AttemptsList, 1)

	// idempotência: reaplicar o MESMO evento não cria outra entrega para a mesma integração
	var evSeq int64
	require.NoError(t, f.env.pools.Worker.QueryRow(ctx, `select seq from events where id = $1`, evID).Scan(&evSeq))
	require.NoError(t, f.env.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `delete from event_cursors where consumer = 'webhooks'`)
		return err
	}))
	// recomeça do início do histórico (StartFromLatest só vale na 1ª vez, então forçamos o cursor)
	require.NoError(t, f.env.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `insert into event_cursors (consumer, last_seq) values ('webhooks', $1)`, evSeq-1)
		return err
	}))
	f.runner = metrics.NewRunner(f.env.pools, f.env.svc.IntegrationConsumer())
	_, err = f.runner.ProcessOnce(ctx, "webhooks")
	require.NoError(t, err)
	require.Len(t, f.deliveries(t, view.ID), 1)
	require.Equal(t, 1, dest.count())

	// trocar o segredo: o novo aparece uma vez e passa a assinar; o antigo deixa de conferir
	_, secret2, err := f.env.svc.RotateIntegrationSecret(ctx, f.scopeA, view.ID)
	require.NoError(t, err)
	require.NotEqual(t, secret, secret2)
	d2, err := f.env.svc.SendIntegrationTest(ctx, f.scopeA, view.ID)
	require.NoError(t, err)
	require.True(t, d2.Test)
	f.dispatchAll(t)
	h2 := dest.last()
	ts2, _ := strconv.ParseInt(h2.header.Get("X-Hyperfleet-Timestamp"), 10, 64)
	require.Equal(t, ops.SignIntegrationPayload(secret2, ts2, h2.body), h2.header.Get("X-Hyperfleet-Signature"))
	require.NotEqual(t, ops.SignIntegrationPayload(secret, ts2, h2.body), h2.header.Get("X-Hyperfleet-Signature"))
	var env2 struct {
		Test  bool
		Event string
		Data  map[string]any
	}
	require.NoError(t, json.Unmarshal(h2.body, &env2))
	require.True(t, env2.Test)
	require.Equal(t, "integration.test", env2.Event)
	require.Contains(t, env2.Data["aviso"], "TESTE")
}

func TestIntegrationDisabledReceivesNothing(t *testing.T) {
	ctx := context.Background()
	f := newIntFixture(t)
	defer ops.InjectAllowLoopback()()
	dest := newDestino(t, nil)
	view, _ := f.create(t, dest, "work_order.created")

	off := false
	_, err := f.env.svc.UpdateIntegration(ctx, f.scopeA, view.ID, ops.IntegrationInput{Name: view.Name, URL: view.URL, Events: view.Events, Enabled: &off})
	require.NoError(t, err)
	_ = f.newOS(t)
	f.process(t)
	f.dispatchAll(t)
	require.Empty(t, f.deliveries(t, view.ID))
	require.Equal(t, 0, dest.count())
	_, err = f.env.svc.SendIntegrationTest(ctx, f.scopeA, view.ID)
	require.ErrorIs(t, err, ops.ErrValidation)

	// desligada DEPOIS de a entrega entrar na fila: não é enviada, fica como falha reenviável
	on := true
	_, err = f.env.svc.UpdateIntegration(ctx, f.scopeA, view.ID, ops.IntegrationInput{Name: view.Name, URL: view.URL, Events: view.Events, Enabled: &on})
	require.NoError(t, err)
	_ = f.newOS(t)
	f.process(t)
	require.Len(t, f.deliveries(t, view.ID), 1)
	_, err = f.env.svc.UpdateIntegration(ctx, f.scopeA, view.ID, ops.IntegrationInput{Name: view.Name, URL: view.URL, Events: view.Events, Enabled: &off})
	require.NoError(t, err)
	f.dispatchAll(t)
	require.Equal(t, 0, dest.count())
	d := f.deliveries(t, view.ID)[0]
	require.Equal(t, "failed", d.Status)
	require.Equal(t, 0, d.Attempts)
	_, err = f.env.svc.ResendDelivery(ctx, f.scopeA, view.ID, d.ID)
	require.ErrorIs(t, err, ops.ErrValidation)
}

func TestIntegrationRetryLimitAndResend(t *testing.T) {
	ctx := context.Background()
	f := newIntFixture(t)
	defer ops.InjectAllowLoopback()()
	fail := true
	var mu sync.Mutex
	dest := newDestino(t, func(_ int, w http.ResponseWriter, _ *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		if fail {
			http.Error(w, "indisponível "+strings.Repeat("x", 5000), http.StatusServiceUnavailable)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	view, _ := f.create(t, dest, "work_order.created")
	_ = f.newOS(t)
	f.process(t)

	f.dispatchAll(t)
	require.Equal(t, ops.TestMaxAttempts, dest.count(), "tenta até o limite e para")
	d := f.deliveries(t, view.ID)[0]
	require.Equal(t, "failed", d.Status)
	require.Equal(t, ops.TestMaxAttempts, d.Attempts)
	require.Equal(t, 503, *d.StatusCode)
	require.LessOrEqual(t, len([]rune(d.Response)), 305, "só um trecho curto da resposta é guardado")
	// o mesmo corpo e o mesmo identificador em todas as tentativas
	for _, h := range dest.hits[1:] {
		require.Equal(t, dest.hits[0].body, h.body)
		require.Equal(t, dest.hits[0].header.Get("X-Hyperfleet-Delivery"), h.header.Get("X-Hyperfleet-Delivery"))
	}
	detail, err := f.env.svc.GetDelivery(ctx, f.scopeA, view.ID, d.ID)
	require.NoError(t, err)
	require.Len(t, detail.AttemptsList, ops.TestMaxAttempts)

	// com a espera real, a 1ª falha agenda a repetição para o futuro (não é imediata)
	real := f.env.svc.NewIntegrationDispatcher()
	_ = f.newOS(t)
	f.process(t)
	before := dest.count()
	n, err := real.DispatchOnce(ctx)
	require.NoError(t, err)
	require.Equal(t, 1, n)
	require.Equal(t, before+1, dest.count())
	n, err = real.DispatchOnce(ctx)
	require.NoError(t, err)
	require.Equal(t, 0, n, "ainda não venceu a espera de 30 s")
	var waitSecs float64
	require.NoError(t, f.env.pools.Worker.QueryRow(ctx, `select extract(epoch from (next_attempt_at - now())) from webhook_deliveries where status = 'pending'`).Scan(&waitSecs))
	require.Greater(t, waitSecs, 20.0)
	require.Less(t, waitSecs, 31.0)

	// reenvio à mão depois de corrigir o destino
	mu.Lock()
	fail = false
	mu.Unlock()
	re, err := f.env.svc.ResendDelivery(ctx, f.scopeA, view.ID, d.ID)
	require.NoError(t, err)
	require.Equal(t, "pending", re.Status)
	require.Equal(t, 1, re.ResendCount)
	f.dispatchAll(t)
	d = func() ops.DeliveryView { x, e := f.env.svc.GetDelivery(ctx, f.scopeA, view.ID, d.ID); require.NoError(t, e); return x }()
	require.Equal(t, "sent", d.Status)
	// a contagem é a real (6 que falharam + a que deu certo) e o teto cresce a cada reenvio
	require.Equal(t, 7, d.Attempts)
	require.Equal(t, 12, d.MaxAttempts)
	require.Equal(t, 204, *d.StatusCode)
}

func TestIntegrationClientErrorDoesNotRetry(t *testing.T) {
	f := newIntFixture(t)
	defer ops.InjectAllowLoopback()()
	dest := newDestino(t, func(_ int, w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusBadRequest) })
	view, _ := f.create(t, dest, "vehicle.blocked")
	f.emit(t, f.tenantA, "vehicle.blocked", "vehicle", f.vehicle1, map[string]any{"vehicle_id": f.vehicle1.String(), "unit_id": f.unitA.String(), "reason": "freio"})
	f.dispatchAll(t)
	require.Equal(t, 1, dest.count())
	d := f.deliveries(t, view.ID)[0]
	require.Equal(t, "failed", d.Status)
	require.Equal(t, 1, d.Attempts)
	var body struct{ Data map[string]any }
	require.NoError(t, json.Unmarshal(dest.last().body, &body))
	require.Equal(t, "freio", body.Data["reason"])
	require.Equal(t, "OSA1B23", body.Data["vehicle_plate"])
}

func TestIntegrationRedirectIsNotFollowed(t *testing.T) {
	f := newIntFixture(t)
	defer ops.InjectAllowLoopback()()
	alvo := newDestino(t, nil)
	dest := newDestino(t, func(_ int, w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, alvo.srv.URL+"/interno", http.StatusTemporaryRedirect)
	})
	view, _ := f.create(t, dest, "work_order.created")
	_ = f.newOS(t)
	f.process(t)
	f.dispatchAll(t)
	require.Equal(t, 1, dest.count())
	require.Equal(t, 0, alvo.count(), "o redirecionamento não é seguido")
	d := f.deliveries(t, view.ID)[0]
	require.Equal(t, "failed", d.Status)
	require.Equal(t, 307, *d.StatusCode)
	require.Equal(t, 1, d.Attempts)
}

func TestIntegrationBlockedAtConnectionTime(t *testing.T) {
	ctx := context.Background()
	f := newIntFixture(t)
	dest := newDestino(t, nil)
	restore := ops.InjectAllowLoopback() // só para conseguir salvar o endereço do destino local
	view, _ := f.create(t, dest, "work_order.created")
	restore() // agora vale a regra de produção: o nome "passou a apontar" para a própria máquina
	_ = f.newOS(t)
	f.process(t)
	f.dispatchAll(t)
	require.Equal(t, 0, dest.count(), "a conexão com endereço interno nem chega ao destino")
	d := f.deliveries(t, view.ID)[0]
	require.Equal(t, "failed", d.Status)
	require.Contains(t, d.Error, "bloqueado")
	require.Equal(t, 1, d.Attempts)
	_ = ctx
}

func TestIntegrationRateLimitPerCompany(t *testing.T) {
	ctx := context.Background()
	f := newIntFixture(t)
	defer ops.InjectAllowLoopback()()
	dest := newDestino(t, nil)
	view, _ := f.create(t, dest, "work_order.created")
	f.disp.InjectTune(nil, 2)
	for i := 0; i < 5; i++ {
		_ = f.newOS(t)
		f.process(t)
	}
	_, err := f.disp.DispatchOnce(ctx)
	require.NoError(t, err)
	require.Equal(t, 2, dest.count(), "só 2 envios por minuto para a empresa")
	n, err := f.disp.DispatchOnce(ctx)
	require.NoError(t, err)
	require.Equal(t, 0, n, "o resto espera na fila")
	var pending int
	require.NoError(t, f.env.pools.Worker.QueryRow(ctx, `select count(*) from webhook_deliveries where integration_id = $1 and status = 'pending'`, view.ID).Scan(&pending))
	require.Equal(t, 3, pending)
}

func TestIntegrationOtherCompanyCannotReadOrChange(t *testing.T) {
	ctx := context.Background()
	f := newIntFixture(t)
	defer ops.InjectAllowLoopback()()
	dest := newDestino(t, nil)
	view, _ := f.create(t, dest, "work_order.created")
	test, err := f.env.svc.SendIntegrationTest(ctx, f.scopeA, view.ID)
	require.NoError(t, err)

	svc := f.env.svc
	list, err := svc.ListIntegrations(ctx, f.scopeB)
	require.NoError(t, err)
	require.Empty(t, list)
	_, err = svc.GetIntegration(ctx, f.scopeB, view.ID)
	require.ErrorIs(t, err, ops.ErrNotFound)
	in := ops.IntegrationInput{Name: "invasor", URL: view.URL, Events: []string{"work_order.created"}}
	_, err = svc.UpdateIntegration(ctx, f.scopeB, view.ID, in)
	require.ErrorIs(t, err, ops.ErrNotFound)
	require.ErrorIs(t, svc.DeleteIntegration(ctx, f.scopeB, view.ID), ops.ErrNotFound)
	_, _, err = svc.RotateIntegrationSecret(ctx, f.scopeB, view.ID)
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.SendIntegrationTest(ctx, f.scopeB, view.ID)
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.ListDeliveries(ctx, f.scopeB, view.ID, "", 0)
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.GetDelivery(ctx, f.scopeB, view.ID, test.ID)
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.ResendDelivery(ctx, f.scopeB, view.ID, test.ID)
	require.ErrorIs(t, err, ops.ErrNotFound)

	// nada mudou para a empresa dona
	still, err := svc.GetIntegration(ctx, f.scopeA, view.ID)
	require.NoError(t, err)
	require.Equal(t, view.Name, still.Name)
	require.Len(t, f.deliveries(t, view.ID), 1)
	// o isolamento também vale no banco (RLS), não só na consulta
	var n int
	require.NoError(t, f.env.pools.WithRequestTx(ctx, f.scopeB, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `select (select count(*) from webhook_integrations) + (select count(*) from webhook_deliveries) + (select count(*) from webhook_delivery_attempts)`).Scan(&n)
	}))
	require.Equal(t, 0, n)
}

func TestIntegrationLimitAndRetention(t *testing.T) {
	ctx := context.Background()
	f := newIntFixture(t)
	defer ops.InjectAllowLoopback()()
	dest := newDestino(t, nil)
	var first ops.IntegrationView
	for i := 0; i < ops.TestMaxIntegrations; i++ {
		v, _ := f.create(t, dest, "work_order.created")
		if i == 0 {
			first = v
		}
	}
	_, _, err := f.env.svc.CreateIntegration(ctx, f.scopeA, ops.IntegrationInput{Name: "a mais", URL: dest.srv.URL + "/x", Events: []string{"work_order.created"}})
	require.ErrorIs(t, err, ops.ErrValidation)
	// a outra empresa tem o próprio limite
	_, _, err = f.env.svc.CreateIntegration(ctx, f.scopeB, ops.IntegrationInput{Name: "b", URL: dest.srv.URL + "/x", Events: []string{"work_order.created"}})
	require.NoError(t, err)
	// nome repetido
	_, _, err = f.env.svc.CreateIntegration(ctx, f.scopeB, ops.IntegrationInput{Name: " B ", URL: dest.srv.URL + "/x", Events: []string{"work_order.created"}})
	require.ErrorIs(t, err, ops.ErrValidation)

	// limpeza do histórico antigo: apaga o encerrado e antigo, mantém o recente e o pendente
	d1, err := f.env.svc.SendIntegrationTest(ctx, f.scopeA, first.ID)
	require.NoError(t, err)
	f.dispatchAll(t)
	d2, err := f.env.svc.SendIntegrationTest(ctx, f.scopeA, first.ID)
	require.NoError(t, err)
	_, err = f.env.pools.Worker.Exec(ctx, `update webhook_deliveries set created_at = now() - interval '40 days' where id = $1`, d1.ID)
	require.NoError(t, err)
	n, err := f.env.svc.CleanupIntegrationHistory(ctx, time.Now().AddDate(0, 0, -30))
	require.NoError(t, err)
	require.EqualValues(t, 1, n)
	_, err = f.env.svc.GetDelivery(ctx, f.scopeA, first.ID, d1.ID)
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = f.env.svc.GetDelivery(ctx, f.scopeA, first.ID, d2.ID)
	require.NoError(t, err)
}

func (f *intFixture) process(t *testing.T) {
	t.Helper()
	_, err := f.runner.ProcessOnce(context.Background(), "webhooks")
	require.NoError(t, err)
}

// Vetor fixo: o mesmo valor é conferido no teste do site (exemplo de verificação mostrado na tela).
func TestIntegrationSignatureVector(t *testing.T) {
	require.Equal(t, "sha256=5323d55c2564daef9e3c0d8275cb5dec83d60d95c95e9aa9742f83ce146c1609",
		ops.SignIntegrationPayload("whsec_exemplo", 1700000000, []byte(`{"a":1}`)))
}
