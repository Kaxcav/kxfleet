package notifications_test

// Acceptance da fila de notificações (Etapa 6, Parte 8.4): consumidor que
// enfileira na tx do evento (outbox), drenador at-least-once com backoff,
// handlers /notifications do próprio usuário e o e-mail transacional
// (convite) passando pela fila.
//
// Harness no padrão das etapas anteriores (testcontainers: Postgres 17 +
// Redis 7, migrations goose, roles reais kxfleet_api/kxfleet_worker).

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/redis/go-redis/v9"
	"github.com/stretchr/testify/require"
	tcpostgres "github.com/testcontainers/testcontainers-go/modules/postgres"
	"github.com/testcontainers/testcontainers-go"
	"github.com/testcontainers/testcontainers-go/wait"
	"github.com/pressly/goose/v3"

	kxdb "kxfleet/api/db"
	"kxfleet/api/internal/catalog"
	"kxfleet/api/internal/identity"
	"kxfleet/api/internal/metrics"
	"kxfleet/api/internal/notifications"
	"kxfleet/api/internal/platform/auth"
	"kxfleet/api/internal/platform/db"
	kxs3 "kxfleet/api/internal/platform/s3"
)

const (
	testAPIPassword     = "api-test-password"
	testWorkerPassword  = "worker-test-password"
	testMigratePassword = "migrate-test-password"
	testPassword        = "SenhaForte123!"
	testSessionSecret   = "test-session-secret-key-32bytes!"
	testJWTSeedB64      = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY="
	testWebOrigin       = "http://localhost:5173"
	testFieldKeyB64     = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY="
)

// ---- harness ------------------------------------------------------------

// fakeEmailAdapter falha nas primeiras `failNext` entregas (retry/backoff).
type fakeEmailAdapter struct {
	mu       sync.Mutex
	failNext int
	sent     []string
	senders  []string
}

func (f *fakeEmailAdapter) Send(ctx context.Context, to, subject, html string) error {
	return f.SendFrom(ctx, "", to, subject, html)
}

// SendFrom faz do adaptador de teste um SenderEmailAdapter: guarda o nome do
// remetente que a fila pediu para cada entrega bem-sucedida.
func (f *fakeEmailAdapter) SendFrom(_ context.Context, senderName, to, _, _ string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.failNext > 0 {
		f.failNext--
		return fmt.Errorf("falha proposital (%d restantes)", f.failNext)
	}
	f.sent = append(f.sent, to)
	f.senders = append(f.senders, senderName)
	return nil
}

func (f *fakeEmailAdapter) sentTo() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string{}, f.sent...)
}

type testEnv struct {
	admin    *pgx.Conn
	pools    *db.Pools
	rdb      *redis.Client
	server   *httptest.Server
	baseURL  string
	runner   *metrics.Runner
	notifSvc *notifications.Service
	emailAdp *fakeEmailAdapter
}

