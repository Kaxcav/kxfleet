package metrics_test

// Acceptance da Etapa 6 — métricas em tempo real: consumidores com leitura
// segura, agregados = recompute, health score, regras de alerta com dedupe,
// SSE (replay + live), /today, /readyz e performance.
//
// Harness no padrão das etapas anteriores: Postgres 17 + Redis 7 reais
// (testcontainers), migrations goose, pools com os roles kxfleet_api/
// kxfleet_worker (RLS real) e o mux completo (identity + catalog + checklist
// + metrics + notifications + /stream + /readyz).

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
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
	"kxfleet/api/internal/checklist"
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
	// seed Ed25519 fixa de 32 bytes (só para testes)
	testJWTSeedB64 = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY="
	testWebOrigin  = "http://localhost:5173"
	testFieldKeyB64 = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY="
)

// ---- harness ------------------------------------------------------------

// fakeMailQueue satisfaz identity.MailEnqueuer/catalog.MailEnqueuer.
type fakeMailQueue struct {
	mu    sync.Mutex
	mails []string
}

func (f *fakeMailQueue) EnqueueEmail(ctx context.Context, tx pgx.Tx, _ uuid.UUID, userID uuid.UUID, _, _ string) error {
	var to string
	if err := tx.QueryRow(ctx, "select email from users where id = $1", userID).Scan(&to); err != nil {
		return err
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	f.mails = append(f.mails, to)
	return nil
}

// fakeEmailAdapter falha nas primeiras `failNext` entregas (retry/backoff).
type fakeEmailAdapter struct {
	mu       sync.Mutex
	failNext int
	sent     []string
}

func (f *fakeEmailAdapter) Send(_ context.Context, to, _, _ string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.failNext > 0 {
		f.failNext--
		return fmt.Errorf("falha proposital (%d restantes)", f.failNext)
	}
	f.sent = append(f.sent, to)
	return nil
}

type testEnv struct {
	admin       *pgx.Conn
	pools       *db.Pools
	rdb         *redis.Client
	server      *httptest.Server
	baseURL     string
	runner      *metrics.Runner
	metricsSvc  *metrics.Service
	notifSvc    *notifications.Service
	mailer      *fakeMailQueue
	emailAdp    *fakeEmailAdapter
	alerts      *metrics.AlertEngine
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
	mailer := &fakeMailQueue{}
	emailAdp := &fakeEmailAdapter{}
	notifSvc := notifications.NewService(notifications.Deps{
		Pools: pools, Email: emailAdp, Push: notifications.NewExpoPushSender(""),
	})

	idSvc := identity.NewService(identity.Deps{
		Pools:     pools,
		Redis:     rdb,
		Sessions:  auth.NewSessionStore(rdb, testSessionSecret),
		JWT:       signer,
		MailQueue: mailer,
		Cfg:       identity.Config{WebOrigin: testWebOrigin, DemoMode: true},
	})
	fieldKey, err := base64.StdEncoding.DecodeString(testFieldKeyB64)
	require.NoError(t, err)
	s3c := kxs3.New(kxs3.Config{
		Endpoint:  "http://localhost:9000", // presign é local; sem rede
		Bucket:    "kxfleet-test",
		AccessKey: "test",
		SecretKey: "test-secret",
	})
	catSvc := catalog.NewService(catalog.Deps{
		Pools:     pools,
		MailQueue: mailer,
		Sessions:  idSvc,
		S3:        s3c,
		FieldKey:  fieldKey,
		Cfg:       catalog.Config{WebOrigin: testWebOrigin, DemoMode: true},
	})
	clSvc := checklist.NewService(checklist.Deps{Pools: pools, S3: s3c})

	metricsSvc := metrics.NewService(metrics.Deps{Pools: pools, Redis: rdb, S3: s3c})
	alertEngine := metrics.NewAlertEngine(pools)
	runner := metrics.NewRunner(pools, metricsSvc, alertEngine, notifSvc)
	runner.AddVolatile(metricsSvc.NewSSEForwarder())

	mux, err := identity.NewMux(idSvc, identity.MuxDeps{
		Catalog:       catalog.NewAPI(catSvc),
		Checklist:     checklist.NewAPI(clSvc),
		Metrics:       metrics.NewAPI(metricsSvc),
		Notifications: notifications.NewAPI(notifSvc),
		Stream:        metricsSvc.StreamHandler(),
		Readyz:        metricsSvc.ReadyzHandler(),
	})
	require.NoError(t, err)
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)

	return &testEnv{
		admin: admin, pools: pools, rdb: rdb, server: server, baseURL: server.URL,
		runner: runner, metricsSvc: metricsSvc, notifSvc: notifSvc,
		mailer: mailer, emailAdp: emailAdp, alerts: alertEngine,
	}
}

