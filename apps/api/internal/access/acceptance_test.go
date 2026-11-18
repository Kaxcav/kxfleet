package access_test

// Aceite da Central de controle — Postgres 17 + Redis 7 (testcontainers), mux
// montado por identity.NewMux como o main (identity + catalog + checklist +
// metrics + ops + access). Sem Docker saudável, todos pulam.

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"github.com/redis/go-redis/v9"
	"github.com/stretchr/testify/require"
	"github.com/testcontainers/testcontainers-go"
	tcpostgres "github.com/testcontainers/testcontainers-go/modules/postgres"
	"github.com/testcontainers/testcontainers-go/wait"

	kxdb "kxfleet/api/db"
	"kxfleet/api/internal/access"
	"kxfleet/api/internal/catalog"
	"kxfleet/api/internal/checklist"
	"kxfleet/api/internal/identity"
	"kxfleet/api/internal/metrics"
	"kxfleet/api/internal/ops"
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

type env struct {
	admin   *pgx.Conn
	pools   *db.Pools
	rdb     *redis.Client
	baseURL string
	opsSvc  *ops.Service
}

type resp struct {
	status int
	body   []byte
	header http.Header
}

func (r resp) json(t *testing.T) map[string]any {
	t.Helper()
	var m map[string]any
	require.NoError(t, json.Unmarshal(r.body, &m), string(r.body))
	return m
}

// problemCode devolve o código estável (urn:kxfleet:<code>) do Problem.
func (r resp) problemCode(t *testing.T) string {
	t.Helper()
	return strings.TrimPrefix(r.json(t)["type"].(string), "urn:kxfleet:")
}

func roleURL(t *testing.T, adminURL, user, password string) string {
	t.Helper()
	u, err := url.Parse(adminURL)
	require.NoError(t, err)
	u.User = url.UserPassword(user, password)
	return u.String()
}

type nopMail struct{}

func (nopMail) EnqueueEmail(context.Context, pgx.Tx, uuid.UUID, uuid.UUID, string, string) error {
	return nil
}

func newEnv(t *testing.T) *env {
	t.Helper()
	testcontainers.SkipIfProviderIsNotHealthy(t)
	ctx := context.Background()

	pg, err := tcpostgres.Run(ctx, "postgres:17-alpine",
		tcpostgres.WithDatabase("kxfleet_test"), tcpostgres.WithUsername("postgres"),
		tcpostgres.WithPassword("postgres"), tcpostgres.BasicWaitStrategies())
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
		testcontainers.WithWaitStrategy(wait.ForListeningPort("6379/tcp")))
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
	fieldKey, err := base64.StdEncoding.DecodeString(testFieldKeyB64)
	require.NoError(t, err)
	s3c := kxs3.New(kxs3.Config{Endpoint: "http://localhost:9000", Bucket: "kxfleet-test", AccessKey: "test", SecretKey: "test-secret"})

	idSvc := identity.NewService(identity.Deps{
		Pools: pools, Redis: rdb, Sessions: auth.NewSessionStore(rdb, testSessionSecret), JWT: signer,
		MailQueue: nopMail{}, Cfg: identity.Config{WebOrigin: testWebOrigin, DemoMode: true},
	})
	catSvc := catalog.NewService(catalog.Deps{Pools: pools, MailQueue: nopMail{}, Sessions: idSvc, S3: s3c,
		FieldKey: fieldKey, Cfg: catalog.Config{WebOrigin: testWebOrigin, DemoMode: true}})
	clSvc := checklist.NewService(checklist.Deps{Pools: pools, S3: s3c, FieldKey: fieldKey, FieldKeyVersion: "k1"})
	metricsSvc := metrics.NewService(metrics.Deps{Pools: pools, Redis: rdb, S3: s3c})
	opsSvc := ops.NewService(pools, fieldKey, "k1", nil)

	accessSvc := access.NewService(pools)
	accessSvc.SetAttemptGuard(access.NewConfirmAttemptGuard(rdb))
	catSvc.SetPolicy(accessSvc)
	clSvc.SetPolicy(accessSvc)
	opsSvc.SetPolicy(accessSvc)

	mux, err := identity.NewMux(idSvc, identity.MuxDeps{
		Catalog: catalog.NewAPI(catSvc), Checklist: checklist.NewAPI(clSvc), Metrics: metrics.NewAPI(metricsSvc),
		Ops: ops.NewAPI(opsSvc), Access: access.NewAPI(accessSvc),
	})
	require.NoError(t, err)
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)
	return &env{admin: admin, pools: pools, rdb: rdb, baseURL: server.URL, opsSvc: opsSvc}
}