func newTestEnv(t *testing.T) *testEnv {
	t.Helper()
	testcontainers.SkipIfProviderIsNotHealthy(t)
	ctx := context.Background()

	pg, err := tcpostgres.Run(ctx, "postgres:17-alpine",
		tcpostgres.WithDatabase("kxfleet_test"),
		tcpostgres.WithUsername("postgres"),
		tcpostgres.WithPassword("postgres"),
		tcpostgres.BasicWaitStrategies(),
	)
	require.NoError(t, err)
	t.Cleanup(func() {
		c, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		_ = testcontainers.TerminateContainer(pg, testcontainers.StopContext(c))
	})
	adminURL, err := pg.ConnectionString(ctx, "sslmode=disable")
	require.NoError(t, err)

	t.Setenv("KXFLEET_API_DB_PASSWORD", testAPIPassword)
	t.Setenv("KXFLEET_WORKER_DB_PASSWORD", testWorkerPassword)
	t.Setenv("KXFLEET_MIGRATE_DB_PASSWORD", testMigratePassword)
	goose.SetBaseFS(kxdb.Migrations)
	require.NoError(t, goose.SetDialect("postgres"))
	sqlConn, err := sql.Open("pgx", adminURL)
	require.NoError(t, err)
	require.NoError(t, goose.Up(sqlConn, "migrations"))
	_ = sqlConn.Close()

	redisCtr, err := testcontainers.Run(ctx, "redis:7-alpine",
		testcontainers.WithExposedPorts("6379/tcp"),
		testcontainers.WithWaitStrategy(wait.ForListeningPort("6379/tcp")),
	)
	require.NoError(t, err)
	t.Cleanup(func() {
		c, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		_ = testcontainers.TerminateContainer(redisCtr, testcontainers.StopContext(c))
	})
	redisHost, err := redisCtr.Host(ctx)
	require.NoError(t, err)
	redisPort, err := redisCtr.MappedPort(ctx, "6379/tcp")
	require.NoError(t, err)
	rdb := redis.NewClient(&redis.Options{Addr: redisHost + ":" + redisPort.Port()})
	require.NoError(t, rdb.Ping(ctx).Err())
	t.Cleanup(func() { _ = rdb.Close() })

	pools, err := db.NewPools(ctx,
		roleURL(t, adminURL, "kxfleet_api", testAPIPassword),
		roleURL(t, adminURL, "kxfleet_worker", testWorkerPassword))
	require.NoError(t, err)
	t.Cleanup(pools.Close)

	admin, err := pgx.Connect(ctx, adminURL)
	require.NoError(t, err)
	t.Cleanup(func() { _ = admin.Close(context.Background()) })

	signer, err := auth.NewJWTSigner(testJWTSeedB64)
	require.NoError(t, err)
	emailAdp := &fakeEmailAdapter{}
	notifSvc := notifications.NewService(notifications.Deps{
		Pools: pools, Email: emailAdp, Push: notifications.NewExpoPushSender(""),
	})

	// identity/catalog enfileiram na fila REAL (integração completa).
	idSvc := identity.NewService(identity.Deps{
		Pools:     pools,
		Redis:     rdb,
		Sessions:  auth.NewSessionStore(rdb, testSessionSecret),
		JWT:       signer,
		MailQueue: notifSvc,
		Cfg:       identity.Config{WebOrigin: testWebOrigin, DemoMode: true},
	})
	fieldKey, err := base64.StdEncoding.DecodeString(testFieldKeyB64)
	require.NoError(t, err)
	catSvc := catalog.NewService(catalog.Deps{
		Pools:     pools,
		MailQueue: notifSvc,
		Sessions:  idSvc,
		S3: kxs3.New(kxs3.Config{
			Endpoint:  "http://localhost:9000",
			Bucket:    "kxfleet-test",
			AccessKey: "test",
			SecretKey: "test-secret",
		}),
		FieldKey: fieldKey,
		Cfg:      catalog.Config{WebOrigin: testWebOrigin, DemoMode: true},
	})

	runner := metrics.NewRunner(pools, notifSvc)

	mux, err := identity.NewMux(idSvc, identity.MuxDeps{
		Catalog:       catalog.NewAPI(catSvc),
		Notifications: notifications.NewAPI(notifSvc),
	})
	require.NoError(t, err)
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)

	return &testEnv{
		admin: admin, pools: pools, rdb: rdb, server: server, baseURL: server.URL,
		runner: runner, notifSvc: notifSvc, emailAdp: emailAdp,
	}
}

func roleURL(t *testing.T, adminURL, user, password string) string {
	t.Helper()
	u, err := url.Parse(adminURL)
	require.NoError(t, err)
	u.User = url.UserPassword(user, password)
	return u.String()
}

// ---- fixtures -----------------------------------------------------------

type fxUser struct {
	id    uuid.UUID
	email string
}

func createUser(t *testing.T, env *testEnv, email, name string) fxUser {
	t.Helper()
	hash, err := auth.HashPassword(testPassword)
	require.NoError(t, err)
	var id uuid.UUID
	require.NoError(t, env.admin.QueryRow(context.Background(),
		`insert into users (email, name, auth) values ($1, $2, $3::jsonb) returning id`,
		email, name, fmt.Sprintf(`{"password_hash": %q}`, hash)).Scan(&id))
	return fxUser{id: id, email: email}
}