// drain processa os consumidores até não restar evento pendente.
func drain(t *testing.T, env *testEnv) {
	t.Helper()
	ctx := context.Background()
	for range 50 {
		n := 0
		for _, name := range []string{"metrics", "alerts", "notifications"} {
			applied, err := env.runner.ProcessOnce(ctx, name)
			require.NoError(t, err)
			n += applied
		}
		if n == 0 {
			return
		}
	}
	require.FailNow(t, "drain não convergiu em 50 rodadas")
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

type fixture struct {
	tenantA   uuid.UUID
	unitA     uuid.UUID
	vehicleA  string
	vehicleAID uuid.UUID
	versionID uuid.UUID
	admin     fxUser
	manager   fxUser
	viewer    fxUser
	inspector fxUser
	inspToken string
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

// seedFixture cria tenant, unidade, categorias (FREIOS/PNEUS/ELETRICA),
// usuários por papel, veículo e template published com itens de severidade
// crítica (freio) e alta (pneus) — sem foto obrigatória nem bloqueio, para
// isolar os fluxos de NC/alerta dos de foto/bloqueio (cobertos na Etapa 5).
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
	for _, c := range []struct{ code, label, group string }{
		{"FREIOS", "Freios", "seguranca"}, {"PNEUS", "Pneus", "mecanica"}, {"ELETRICA", "Elétrica", "eletrica"},
	} {
		_, err := env.admin.Exec(ctx,
			`insert into nc_categories (tenant_id, code, label, "group") values ($1, $2, $3, $4)`,
			fx.tenantA, c.code, c.label, c.group)
		require.NoError(t, err)
	}
	_, err := env.admin.Exec(ctx,
		`insert into tenant_data_version (tenant_id, version) values ($1, 1)`, fx.tenantA)
	require.NoError(t, err)

	fx.admin = createUser(t, env, "admin@tenant-a.com", "Admin A")
	addMembership(t, env, fx.admin.id, "tenant", fx.tenantA, &fx.tenantA, "tenant_admin")
	fx.manager = createUser(t, env, "manager@tenant-a.com", "Manager A")
	addMembership(t, env, fx.manager.id, "tenant", fx.tenantA, &fx.tenantA, "manager")
	fx.viewer = createUser(t, env, "viewer@tenant-a.com", "Viewer A")
	addMembership(t, env, fx.viewer.id, "tenant", fx.tenantA, &fx.tenantA, "viewer")
	fx.inspector = createUser(t, env, "inspector@tenant-a.com", "Inspector A")
	addMembership(t, env, fx.inspector.id, "tenant", fx.tenantA, &fx.tenantA, "inspector")

	cookie, csrf := loginWeb(t, env, fx.admin.email)
	fx.vehicleA = "ABC1D23"
	fx.vehicleAID = uuid.MustParse(createVehicleViaAPI(t, env, cookie, csrf, fx.vehicleA, fx.unitA))

	r := doReq(t, env, http.MethodPost, "/v1/templates",
		map[string]any{"name": "Pré-viagem", "kind": "pre_trip"}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusCreated, r.status, string(r.body))
	var tmpl struct {
		ID uuid.UUID `json:"id"`
	}
	require.NoError(t, json.Unmarshal(r.body, &tmpl))

	r = doReq(t, env, http.MethodPost, "/v1/templates/"+tmpl.ID.String()+"/versions", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusCreated, r.status, string(r.body))
	var v1 struct {
		ID uuid.UUID `json:"id"`
	}
	require.NoError(t, json.Unmarshal(r.body, &v1))
	fx.versionID = v1.ID

	schema := map[string]any{"sections": []any{
		map[string]any{"code": "cabine", "label": "Cabine", "items": []any{
			map[string]any{"code": "freio_servico", "label": "Freio de serviço", "type": "ok_nok",
				"severity": "critical", "nc_category_code": "FREIOS"},
			map[string]any{"code": "pneus", "label": "Pneus", "type": "ok_nok",
				"severity": "high", "nc_category_code": "PNEUS"},
			map[string]any{"code": "luzes", "label": "Luzes", "type": "ok_nok_na",
				"severity": "medium", "nc_category_code": "ELETRICA"},
		}},
		map[string]any{"code": "obs", "label": "Observações", "items": []any{
			map[string]any{"code": "observacao", "label": "Observação", "type": "text"},
		}},
	}}
	r = doReq(t, env, http.MethodPatch, "/v1/templates/"+tmpl.ID.String()+"/versions/1",
		schema, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	r = doReq(t, env, http.MethodPost, "/v1/templates/"+tmpl.ID.String()+"/versions/1/publish", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	_, err = env.admin.Exec(ctx,
		`update checklist_template_versions set published_at = '2026-01-01T00:00:00Z' where id = $1`, fx.versionID)
	require.NoError(t, err)

	fx.inspToken, _ = loginMobile(t, env, fx.inspector.email)
	return fx
}

func createVehicleViaAPI(t *testing.T, env *testEnv, cookie, csrf, plate string, unitID uuid.UUID) string {
	t.Helper()
	r := doReq(t, env, http.MethodPost, "/v1/vehicles",
		map[string]any{"plate": plate, "kind": "truck", "unit_id": unitID.String()},
		map[string]string{"Cookie": "kx_session=" + cookie, "X-CSRF-Token": csrf})
	require.Equal(t, http.StatusCreated, r.status, string(r.body))
	var v struct {
		ID uuid.UUID `json:"id"`
	}
	require.NoError(t, json.Unmarshal(r.body, &v))
	return v.ID.String()
}

// ---- helpers HTTP -------------------------------------------------------

type httpResp struct {
	status  int
	body    []byte
	cookies []*http.Cookie
	headers http.Header
}

func doReq(t *testing.T, env *testEnv, method, path string, body any, hdrs map[string]string) httpResp {
	t.Helper()
	var rdr io.Reader
	if body != nil {
		switch b := body.(type) {
		case []byte:
			rdr = bytes.NewReader(b)
		default:
			data, err := json.Marshal(body)
			require.NoError(t, err)
			rdr = bytes.NewReader(data)
		}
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
	return httpResp{status: resp.StatusCode, body: data, cookies: resp.Cookies(), headers: resp.Header}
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

func loginMobile(t *testing.T, env *testEnv, email string) (string, string) {
	t.Helper()
	body := map[string]any{
		"email":    email,
		"password": testPassword,
		"device":   map[string]any{"platform": "android", "app_version": "1.0.0", "push_token": "push-" + uuid.NewString()},
	}
	r := doReq(t, env, http.MethodPost, "/v1/auth/login?client=mobile", body, nil)
	if r.status == http.StatusTooManyRequests {
		flushLoginRateLimits(t, env)
		r = doReq(t, env, http.MethodPost, "/v1/auth/login?client=mobile", body, nil)
	}
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var lr struct {
		AccessToken *string `json:"access_token"`
	}
	require.NoError(t, json.Unmarshal(r.body, &lr))
	require.NotNil(t, lr.AccessToken)
	return *lr.AccessToken, ""
}

func webHdrs(cookie, csrf string) map[string]string {
	return map[string]string{"Cookie": "kx_session=" + cookie, "X-CSRF-Token": csrf}
}

func bearerHdrs(token string) map[string]string {
	return map[string]string{"Authorization": "Bearer " + token}
}

// ---- builders de batch ----------------------------------------------------

// mkChecklist monta o checklist cru (payload_hash JCS recomputado pelo servidor).
func mkChecklist(t *testing.T, fx fixture, vehicleID uuid.UUID, completedAt time.Time, items []map[string]any) map[string]any {
	t.Helper()
	cl := map[string]any{
		"client_id":           uuid.Must(uuid.NewV7()).String(),
		"template_version_id": fx.versionID.String(),
		"vehicles":            []any{map[string]any{"vehicle_id": vehicleID.String(), "role": "primary"}},
		"started_at":          completedAt.Add(-5 * time.Minute).UTC().Format(time.RFC3339),
		"completed_at":        completedAt.UTC().Format(time.RFC3339),
		"items":               items,
	}
	sum, err := checklist.PayloadHash(cl)
	require.NoError(t, err)
	cl["payload_hash"] = hex.EncodeToString(sum[:])
	return cl
}

func postChecklist(t *testing.T, env *testEnv, fx fixture, items []map[string]any) {
	t.Helper()
	var devID uuid.UUID
	require.NoError(t, env.admin.QueryRow(context.Background(),
		`select id from devices where user_id = $1 order by created_at desc limit 1`, fx.inspector.id).Scan(&devID))
	cl := mkChecklist(t, fx, fx.vehicleAID, time.Now(), items)
	body, err := json.Marshal(map[string]any{
		"client_batch_id": uuid.Must(uuid.NewV7()).String(),
		"device_id":       devID.String(),
		"checklists":      []any{cl},
	})
	require.NoError(t, err)
	r := doReq(t, env, http.MethodPost, "/v1/sync/batches", body, bearerHdrs(fx.inspToken))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
}

func okItems() []map[string]any {
	return []map[string]any{
		{"section_code": "cabine", "item_code": "freio_servico", "answer": "ok"},
		{"section_code": "cabine", "item_code": "pneus", "answer": "ok"},
		{"section_code": "cabine", "item_code": "luzes", "answer": "ok"},
		{"section_code": "obs", "item_code": "observacao", "answer": "ok", "value_text": "tudo certo"},
	}
}

// nokItems marca nok nos itens indicados (gera NC por item com nc_category_code).
func nokItems(codes ...string) []map[string]any {
	bad := map[string]bool{}
	for _, c := range codes {
		bad[c] = true
	}
	ans := func(code string) string {
		if bad[code] {
			return "nok"
		}
		return "ok"
	}
	return []map[string]any{
		{"section_code": "cabine", "item_code": "freio_servico", "answer": ans("freio_servico")},
		{"section_code": "cabine", "item_code": "pneus", "answer": ans("pneus")},
		{"section_code": "cabine", "item_code": "luzes", "answer": ans("luzes")},
		{"section_code": "obs", "item_code": "observacao", "answer": "ok", "value_text": "ok"},
	}
}