func (e *env) do(t *testing.T, method, path string, body any, hdrs map[string]string) resp {
	t.Helper()
	var rdr io.Reader
	if body != nil {
		data, err := json.Marshal(body)
		require.NoError(t, err)
		rdr = bytes.NewReader(data)
	}
	req, err := http.NewRequest(method, e.baseURL+path, rdr)
	require.NoError(t, err)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	for k, v := range hdrs {
		req.Header.Set(k, v)
	}
	res, err := http.DefaultClient.Do(req)
	require.NoError(t, err)
	defer func() { _ = res.Body.Close() }()
	data, err := io.ReadAll(res.Body)
	require.NoError(t, err)
	return resp{status: res.StatusCode, body: data, header: res.Header}
}

type session struct {
	e      *env
	cookie string
	csrf   string
}

func (s session) hdrs() map[string]string {
	return map[string]string{"Cookie": "kx_session=" + s.cookie, "X-CSRF-Token": s.csrf}
}

func (s session) call(t *testing.T, method, path string, body any) resp {
	t.Helper()
	return s.e.do(t, method, path, body, s.hdrs())
}

func (e *env) login(t *testing.T, email string) session {
	t.Helper()
	ctx := context.Background()
	// a suíte concentra logins no mesmo IP; limpa o limite de 5/min do Redis
	iter := e.rdb.Scan(ctx, 0, "rl:login:*", 100).Iterator()
	for iter.Next(ctx) {
		_ = e.rdb.Del(ctx, iter.Val()).Err()
	}
	body, err := json.Marshal(map[string]any{"email": email, "password": testPassword})
	require.NoError(t, err)
	req, err := http.NewRequest(http.MethodPost, e.baseURL+"/v1/auth/login", bytes.NewReader(body))
	require.NoError(t, err)
	req.Header.Set("Content-Type", "application/json")
	res, err := http.DefaultClient.Do(req)
	require.NoError(t, err)
	defer func() { _ = res.Body.Close() }()
	data, _ := io.ReadAll(res.Body)
	require.Equal(t, http.StatusOK, res.StatusCode, string(data))
	var lr struct {
		CsrfToken string `json:"csrf_token"`
	}
	require.NoError(t, json.Unmarshal(data, &lr))
	s := session{e: e, csrf: lr.CsrfToken}
	for _, c := range res.Cookies() {
		if c.Name == "kx_session" {
			s.cookie = c.Value
		}
	}
	require.NotEmpty(t, s.cookie)
	return s
}

func (e *env) createUser(t *testing.T, email, name string, tenant uuid.UUID, role string) uuid.UUID {
	t.Helper()
	hash, err := auth.HashPassword(testPassword)
	require.NoError(t, err)
	var id uuid.UUID
	require.NoError(t, e.admin.QueryRow(context.Background(),
		`insert into users (email, name, auth) values ($1,$2,jsonb_build_object('password_hash',$3::text)) returning id`,
		email, name, hash).Scan(&id))
	_, err = e.admin.Exec(context.Background(),
		`insert into memberships (user_id, scope_type, scope_id, tenant_id, role) values ($1,'tenant',$2,$2,$3)`,
		id, tenant, role)
	require.NoError(t, err)
	return id
}

func modulesOf(t *testing.T, m map[string]any) map[string]bool {
	t.Helper()
	out := map[string]bool{}
	for k, v := range m["modules"].(map[string]any) {
		out[k] = v.(bool)
	}
	return out
}