func addMembership(t *testing.T, env *testEnv, userID uuid.UUID, scopeType string, scopeID uuid.UUID, tenantID *uuid.UUID, role string) {
	t.Helper()
	_, err := env.admin.Exec(context.Background(),
		`insert into memberships (user_id, scope_type, scope_id, tenant_id, role) values ($1, $2, $3, $4, $5)`,
		userID, scopeType, scopeID, tenantID, role)
	require.NoError(t, err)
}

type fixture struct {
	tenantA uuid.UUID
	unitA   uuid.UUID
	admin   fxUser
	manager fxUser
	viewer  fxUser
}

func seedFixture(t *testing.T, env *testEnv) fixture {
	t.Helper()
	ctx := context.Background()
	var fx fixture
	var partnerID uuid.UUID
	require.NoError(t, env.admin.QueryRow(ctx,
		`insert into partners (slug, name) values ('p1', 'Parceiro 1') returning id`).Scan(&partnerID))
	require.NoError(t, env.admin.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-a', 'Tenant A') returning id`, partnerID).Scan(&fx.tenantA))
	require.NoError(t, env.admin.QueryRow(ctx,
		`insert into units (tenant_id, code, name) values ($1, 'UND-01', 'Unidade 1') returning id`, fx.tenantA).Scan(&fx.unitA))
	_, err := env.admin.Exec(ctx,
		`insert into tenant_data_version (tenant_id, version) values ($1, 1)`, fx.tenantA)
	require.NoError(t, err)

	fx.admin = createUser(t, env, "admin@tenant-a.com", "Admin A")
	addMembership(t, env, fx.admin.id, "tenant", fx.tenantA, &fx.tenantA, "tenant_admin")
	fx.manager = createUser(t, env, "manager@tenant-a.com", "Manager A")
	addMembership(t, env, fx.manager.id, "tenant", fx.tenantA, &fx.tenantA, "manager")
	fx.viewer = createUser(t, env, "viewer@tenant-a.com", "Viewer A")
	addMembership(t, env, fx.viewer.id, "tenant", fx.tenantA, &fx.tenantA, "viewer")
	return fx
}

// ---- helpers HTTP -------------------------------------------------------

type httpResp struct {
	status int
	body   []byte
	cookies []*http.Cookie
}

func doReq(t *testing.T, env *testEnv, method, path string, body any, hdrs map[string]string) httpResp {
	t.Helper()
	var rdr io.Reader
	if body != nil {
		data, err := json.Marshal(body)
		require.NoError(t, err)
		rdr = bytes.NewReader(data)
	}
	req, err := http.NewRequest(method, env.baseURL+path, rdr)
	require.NoError(t, err)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	for k, v := range hdrs {
		req.Header.Set(k, v)
	}
	resp, err := http.DefaultClient.Do(req)
	require.NoError(t, err)
	defer func() { _ = resp.Body.Close() }()
	data, err := io.ReadAll(resp.Body)
	require.NoError(t, err)
	return httpResp{status: resp.StatusCode, body: data, cookies: resp.Cookies()}
}

func cookieValue(t *testing.T, r httpResp, name string) string {
	t.Helper()
	for _, c := range r.cookies {
		if c.Name == name {
			return c.Value
		}
	}
	require.FailNow(t, "cookie ausente", "cookie %s não veio na resposta", name)
	return ""
}

func flushLoginRateLimits(t *testing.T, env *testEnv) {
	t.Helper()
	ctx := context.Background()
	iter := env.rdb.Scan(ctx, 0, "rl:login:*", 100).Iterator()
	var keys []string
	for iter.Next(ctx) {
		keys = append(keys, iter.Val())
	}
	require.NoError(t, iter.Err())
	if len(keys) > 0 {
		require.NoError(t, env.rdb.Del(ctx, keys...).Err())
	}
}

func loginWeb(t *testing.T, env *testEnv, email string) (string, string) {
	t.Helper()
	body := map[string]any{"email": email, "password": testPassword}
	r := doReq(t, env, http.MethodPost, "/v1/auth/login", body, nil)
	if r.status == http.StatusTooManyRequests {
		flushLoginRateLimits(t, env)
		r = doReq(t, env, http.MethodPost, "/v1/auth/login", body, nil)
	}
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var lr struct {
		CsrfToken *string `json:"csrf_token"`
	}
	require.NoError(t, json.Unmarshal(r.body, &lr))
	require.NotNil(t, lr.CsrfToken)
	return cookieValue(t, r, "kx_session"), *lr.CsrfToken
}

func webHdrs(cookie, csrf string) map[string]string {
	return map[string]string{"Cookie": "kx_session=" + cookie, "X-CSRF-Token": csrf}
}

// ---- testes ---------------------------------------------------------------

// TestEmailUsesTenantSenderName — o nome salvo em Configurações > Notificações
// (tenants.settings.notification_sender_name) é o que a fila entrega ao adaptador;
// sem nome salvo, vai vazio (o adaptador usa o padrão do sistema).
func TestEmailUsesTenantSenderName(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()
	send := func() string {
		err := env.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
			return env.notifSvc.EnqueueEmail(ctx, tx, fx.tenantA, fx.manager.id, "Assunto", "<p>corpo</p>")
		})
		require.NoError(t, err)
		n, err := env.notifSvc.DrainOnce(ctx)
		require.NoError(t, err)
		require.Equal(t, 1, n)
		env.emailAdp.mu.Lock()
		defer env.emailAdp.mu.Unlock()
		require.NotEmpty(t, env.emailAdp.senders)
		return env.emailAdp.senders[len(env.emailAdp.senders)-1]
	}

	require.Equal(t, "", send(), "sem nome salvo, o adaptador recebe vazio e usa o padrão")

	_, err := env.admin.Exec(ctx,
		`update tenants set settings = settings || '{"notification_sender_name":"Transportes Aurora"}'::jsonb where id = $1`, fx.tenantA)
	require.NoError(t, err)
	require.Equal(t, "Transportes Aurora", send())
}