func TestCentralDeControleAcceptance(t *testing.T) {
	ctx := context.Background()
	e := newEnv(t)

	var partnerID, tenantA, tenantB, unitA, vehicleA uuid.UUID
	require.NoError(t, e.admin.QueryRow(ctx, `insert into partners (slug, name) values ('p-acc','Parceiro') returning id`).Scan(&partnerID))
	require.NoError(t, e.admin.QueryRow(ctx, `insert into tenants (partner_id, slug, name) values ($1,'acc-a','Acc A') returning id`, partnerID).Scan(&tenantA))
	require.NoError(t, e.admin.QueryRow(ctx, `insert into tenants (partner_id, slug, name) values ($1,'acc-b','Acc B') returning id`, partnerID).Scan(&tenantB))
	require.NoError(t, e.admin.QueryRow(ctx, `insert into units (tenant_id, code, name) values ($1,'U1','Unidade 1') returning id`, tenantA).Scan(&unitA))
	require.NoError(t, e.admin.QueryRow(ctx, `insert into vehicles (tenant_id, unit_id, plate, kind) values ($1,$2,'ACC1A23','truck') returning id`, tenantA, unitA).Scan(&vehicleA))
	adminAID := e.createUser(t, "admin@a.test", "Admin A", tenantA, "tenant_admin")
	e.createUser(t, "viewer@a.test", "Viewer A", tenantA, "viewer")
	e.createUser(t, "admin@b.test", "Admin B", tenantB, "tenant_admin")

	adm := e.login(t, "admin@a.test")
	viewer := e.login(t, "viewer@a.test")
	admB := e.login(t, "admin@b.test")

	disabledProbe := func(s session) resp { return s.call(t, http.MethodGet, "/v1/ops/financial/invoices", nil) }

	t.Run("sem política publicada tudo funciona como hoje", func(t *testing.T) {
		r := adm.call(t, http.MethodGet, "/v1/access/policy", nil)
		require.Equal(t, 200, r.status, string(r.body))
		st := r.json(t)
		pub := st["published"].(map[string]any)
		require.EqualValues(t, 0, pub["version"])
		require.Equal(t, "published", pub["status"])
		require.NotContains(t, pub, "published_at")
		require.NotContains(t, pub, "published_by_name")
		require.NotEmpty(t, pub["created_at"])
		require.NotContains(t, st, "draft")

		r = viewer.call(t, http.MethodGet, "/v1/me/access", nil)
		require.Equal(t, 200, r.status, string(r.body))
		me := r.json(t)
		require.EqualValues(t, 0, me["policy_version"])
		mods := modulesOf(t, me)
		require.Len(t, mods, len(access.Toggles()))
		for id, on := range mods {
			require.True(t, on, id)
		}

		r = adm.call(t, http.MethodGet, "/v1/access/policy/versions", nil)
		require.Equal(t, 200, r.status)
		require.Empty(t, r.json(t)["items"])

		r = viewer.call(t, http.MethodGet, "/v1/access/catalog", nil)
		require.Equal(t, 200, r.status)
		require.Len(t, r.json(t)["toggles"], len(access.Toggles()))

		require.Equal(t, 200, disabledProbe(adm).status)
		require.Equal(t, 200, adm.call(t, http.MethodGet, "/v1/alert-rules?limit=10", nil).status)
		require.Equal(t, 200, adm.call(t, http.MethodGet, "/v1/export/checklists.csv", nil).status)
		require.Equal(t, 404, adm.call(t, http.MethodGet, "/v1/checklists/"+uuid.NewString()+"/pdf", nil).status)
		r = adm.call(t, http.MethodGet, "/v1/sync/reference", nil)
		require.Equal(t, 200, r.status)
		require.EqualValues(t, 0, r.json(t)["access"].(map[string]any)["policy_version"])
	})

	t.Run("somente admin gerencia a central", func(t *testing.T) {
		for _, c := range []struct {
			method, path string
			body         any
		}{
			{http.MethodGet, "/v1/access/policy", nil},
			{http.MethodPut, "/v1/access/policy/draft", map[string]any{"document": map[string]any{}}},
			{http.MethodDelete, "/v1/access/policy/draft", nil},
			{http.MethodPost, "/v1/access/policy/draft/publish", map[string]any{"note": "x", "password": testPassword}},
			{http.MethodGet, "/v1/access/policy/versions", nil},
			{http.MethodGet, "/v1/access/policy/versions/1", nil},
			{http.MethodPost, "/v1/access/policy/versions/1/restore", nil},
		} {
			r := viewer.call(t, c.method, c.path, c.body)
			require.Equal(t, 403, r.status, c.method+" "+c.path+" "+string(r.body))
		}
	})

	fin := map[string]any{"modules": map[string]any{access.KeyFinanceiro: false}}
	var draftUpdatedAt string

	t.Run("rascunho: cria, conflito otimista, descarta", func(t *testing.T) {
		// documento inválido → 422 com FieldError
		r := adm.call(t, http.MethodPut, "/v1/access/policy/draft", map[string]any{"document": map[string]any{"modules": map[string]any{"xpto.foo": false}}})
		require.Equal(t, 422, r.status, string(r.body))
		require.NotEmpty(t, r.json(t)["errors"])
		r = adm.call(t, http.MethodPut, "/v1/access/policy/draft", map[string]any{"document": map[string]any{"modules": map[string]any{"mod.visao_historica": false}}})
		require.Equal(t, 422, r.status)

		r = adm.call(t, http.MethodPut, "/v1/access/policy/draft", map[string]any{"document": fin})
		require.Equal(t, 200, r.status, string(r.body))
		d := r.json(t)["draft"].(map[string]any)
		draftUpdatedAt = d["updated_at"].(string)
		require.NotEmpty(t, draftUpdatedAt)
		require.Equal(t, "Financeiro", d["changes"].([]any)[0].(map[string]any)["label"])
		require.EqualValues(t, 0, d["base_version"])
		// rascunho não vale na operação
		require.Equal(t, 200, disabledProbe(adm).status)

		// quem tem o updated_at atual encadeia gravações
		r = adm.call(t, http.MethodPut, "/v1/access/policy/draft", map[string]any{"document": fin, "expected_updated_at": draftUpdatedAt})
		require.Equal(t, 200, r.status, string(r.body))
		newer := r.json(t)["draft"].(map[string]any)["updated_at"].(string)
		require.NotEqual(t, draftUpdatedAt, newer, "a resposta traz o updated_at novo")

		// o updated_at antigo (ou ausente) agora diverge → 409
		r = adm.call(t, http.MethodPut, "/v1/access/policy/draft", map[string]any{"document": fin, "expected_updated_at": draftUpdatedAt})
		require.Equal(t, 409, r.status, string(r.body))
		require.Equal(t, "draft_conflict", r.problemCode(t))
		r = adm.call(t, http.MethodPut, "/v1/access/policy/draft", map[string]any{"document": fin})
		require.Equal(t, 409, r.status)
		draftUpdatedAt = newer

		r = adm.call(t, http.MethodDelete, "/v1/access/policy/draft", nil)
		require.Equal(t, 204, r.status)
		require.NotContains(t, adm.call(t, http.MethodGet, "/v1/access/policy", nil).json(t), "draft")
		// com o rascunho descartado, o updated_at antigo também é conflito
		r = adm.call(t, http.MethodPut, "/v1/access/policy/draft", map[string]any{"document": fin, "expected_updated_at": draftUpdatedAt})
		require.Equal(t, 409, r.status)
		r = adm.call(t, http.MethodPut, "/v1/access/policy/draft", map[string]any{"document": fin})
		require.Equal(t, 200, r.status, string(r.body))
		draftUpdatedAt = r.json(t)["draft"].(map[string]any)["updated_at"].(string)
	})

	t.Run("publicar: nota, senha, sem mudança, transação e auditoria", func(t *testing.T) {
		// nota vazia → 422
		r := adm.call(t, http.MethodPost, "/v1/access/policy/draft/publish", map[string]any{"note": "  ", "password": testPassword})
		require.Equal(t, 422, r.status, string(r.body))
		// senha errada ou ausente → 401 com código estável, nunca 422
		r = adm.call(t, http.MethodPost, "/v1/access/policy/draft/publish", map[string]any{"note": "desligar financeiro", "password": "errada"})
		require.Equal(t, 401, r.status, string(r.body))
		require.Equal(t, "invalid_credentials", r.problemCode(t))
		r = adm.call(t, http.MethodPost, "/v1/access/policy/draft/publish", map[string]any{"note": "desligar financeiro"})
		require.Equal(t, 401, r.status, string(r.body))
		require.Equal(t, "reauth_required", r.problemCode(t))
		require.Equal(t, 200, disabledProbe(adm).status, "nada publicado")

		// expected_updated_at divergente → 409
		r = adm.call(t, http.MethodPost, "/v1/access/policy/draft/publish",
			map[string]any{"note": "n", "password": testPassword, "expected_updated_at": "2020-01-01T00:00:00Z"})
		require.Equal(t, 409, r.status, string(r.body))

		r = adm.call(t, http.MethodPost, "/v1/access/policy/draft/publish",
			map[string]any{"note": "desligar financeiro", "password": testPassword, "expected_updated_at": draftUpdatedAt})
		require.Equal(t, 200, r.status, string(r.body))
		st := r.json(t)
		pub := st["published"].(map[string]any)
		require.EqualValues(t, 1, pub["version"])
		require.Equal(t, "desligar financeiro", pub["note"])
		require.Equal(t, "Admin A", pub["published_by_name"])
		require.NotEmpty(t, pub["published_at"])
		require.NotContains(t, st, "draft")

		var audits int
		var diff []byte
		require.NoError(t, e.admin.QueryRow(ctx, `select count(*), max(diff::text)::bytea from audit_log where tenant_id=$1 and action='access.policy_publish'`, tenantA).Scan(&audits, &diff))
		require.Equal(t, 1, audits)
		require.Contains(t, string(diff), "mod.financeiro")
		require.Contains(t, string(diff), "desligar financeiro")
		require.NotContains(t, string(diff), testPassword)

		// um published por tenant, e a versão 1 é imutável (trigger)
		var published int
		require.NoError(t, e.admin.QueryRow(ctx, `select count(*) from access_policy_versions where tenant_id=$1 and status='published'`, tenantA).Scan(&published))
		require.Equal(t, 1, published)
		_, err := e.admin.Exec(ctx, `update access_policy_versions set document='{}' where tenant_id=$1 and version=1`, tenantA)
		require.Error(t, err)

		// sem rascunho → 422
		r = adm.call(t, http.MethodPost, "/v1/access/policy/draft/publish", map[string]any{"note": "x", "password": testPassword})
		require.Equal(t, 422, r.status)
		// rascunho igual ao publicado → 422 (recusa rascunho sem mudança)
		require.Equal(t, 200, adm.call(t, http.MethodPut, "/v1/access/policy/draft", map[string]any{"document": fin}).status)
		r = adm.call(t, http.MethodPost, "/v1/access/policy/draft/publish", map[string]any{"note": "x", "password": testPassword})
		require.Equal(t, 422, r.status, string(r.body))
		require.NotEmpty(t, r.json(t)["errors"])
		require.Equal(t, 204, adm.call(t, http.MethodDelete, "/v1/access/policy/draft", nil).status)
	})

	t.Run("módulo desligado recusa no servidor com module_disabled e outra empresa não é afetada", func(t *testing.T) {
		r := disabledProbe(adm)
		require.Equal(t, 403, r.status, string(r.body))
		require.Equal(t, "module_disabled", r.problemCode(t))
		require.Contains(t, r.json(t)["detail"], access.KeyFinanceiro)
		require.Equal(t, 403, adm.call(t, http.MethodPost, "/v1/ops/financial/invoices", map[string]any{}).status)
		// quem não é admin também recebe a recusa da chave (vale para todos da empresa)
		require.Equal(t, 403, disabledProbe(viewer).status)
		// o resto da empresa segue normal
		require.Equal(t, 200, adm.call(t, http.MethodGet, "/v1/ops/stock", nil).status)
		require.Equal(t, 200, adm.call(t, http.MethodGet, "/v1/vehicles", nil).status)
		// projeção reflete
		me := adm.call(t, http.MethodGet, "/v1/me/access", nil).json(t)
		require.EqualValues(t, 1, me["policy_version"])
		require.False(t, modulesOf(t, me)[access.KeyFinanceiro])
		require.True(t, modulesOf(t, me)[access.KeyServicos])
		// outra empresa: sem política, nada muda
		require.Equal(t, 200, disabledProbe(admB).status)
		meB := admB.call(t, http.MethodGet, "/v1/me/access", nil).json(t)
		require.EqualValues(t, 0, meB["policy_version"])
		// e a empresa B não enxerga o histórico da A
		require.Empty(t, admB.call(t, http.MethodGet, "/v1/access/policy/versions", nil).json(t)["items"])
	})

	publish := func(t *testing.T, doc map[string]any, note string) resp {
		t.Helper()
		cur := adm.call(t, http.MethodGet, "/v1/access/policy", nil).json(t)
		body := map[string]any{"document": doc}
		if d, ok := cur["draft"].(map[string]any); ok {
			body["expected_updated_at"] = d["updated_at"]
		}
		r := adm.call(t, http.MethodPut, "/v1/access/policy/draft", body)
		require.Equal(t, 200, r.status, string(r.body))
		return adm.call(t, http.MethodPost, "/v1/access/policy/draft/publish", map[string]any{"note": note, "password": testPassword})
	}

	t.Run("saídas, IA, robôs, alertas e portais recusam por chave", func(t *testing.T) {
		// token público de uma O.S. (portal externo) com a política ainda vazia no módulo
		var osID string
		r := adm.call(t, http.MethodPost, "/v1/ops/service-orders", map[string]any{"title": "OS portal", "vehicle_id": vehicleA.String(), "estimated_cost": 100})
		require.Equal(t, 201, r.status, string(r.body))
		osID = r.json(t)["id"].(string)
		// o link da oficina é gerado à parte (o token só aparece nessa resposta)
		c := adm.call(t, http.MethodPost, "/v1/ops/service-centers", map[string]any{"name": "Oficina do portal"})
		require.Equal(t, 201, c.status, string(c.body))
		lk := adm.call(t, http.MethodPost, "/v1/ops/service-orders/"+osID+"/workshop-link", map[string]any{"service_center_id": c.json(t)["id"], "send_email": false})
		require.Equal(t, 201, lk.status, string(lk.body))
		token := lk.json(t)["token"].(string)
		require.NotEmpty(t, osID)
		require.NotEmpty(t, token)
		pub := e.do(t, http.MethodGet, "/v1/public/ext/os_external/"+token, nil, nil)
		require.Equal(t, 200, pub.status, string(pub.body))

		doc := map[string]any{"modules": map[string]any{
			access.KeyIAInspecaoVisual: false, access.KeyAlertas: false, access.KeySaidaLaudoPDF: false,
			access.KeySaidaExportar: false, access.KeySaidaPortaisExt: false, access.KeyAutoRobos: false,
			access.KeyIndicadores: false, access.KeyIAConsulta: false,
		}}
		r = publish(t, doc, "desligar várias funções")
		require.Equal(t, 200, r.status, string(r.body))
		require.EqualValues(t, 2, r.json(t)["published"].(map[string]any)["version"])
		// a versão 2 desligou só estas; Financeiro voltou (o documento novo não o cita)
		require.Equal(t, 200, disabledProbe(adm).status)

		expect403 := func(method, path string, body any, key string) {
			t.Helper()
			r := adm.call(t, method, path, body)
			require.Equal(t, 403, r.status, method+" "+path+" "+string(r.body))
			require.Equal(t, "module_disabled", r.problemCode(t))
			require.Contains(t, r.json(t)["detail"], key)
		}
		cid := uuid.NewString()
		// IA visual: análise e listagem de detecções recusam; modelos também
		expect403(http.MethodPost, "/v1/ops/vision/checklists/"+cid+"/analyze", nil, access.KeyIAInspecaoVisual)
		expect403(http.MethodGet, "/v1/ops/vision/checklists/"+cid, nil, access.KeyIAInspecaoVisual)
		expect403(http.MethodPost, "/v1/ops/vision/detections/"+cid+"/review", map[string]any{"decision": "confirm"}, access.KeyIAInspecaoVisual)
		expect403(http.MethodGet, "/v1/ops/ml-models", nil, access.KeyIAInspecaoVisual)
		expect403(http.MethodPost, "/v1/ops/bi/nlq", map[string]any{"question": "x"}, access.KeyIAConsulta)
		// robôs: executar recusa; o cadastro continua visível
		expect403(http.MethodPost, "/v1/ops/robots/"+cid+"/execute", nil, access.KeyAutoRobos)
		require.Equal(t, 200, adm.call(t, http.MethodGet, "/v1/ops/robots", nil).status)
		// alertas
		expect403(http.MethodGet, "/v1/alert-rules?limit=10", nil, access.KeyAlertas)
		expect403(http.MethodPost, "/v1/alerts/"+cid+"/resolve", nil, access.KeyAlertas)
		// listagem de alertas é compartilhada com a Gestão diária (ligada): continua
		require.Equal(t, 200, adm.call(t, http.MethodGet, "/v1/alerts?limit=10", nil).status)
		// reconhecer alerta é da tela Hoje (núcleo): passa pelo portão (404 do handler)
		require.NotEqual(t, 403, adm.call(t, http.MethodPost, "/v1/alerts/"+cid+"/ack", nil).status)
		// BI: abas exclusivas recusam; a de vistorias (compartilhada com a Visão histórica) passa
		expect403(http.MethodPost, "/v1/ops/bi/aggregate", map[string]any{}, access.KeyIndicadores)
		dash := func(id string) resp {
			return adm.call(t, http.MethodPost, "/v1/dashboards/"+id+"/query", map[string]any{
				"from": "2026-01-01", "to": "2026-02-01", "widgets": []string{"x"}})
		}
		rd := dash("00000000-0000-4000-8000-000000000102")
		require.Equal(t, 403, rd.status, string(rd.body))
		require.Equal(t, "module_disabled", rd.problemCode(t))
		require.NotEqual(t, 403, dash("00000000-0000-4000-8000-000000000101").status)
		// saídas
		expect403(http.MethodGet, "/v1/checklists/"+cid+"/pdf", nil, access.KeySaidaLaudoPDF)
		expect403(http.MethodGet, "/v1/export/checklists.csv", nil, access.KeySaidaExportar)
		expect403(http.MethodGet, "/v1/export/checklists.xlsx", nil, access.KeySaidaExportar)
		// portais públicos por token (sem login): recusa com module_disabled
		pub = e.do(t, http.MethodGet, "/v1/public/ext/os_external/"+token, nil, nil)
		require.Equal(t, 403, pub.status, string(pub.body))
		require.Equal(t, "module_disabled", pub.problemCode(t))
		pub = e.do(t, http.MethodPost, "/v1/public/ext/os_external/"+token, map[string]any{}, nil)
		require.Equal(t, 403, pub.status)
		// token inexistente segue 404 (não revela a política)
		require.Equal(t, 404, e.do(t, http.MethodGet, "/v1/public/ext/os_external/token-que-nao-existe", nil, nil).status)
		// criar convite de cotação também recusa (Aquisições ligada, links desligados)
		expect403(http.MethodPost, "/v1/ops/acquisitions/"+cid+"/invites", map[string]any{"supplier_name": "F"}, access.KeySaidaPortaisExt)
		// revogar link continua permitido
		r2 := adm.call(t, http.MethodPost, "/v1/ops/service-orders", map[string]any{"title": "OS revogar", "vehicle_id": vehicleA.String(), "estimated_cost": 1})
		require.Equal(t, 201, r2.status, string(r2.body))
		rev := adm.call(t, http.MethodPost, "/v1/ops/portals/revoke", map[string]any{"kind": "os", "id": r2.json(t)["id"]})
		require.Equal(t, 200, rev.status, string(rev.body))

		// e a empresa B continua com tudo
		require.Equal(t, 200, admB.call(t, http.MethodGet, "/v1/alert-rules?limit=10", nil).status)
		require.Equal(t, 200, admB.call(t, http.MethodGet, "/v1/export/checklists.csv", nil).status)

		// mãe desligada derruba a filha na projeção
		mods := modulesOf(t, adm.call(t, http.MethodGet, "/v1/me/access", nil).json(t))
		require.False(t, mods[access.KeyIAAbrirNC])

		// religar: publicar sem as chaves volta tudo
		r = publish(t, map[string]any{}, "religar tudo")
		require.Equal(t, 200, r.status, string(r.body))
		require.Equal(t, 200, adm.call(t, http.MethodGet, "/v1/alert-rules?limit=10", nil).status)
		require.Equal(t, 200, adm.call(t, http.MethodGet, "/v1/export/checklists.csv", nil).status)
		require.Equal(t, 200, e.do(t, http.MethodGet, "/v1/public/ext/os_external/"+token, nil, nil).status)
		require.NotEqual(t, 403, adm.call(t, http.MethodPost, "/v1/ops/robots/"+cid+"/execute", nil).status)
	})

	t.Run("histórico e restaurar", func(t *testing.T) {
		r := adm.call(t, http.MethodGet, "/v1/access/policy/versions", nil)
		require.Equal(t, 200, r.status)
		items := r.json(t)["items"].([]any)
		require.Len(t, items, 3)
		require.EqualValues(t, 3, items[0].(map[string]any)["version"])
		require.Equal(t, "published", items[0].(map[string]any)["status"])
		require.Equal(t, "superseded", items[2].(map[string]any)["status"])
		require.NotEmpty(t, items[1].(map[string]any)["changes"])

		r = adm.call(t, http.MethodGet, "/v1/access/policy/versions/1", nil)
		require.Equal(t, 200, r.status)
		v1 := r.json(t)
		require.Equal(t, "desligar financeiro", v1["note"])
		require.Equal(t, "Financeiro", v1["changes"].([]any)[0].(map[string]any)["label"])
		require.Equal(t, 404, adm.call(t, http.MethodGet, "/v1/access/policy/versions/99", nil).status)
		require.Equal(t, 404, adm.call(t, http.MethodPost, "/v1/access/policy/versions/99/restore", nil).status)

		// restaurar a versão 1 cria rascunho igual a ela; publicar segue o fluxo normal
		r = adm.call(t, http.MethodPost, "/v1/access/policy/versions/1/restore", nil)
		require.Equal(t, 200, r.status, string(r.body))
		d := r.json(t)["draft"].(map[string]any)
		require.Equal(t, false, d["document"].(map[string]any)["modules"].(map[string]any)[access.KeyFinanceiro])
		require.Equal(t, 200, disabledProbe(adm).status, "restaurar só cria o rascunho")
		var restoreAudits int
		require.NoError(t, e.admin.QueryRow(ctx, `select count(*) from audit_log where tenant_id=$1 and action='access.policy_restore'`, tenantA).Scan(&restoreAudits))
		require.Equal(t, 1, restoreAudits)
		r = adm.call(t, http.MethodPost, "/v1/access/policy/draft/publish", map[string]any{"note": "voltar para v1", "password": testPassword})
		require.Equal(t, 200, r.status, string(r.body))
		require.EqualValues(t, 4, r.json(t)["published"].(map[string]any)["version"])
		require.Equal(t, 403, disabledProbe(adm).status)
	})

	t.Run("sync/reference reflete a publicação com cursor antigo", func(t *testing.T) {
		// cursor do app antes da próxima publicação
		r := adm.call(t, http.MethodGet, "/v1/sync/reference", nil)
		require.Equal(t, 200, r.status)
		ref := r.json(t)
		cursor := ref["cursor"].(string)
		acc := ref["access"].(map[string]any)
		require.EqualValues(t, 4, acc["policy_version"])
		require.False(t, modulesOf(t, acc)[access.KeyFinanceiro])

		r = publish(t, map[string]any{"modules": map[string]any{access.KeyAppVideo: false}}, "sem vídeo no app")
		require.Equal(t, 200, r.status, string(r.body))
		r = adm.call(t, http.MethodGet, "/v1/sync/reference?since="+url.QueryEscape(cursor), nil)
		require.Equal(t, 200, r.status, string(r.body))
		acc = r.json(t)["access"].(map[string]any)
		require.EqualValues(t, 5, acc["policy_version"])
		mods := modulesOf(t, acc)
		require.False(t, mods[access.KeyAppVideo])
		require.True(t, mods[access.KeyFinanceiro])
		// o app (qualquer papel) recebe a mesma projeção
		acc = viewer.call(t, http.MethodGet, "/v1/sync/reference?since="+url.QueryEscape(cursor), nil).json(t)["access"].(map[string]any)
		require.False(t, modulesOf(t, acc)[access.KeyAppVideo])
	})

	t.Run("conta só com SSO confirma com sessão recente", func(t *testing.T) {
		_, err := e.admin.Exec(ctx, `update users set auth = '{}'::jsonb where id = $1`, adminAID)
		require.NoError(t, err)
		require.Equal(t, 200, adm.call(t, http.MethodPut, "/v1/access/policy/draft", map[string]any{"document": fin}).status)

		// sessão com mais de 15 minutos: 401 reauth_required
		keys, err := e.rdb.Keys(ctx, "sess:*").Result()
		require.NoError(t, err)
		require.NotEmpty(t, keys)
		for _, k := range keys {
			raw, err := e.rdb.Get(ctx, k).Bytes()
			require.NoError(t, err)
			var sess map[string]any
			require.NoError(t, json.Unmarshal(raw, &sess))
			if sess["user_id"] != adminAID.String() {
				continue
			}
			sess["created_at"] = time.Now().Add(-time.Hour).UTC().Format(time.RFC3339Nano)
			patched, _ := json.Marshal(sess)
			require.NoError(t, e.rdb.Set(ctx, k, patched, time.Hour).Err())
		}
		r := adm.call(t, http.MethodPost, "/v1/access/policy/draft/publish", map[string]any{"note": "sso antigo"})
		require.Equal(t, 401, r.status, string(r.body))
		require.Equal(t, "reauth_required", r.problemCode(t))

		// sessão iniciada agora: confirma sem senha
		for _, k := range keys {
			raw, _ := e.rdb.Get(ctx, k).Bytes()
			var sess map[string]any
			_ = json.Unmarshal(raw, &sess)
			if sess["user_id"] == adminAID.String() {
				sess["created_at"] = time.Now().UTC().Format(time.RFC3339Nano)
				patched, _ := json.Marshal(sess)
				require.NoError(t, e.rdb.Set(ctx, k, patched, time.Hour).Err())
			}
		}
		r = adm.call(t, http.MethodPost, "/v1/access/policy/draft/publish", map[string]any{"note": "sso recente"})
		require.Equal(t, 200, r.status, string(r.body))
		require.EqualValues(t, 6, r.json(t)["published"].(map[string]any)["version"])
	})

	t.Run("política ilegível: rotas com chave dão 503, núcleo segue", func(t *testing.T) {
		_, err := e.admin.Exec(ctx, `alter table access_policy_versions rename to access_policy_versions_off`)
		require.NoError(t, err)
		defer func() {
			_, rerr := e.admin.Exec(ctx, `alter table access_policy_versions_off rename to access_policy_versions`)
			require.NoError(t, rerr)
		}()
		r := disabledProbe(adm)
		require.Equal(t, 503, r.status, string(r.body))
		require.Equal(t, "policy_unavailable", r.problemCode(t))
		require.Equal(t, 503, adm.call(t, http.MethodGet, "/v1/export/checklists.csv", nil).status)
		// núcleo não depende da política
		require.Equal(t, 200, adm.call(t, http.MethodGet, "/v1/vehicles", nil).status)
		require.Equal(t, 200, adm.call(t, http.MethodGet, "/v1/ops/org", nil).status)
		// sync/reference é núcleo: responde sem o campo access
		r = adm.call(t, http.MethodGet, "/v1/sync/reference", nil)
		require.Equal(t, 200, r.status)
		require.NotContains(t, r.json(t), "access")
	})

	t.Run("access-reset publica política vazia, audita e preserva o rascunho", func(t *testing.T) {
		require.Equal(t, 403, disabledProbe(adm).status, "financeiro desligado pela v6")
		require.Equal(t, 200, adm.call(t, http.MethodPut, "/v1/access/policy/draft", map[string]any{"document": map[string]any{"modules": map[string]any{access.KeyAlertas: false}}}).status)

		id, version, err := access.ResetTenant(ctx, e.admin, "acc-a")
		require.NoError(t, err)
		require.Equal(t, tenantA, id)
		require.Equal(t, 8, version, "v6 publicada + rascunho v7 renumerado para depois")
		require.Equal(t, 200, disabledProbe(adm).status)
		me := adm.call(t, http.MethodGet, "/v1/me/access", nil).json(t)
		require.EqualValues(t, 8, me["policy_version"])
		for k, on := range modulesOf(t, me) {
			require.True(t, on, k)
		}
		st := adm.call(t, http.MethodGet, "/v1/access/policy", nil).json(t)
		require.NotNil(t, st["draft"], "rascunho preservado")
		var audits int
		require.NoError(t, e.admin.QueryRow(ctx, `select count(*) from audit_log where tenant_id=$1 and action='access.policy_reset'`, tenantA).Scan(&audits))
		require.Equal(t, 1, audits)
		// uuid também vale; tenant inexistente falha
		_, _, err = access.ResetTenant(ctx, e.admin, tenantB.String())
		require.NoError(t, err)
		_, _, err = access.ResetTenant(ctx, e.admin, "nao-existe")
		require.Error(t, err)
	})
}