// TestNotificationRetry — aceite: falha de entrega mantém a linha queued com
// backoff exponencial e erro gravado; a próxima drenagem entrega (sent).
func TestNotificationRetry(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()

	// enfileira um e-mail transacional numa tx worker (como o forgot faria)
	err := env.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		return env.notifSvc.EnqueueEmail(ctx, tx, fx.tenantA, fx.manager.id,
			"Assunto", "<p>corpo</p>")
	})
	require.NoError(t, err)

	// 1ª entrega falha → queued com backoff (next_attempt_at no futuro)
	env.emailAdp.failNext = 1
	n, err := env.notifSvc.DrainOnce(ctx)
	require.NoError(t, err)
	require.Equal(t, 1, n)

	var status, errMsg string
	var attempts int
	var nextAttempt time.Time
	require.NoError(t, env.admin.QueryRow(ctx,
		`select status, attempts, next_attempt_at, coalesce(error, '')
		 from notifications where user_id = $1`, fx.manager.id).
		Scan(&status, &attempts, &nextAttempt, &errMsg))
	require.Equal(t, "queued", status)
	require.Equal(t, 1, attempts)
	require.Contains(t, errMsg, "falha proposital")
	require.True(t, nextAttempt.After(time.Now()), "backoff: próxima tentativa no futuro")
	require.Empty(t, env.emailAdp.sentTo())

	// vence o backoff manualmente e drena de novo → sent
	_, err = env.admin.Exec(ctx,
		`update notifications set next_attempt_at = now() where user_id = $1`, fx.manager.id)
	require.NoError(t, err)
	n, err = env.notifSvc.DrainOnce(ctx)
	require.NoError(t, err)
	require.Equal(t, 1, n)

	require.NoError(t, env.admin.QueryRow(ctx,
		`select status from notifications where user_id = $1`, fx.manager.id).Scan(&status))
	require.Equal(t, "sent", status)
	require.Equal(t, []string{fx.manager.email}, env.emailAdp.sentTo())
}

// TestExternalEmailDelivery — e-mail a destinatário SEM usuário (formulário por link):
// a linha entra com user_id nulo e o endereço em payload.to; o drenador entrega nesse
// endereço e a linha vira sent.
func TestExternalEmailDelivery(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()

	err := env.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		return env.notifSvc.EnqueueExternalEmail(ctx, tx, fx.tenantA, "oficina@exemplo.com.br",
			"Seu código", "<p>123456</p>", true)
	})
	require.NoError(t, err)

	n, err := env.notifSvc.DrainOnce(ctx)
	require.NoError(t, err)
	require.Equal(t, 1, n)
	require.Equal(t, []string{"oficina@exemplo.com.br"}, env.emailAdp.sentTo())

	var status string
	var hasUser bool
	require.NoError(t, env.admin.QueryRow(ctx,
		`select status, user_id is not null from notifications where payload->>'to' = $1`,
		"oficina@exemplo.com.br").Scan(&status, &hasUser))
	require.Equal(t, "sent", status)
	require.False(t, hasUser)

	// sem usuário só e-mail com destinatário: a constraint recusa o resto
	_, err = env.admin.Exec(ctx,
		`insert into notifications (tenant_id, channel, payload) values ($1, 'push', '{}'::jsonb)`, fx.tenantA)
	require.Error(t, err)
	_, err = env.admin.Exec(ctx,
		`insert into notifications (tenant_id, channel, payload) values ($1, 'email', '{}'::jsonb)`, fx.tenantA)
	require.Error(t, err)
}

// TestAlertEnqueueMatrix — alert.triggered severity critical vai para
// manager+tenant_admin nos canais da regra ∩ [push,inapp,email]; severity
// high só para manager em ∩[push,inapp].
func TestAlertEnqueueMatrix(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()

	// O consumidor notifications é StartFromLatest: fixa o cursor ANTES de
	// inserir os eventos do teste, senão o 1º ProcessOnce os pularia.
	_, err := env.runner.ProcessOnce(ctx, "notifications")
	require.NoError(t, err)

	var ruleID uuid.UUID
	require.NoError(t, env.admin.QueryRow(ctx,
		`insert into alert_rules (tenant_id, name, type, channels)
		 values ($1, 'NC crítica', 'critical_nc', '{inapp,push,email}') returning id`, fx.tenantA).Scan(&ruleID))
	var alertID uuid.UUID
	require.NoError(t, env.admin.QueryRow(ctx,
		`insert into alerts (tenant_id, rule_id, unit_id, subject_type, subject_id, severity, explanation, dedupe_key)
		 values ($1, $2, $3, 'vehicle', $4, 'critical', '{"window":"event"}', 'r:v:d') returning id`,
		fx.tenantA, ruleID, fx.unitA, fx.unitA).Scan(&alertID))

	_, err = env.admin.Exec(ctx,
		`insert into events (tenant_id, type, aggregate_type, aggregate_id, payload)
		 values ($1, 'alert.triggered', 'alert', $2, $3::jsonb)`,
		fx.tenantA, alertID, fmt.Sprintf(`{"alert": {"id": %q, "severity": "critical", "rule_id": %q, "rule_name": "NC crítica", "unit_id": %q}}`,
			alertID, ruleID, fx.unitA))
	require.NoError(t, err)

	n, err := env.runner.ProcessOnce(ctx, "notifications")
	require.NoError(t, err)
	require.Equal(t, 1, n)

	// manager + tenant_admin = 2 destinatários × 3 canais = 6 linhas
	var total int
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*)::int from notifications where tenant_id = $1`, fx.tenantA).Scan(&total))
	require.Equal(t, 6, total)

	var emails int
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*)::int from notifications where tenant_id = $1 and channel = 'email'`, fx.tenantA).Scan(&emails))
	require.Equal(t, 2, emails, "critical inclui e-mail para manager e tenant_admin")

	// severity high: só manager, só inapp+push
	require.NoError(t, env.admin.QueryRow(ctx,
		`insert into alerts (tenant_id, rule_id, unit_id, subject_type, subject_id, severity, explanation, dedupe_key)
		 values ($1, $2, $3, 'vehicle', $4, 'high', '{"window":"event"}', 'r:v:d2') returning id`,
		fx.tenantA, ruleID, fx.unitA, fx.unitA).Scan(&alertID))
	_, err = env.admin.Exec(ctx,
		`insert into events (tenant_id, type, aggregate_type, aggregate_id, payload)
		 values ($1, 'alert.triggered', 'alert', $2, $3::jsonb)`,
		fx.tenantA, alertID, fmt.Sprintf(`{"alert": {"id": %q, "severity": "high", "rule_id": %q, "rule_name": "NC crítica", "unit_id": %q}}`,
			alertID, ruleID, fx.unitA))
	require.NoError(t, err)
	_, err = env.runner.ProcessOnce(ctx, "notifications")
	require.NoError(t, err)

	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*)::int from notifications where tenant_id = $1`, fx.tenantA).Scan(&total))
	require.Equal(t, 8, total, "+2 linhas (manager × inapp,push)")

	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*)::int from notifications where tenant_id = $1 and channel = 'email'`, fx.tenantA).Scan(&emails))
	require.Equal(t, 2, emails, "high não gera e-mail")
}

// TestNotificationsListAndRead — GET /notifications lista só as do próprio
// usuário; POST .../read marca (204); notificação alheia → 404.
func TestNotificationsListAndRead(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()

	err := env.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		return env.notifSvc.EnqueueEmail(ctx, tx, fx.tenantA, fx.manager.id, "A", "<p>a</p>")
	})
	require.NoError(t, err)

	cookie, csrf := loginWeb(t, env, fx.manager.email)
	r := doReq(t, env, http.MethodGet, "/v1/notifications", nil, webHdrs(cookie, ""))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var page struct {
		Items []struct {
			ID      string `json:"id"`
			Channel string `json:"channel"`
			Status  string `json:"status"`
		} `json:"items"`
	}
	require.NoError(t, json.Unmarshal(r.body, &page))
	require.Len(t, page.Items, 1)
	require.Equal(t, "email", page.Items[0].Channel)
	notifID := page.Items[0].ID

	// marca lida (mesmo par cookie+csrf do login — o csrf é por sessão)
	r = doReq(t, env, http.MethodPost, "/v1/notifications/"+notifID+"/read", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusNoContent, r.status, string(r.body))

	// notificação alheia → 404 (guarda user_id)
	vcookie, vcsrf := loginWeb(t, env, fx.viewer.email)
	r = doReq(t, env, http.MethodPost, "/v1/notifications/"+notifID+"/read", nil, webHdrs(vcookie, vcsrf))
	require.Equal(t, http.StatusNotFound, r.status, string(r.body))

	// lista do viewer está vazia
	r = doReq(t, env, http.MethodGet, "/v1/notifications", nil, webHdrs(vcookie, ""))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	require.NoError(t, json.Unmarshal(r.body, &page))
	require.Empty(t, page.Items)
}

// TestInviteGoesThroughQueue — aceite: o convite NÃO envia e-mail na hora;
// enfileira na mesma tx e o drenador entrega.
func TestInviteGoesThroughQueue(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()

	cookie, csrf := loginWeb(t, env, fx.admin.email)
	r := doReq(t, env, http.MethodPost, "/v1/users",
		map[string]any{
			"email": "novo@tenant-a.com",
			"name":  "Novo Inspetor",
			"memberships": []any{
				map[string]any{"scope_type": "tenant", "scope_id": fx.tenantA.String(), "role": "inspector"},
			},
		}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusAccepted, r.status, string(r.body))

	// nada foi "enviado" ainda — a linha está queued na fila
	require.Empty(t, env.emailAdp.sentTo())
	var queued int
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*)::int from notifications n join users u on u.id = n.user_id
		 where n.channel = 'email' and u.email = 'novo@tenant-a.com'`).Scan(&queued))
	require.Equal(t, 1, queued)

	// drenador entrega
	n, err := env.notifSvc.DrainOnce(ctx)
	require.NoError(t, err)
	require.Equal(t, 1, n)
	require.Equal(t, []string{"novo@tenant-a.com"}, env.emailAdp.sentTo())
}
