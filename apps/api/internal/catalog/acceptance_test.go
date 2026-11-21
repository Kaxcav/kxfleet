package catalog_test

// Testes de aceite da Etapa 4 (catalog) — testcontainers Postgres 17 + Redis
// 7, servidor httptest montado por identity.NewMux(svc, catalog.NewAPI(...)),
// o mesmo construtor do main. Sem Docker saudável, todos pulam.
//
// Os 7 testes nomeados na spec (Parte 9, ETAPA 4):
//   TestPlateValidation, TestTemplateLifecycle, TestReferenceDelta,
//   TestInviteExistingEmail, TestBlockEmitsEvent, TestBrandingContrast,
//   TestAuthzMatrixCatalog.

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
	"github.com/pressly/goose/v3"
	"github.com/redis/go-redis/v9"
	"github.com/stretchr/testify/require"
	"github.com/testcontainers/testcontainers-go"
	tcpostgres "github.com/testcontainers/testcontainers-go/modules/postgres"
	"github.com/testcontainers/testcontainers-go/wait"

	kxdb "kxfleet/api/db"
	"kxfleet/api/internal/catalog"
	"kxfleet/api/internal/checklist"
	"kxfleet/api/internal/identity"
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
	// chave de campo fixa de 32 bytes (só para testes)
	testFieldKeyB64 = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY="
)

// ---- harness ------------------------------------------------------------

type sentMail struct{ to, subject, html string }

// fakeMailQueue captura os e-mails enfileirados (Etapa 6: identity/catalog
// não enviam mais direto — enfileiram na tx do fato).
type fakeMailQueue struct {
	mu    sync.Mutex
	mails []sentMail
}

func (f *fakeMailQueue) EnqueueEmail(ctx context.Context, tx pgx.Tx, _ uuid.UUID, userID uuid.UUID, subject, html string) error {
	var to string
	if err := tx.QueryRow(ctx, "select email from users where id = $1", userID).Scan(&to); err != nil {
		return err
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	f.mails = append(f.mails, sentMail{to: to, subject: subject, html: html})
	return nil
}

func (f *fakeMailQueue) lastTo(to string) (sentMail, bool) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for i := len(f.mails) - 1; i >= 0; i-- {
		if f.mails[i].to == to {
			return f.mails[i], true
		}
	}
	return sentMail{}, false
}

type testEnv struct {
	admin   *pgx.Conn
	pools   *db.Pools
	server  *httptest.Server
	mailer  *fakeMailQueue
	baseURL string
	rdb     *redis.Client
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
	idSvc := identity.NewService(identity.Deps{
		Pools:     pools,
		Redis:     rdb,
		Sessions:  auth.NewSessionStore(rdb, testSessionSecret),
		JWT:       signer,
		MailQueue: mailer,
		Cfg:       identity.Config{WebOrigin: testWebOrigin, DemoMode: true},
	})
	s3Client := kxs3.New(kxs3.Config{
		Endpoint:  "http://localhost:9000", // presign é local; sem rede
		Bucket:    "kxfleet-test",
		AccessKey: "test",
		SecretKey: "test-secret",
	})
	catSvc := catalog.NewService(catalog.Deps{
		Pools:     pools,
		MailQueue: mailer,
		Sessions:  idSvc,
		S3:        s3Client,
		FieldKey:  mustDecodeKey(t),
		Cfg:       catalog.Config{WebOrigin: testWebOrigin, DemoMode: true},
	})
	clSvc := checklist.NewService(checklist.Deps{
		Pools:           pools,
		S3:              s3Client,
		FieldKey:        mustDecodeKey(t),
		FieldKeyVersion: "k1",
	})
	mux, err := identity.NewMux(idSvc, identity.MuxDeps{
		Catalog:   catalog.NewAPI(catSvc),
		Checklist: checklist.NewAPI(clSvc),
	})
	require.NoError(t, err)
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)

	return &testEnv{admin: admin, pools: pools, server: server, mailer: mailer, baseURL: server.URL, rdb: rdb}
}

func mustDecodeKey(t *testing.T) []byte {
	t.Helper()
	key, err := base64.StdEncoding.DecodeString(testFieldKeyB64)
	require.NoError(t, err)
	require.Len(t, key, 32)
	return key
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
	partnerID    uuid.UUID
	tenantA      uuid.UUID
	tenantB      uuid.UUID
	unitA        uuid.UUID
	ncCatID      uuid.UUID
	admin        fxUser // tenant_admin do tenant A
	viewer       fxUser // viewer do tenant A
	inspector    fxUser // inspector do tenant A
	manager      fxUser // manager do tenant A
	partnerAdmin fxUser // partner_admin do parceiro (2 tenants)
	outsider     fxUser // tenant_admin do tenant B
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

func seedFixture(t *testing.T, env *testEnv) fixture {
	t.Helper()
	ctx := context.Background()
	var fx fixture

	require.NoError(t, env.admin.QueryRow(ctx,
		`insert into partners (slug, name) values ('p1', 'Parceiro 1') returning id`).Scan(&fx.partnerID))
	require.NoError(t, env.admin.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-a', 'Tenant A') returning id`, fx.partnerID).Scan(&fx.tenantA))
	require.NoError(t, env.admin.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-b', 'Tenant B') returning id`, fx.partnerID).Scan(&fx.tenantB))
	require.NoError(t, env.admin.QueryRow(ctx,
		`insert into units (tenant_id, code, name) values ($1, 'UND-01', 'Unidade 1') returning id`, fx.tenantA).Scan(&fx.unitA))
	require.NoError(t, env.admin.QueryRow(ctx,
		`insert into nc_categories (tenant_id, code, label, "group") values ($1, 'FREIOS', 'Freios', 'seguranca') returning id`, fx.tenantA).Scan(&fx.ncCatID))
	_, err := env.admin.Exec(ctx,
		`insert into tenant_data_version (tenant_id, version) values ($1, 1), ($2, 1)`, fx.tenantA, fx.tenantB)
	require.NoError(t, err)

	fx.admin = createUser(t, env, "admin@tenant-a.com", "Admin A")
	addMembership(t, env, fx.admin.id, "tenant", fx.tenantA, &fx.tenantA, "tenant_admin")
	fx.viewer = createUser(t, env, "viewer@tenant-a.com", "Viewer A")
	addMembership(t, env, fx.viewer.id, "tenant", fx.tenantA, &fx.tenantA, "viewer")
	fx.inspector = createUser(t, env, "inspector@tenant-a.com", "Inspector A")
	addMembership(t, env, fx.inspector.id, "tenant", fx.tenantA, &fx.tenantA, "inspector")
	fx.manager = createUser(t, env, "manager@tenant-a.com", "Manager A")
	addMembership(t, env, fx.manager.id, "tenant", fx.tenantA, &fx.tenantA, "manager")
	fx.partnerAdmin = createUser(t, env, "admin@parceiro.com", "Admin Parceiro")
	addMembership(t, env, fx.partnerAdmin.id, "partner", fx.partnerID, nil, "partner_admin")
	fx.outsider = createUser(t, env, "admin@tenant-b.com", "Admin B")
	addMembership(t, env, fx.outsider.id, "tenant", fx.tenantB, &fx.tenantB, "tenant_admin")

	return fx
}

// createVehicleViaAPI cria um veículo como o usuário dono do cookie.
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

// ---- helpers HTTP --------------------------------------------------------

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
		b, err := json.Marshal(body)
		require.NoError(t, err)
		rdr = bytes.NewReader(b)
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

func loginWeb(t *testing.T, env *testEnv, email string) (string, string) {
	t.Helper()
	r := doReq(t, env, http.MethodPost, "/v1/auth/login",
		map[string]any{"email": email, "password": testPassword}, nil)
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var lr struct {
		CsrfToken *string `json:"csrf_token"`
	}
	require.NoError(t, json.Unmarshal(r.body, &lr))
	require.NotNil(t, lr.CsrfToken)
	return cookieValue(t, r, "kx_session"), *lr.CsrfToken
}

// resetLoginLimits zera os contadores de tentativa de login (5 por minuto por endereço) para
// testes que precisam entrar várias vezes seguidas.
func resetLoginLimits(t *testing.T, env *testEnv) {
	t.Helper()
	ctx := context.Background()
	keys, err := env.rdb.Keys(ctx, "rl:login:*").Result()
	require.NoError(t, err)
	if len(keys) > 0 {
		require.NoError(t, env.rdb.Del(ctx, keys...).Err())
	}
}

func webHdrs(cookie, csrf string) map[string]string {
	return map[string]string{"Cookie": "kx_session=" + cookie, "X-CSRF-Token": csrf}
}

// ---- os 7 aceites ---------------------------------------------------------

// TestPlateValidation — placa Mercosul: "abc1d23" é normalizada para
// "ABC1D23" (201); "ABC123" (padrão antigo) → 400 validation_failed com o
// campo plate (Parte 6.3 + aceite Etapa 4).
func TestPlateValidation(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	cookie, csrf := loginWeb(t, env, fx.admin.email)

	r := doReq(t, env, http.MethodPost, "/v1/vehicles",
		map[string]any{"plate": "abc1d23", "kind": "truck", "unit_id": fx.unitA.String()},
		webHdrs(cookie, csrf))
	require.Equal(t, http.StatusCreated, r.status, string(r.body))
	var created struct {
		Plate  string `json:"plate"`
		QrCode string `json:"qr_code"`
	}
	require.NoError(t, json.Unmarshal(r.body, &created))
	require.Equal(t, "ABC1D23", created.Plate, "placa deve ser normalizada em maiúsculas")
	require.NotEmpty(t, created.QrCode, "qr_code é gerado pelo banco")

	r = doReq(t, env, http.MethodPost, "/v1/vehicles",
		map[string]any{"plate": "ABC123", "kind": "truck"},
		webHdrs(cookie, csrf))
	require.Equal(t, http.StatusBadRequest, r.status, string(r.body))
	var prob struct {
		Type   string `json:"type"`
		Errors []struct {
			Field string `json:"field"`
		} `json:"errors"`
	}
	require.NoError(t, json.Unmarshal(r.body, &prob))
	require.Equal(t, "urn:kxfleet:validation_failed", prob.Type)
	require.NotEmpty(t, prob.Errors)
	require.Equal(t, "plate", prob.Errors[0].Field)

	// placa duplicada no tenant → 409
	r = doReq(t, env, http.MethodPost, "/v1/vehicles",
		map[string]any{"plate": "ABC1D23", "kind": "van"},
		webHdrs(cookie, csrf))
	require.Equal(t, http.StatusConflict, r.status, string(r.body))
}

// TestTemplateLifecycle — máquina de estados da Parte 3.3: draft única,
// schema editado via PATCH, publish valida nc_category_code, supersede a
// anterior e atualiza current_version.
func TestTemplateLifecycle(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()
	cookie, csrf := loginWeb(t, env, fx.admin.email)

	// cria o template (current_version 0)
	r := doReq(t, env, http.MethodPost, "/v1/templates",
		map[string]any{"name": "Pré-viagem", "kind": "pre_trip"}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusCreated, r.status, string(r.body))
	var tmpl struct {
		ID             uuid.UUID `json:"id"`
		CurrentVersion int       `json:"current_version"`
	}
	require.NoError(t, json.Unmarshal(r.body, &tmpl))
	require.Equal(t, 0, tmpl.CurrentVersion)

	// v1 draft com schema vazio
	r = doReq(t, env, http.MethodPost, "/v1/templates/"+tmpl.ID.String()+"/versions", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusCreated, r.status, string(r.body))
	var v1 struct {
		Version int    `json:"version"`
		Status  string `json:"status"`
	}
	require.NoError(t, json.Unmarshal(r.body, &v1))
	require.Equal(t, 1, v1.Version)
	require.Equal(t, "draft", v1.Status)

	// publicar draft vazia → 400 (sections obrigatório)
	r = doReq(t, env, http.MethodPost,
		fmt.Sprintf("/v1/templates/%s/versions/1/publish", tmpl.ID), nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusBadRequest, r.status, string(r.body))

	// schema com nc_category inexistente: o rascunho salva (pendência a resolver) e
	// a recusa acontece ao publicar, no campo certo
	badSchema := map[string]any{"sections": []any{map[string]any{
		"code": "cabine", "label": "Cabine",
		"items": []any{map[string]any{
			"code": "freio", "label": "Freio de serviço", "type": "ok_nok",
			"severity": "critical", "nc_category_code": "NAO_EXISTE",
		}},
	}}}
	r = doReq(t, env, http.MethodPatch,
		fmt.Sprintf("/v1/templates/%s/versions/1", tmpl.ID), badSchema, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	r = doReq(t, env, http.MethodPost,
		fmt.Sprintf("/v1/templates/%s/versions/1/publish", tmpl.ID), nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusBadRequest, r.status, string(r.body))
	require.Contains(t, string(r.body), "nc_category_code")

	// schema válido → 200
	goodSchema := map[string]any{"sections": []any{map[string]any{
		"code": "cabine", "label": "Cabine",
		"items": []any{map[string]any{
			"code": "freio", "label": "Freio de serviço", "type": "ok_nok",
			"severity": "critical", "nc_category_code": "FREIOS",
		}},
	}}}
	r = doReq(t, env, http.MethodPatch,
		fmt.Sprintf("/v1/templates/%s/versions/1", tmpl.ID), goodSchema, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))

	// publish v1 → published, current_version 1
	r = doReq(t, env, http.MethodPost,
		fmt.Sprintf("/v1/templates/%s/versions/1/publish", tmpl.ID), nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var pub1 struct {
		Status      string    `json:"status"`
		PublishedBy uuid.UUID `json:"published_by"`
	}
	require.NoError(t, json.Unmarshal(r.body, &pub1))
	require.Equal(t, "published", pub1.Status)
	require.Equal(t, fx.admin.id, pub1.PublishedBy)

	// publish de novo (não é mais draft) → 409
	r = doReq(t, env, http.MethodPost,
		fmt.Sprintf("/v1/templates/%s/versions/1/publish", tmpl.ID), nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusConflict, r.status, string(r.body))

	// v2 draft copia o schema da published
	r = doReq(t, env, http.MethodPost, "/v1/templates/"+tmpl.ID.String()+"/versions", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusCreated, r.status, string(r.body))
	var v2 struct {
		Version int            `json:"version"`
		Status  string         `json:"status"`
		Schema  map[string]any `json:"schema"`
	}
	require.NoError(t, json.Unmarshal(r.body, &v2))
	require.Equal(t, 2, v2.Version)
	require.Equal(t, "draft", v2.Status)
	require.Contains(t, string(r.body), "cabine", "v2 deve copiar o schema da published")

	// segunda draft concorrente → 409
	r = doReq(t, env, http.MethodPost, "/v1/templates/"+tmpl.ID.String()+"/versions", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusConflict, r.status, string(r.body))

	// publica v2 → v1 superseded, current_version 2
	r = doReq(t, env, http.MethodPost,
		fmt.Sprintf("/v1/templates/%s/versions/2/publish", tmpl.ID), nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var cur struct {
		Status         string `json:"status"`
		CurrentVersion int    `json:"current_version"`
	}
	require.NoError(t, env.admin.QueryRow(ctx,
		`select status, current_version from checklist_templates where id = $1`, tmpl.ID).Scan(&cur.Status, &cur.CurrentVersion))
	require.Equal(t, 2, cur.CurrentVersion)
	var v1Status string
	require.NoError(t, env.admin.QueryRow(ctx,
		`select status from checklist_template_versions where template_id = $1 and version = 1`, tmpl.ID).Scan(&v1Status))
	require.Equal(t, "superseded", v1Status, "v1 deve virar superseded ao publicar v2")

	// publish revalida nc_category mesmo quando o schema foi alterado por
	// fora do PATCH (defesa em profundidade — aceite: nc inexistente → 400)
	_, err := env.admin.Exec(ctx,
		`insert into checklist_template_versions (tenant_id, template_id, version, status, schema)
		 values ($1, $2, 3, 'draft', '{"sections":[{"code":"s","label":"S","items":[{"code":"i","label":"I","type":"ok_nok","nc_category_code":"APAGADA"}]}]}'::jsonb)`,
		fx.tenantA, tmpl.ID)
	require.NoError(t, err)
	r = doReq(t, env, http.MethodPost,
		fmt.Sprintf("/v1/templates/%s/versions/3/publish", tmpl.ID), nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusBadRequest, r.status, string(r.body))
	require.Contains(t, string(r.body), "nc_category_code")

	// publicação aparece na trilha e no log de eventos
	var cnt int
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from events where type = 'template.published' and aggregate_id = $1`, tmpl.ID).Scan(&cnt))
	require.Equal(t, 2, cnt, "dois publish → dois eventos template.published")
}

// TestReferenceDelta — /sync/reference sem since traz tudo; com since traz
// só o alterado; cursor = max(updated_at) do delta.
// TestTemplateRename: renomear troca só o nome (mesmo id e versão), segue a regra de nome da
// criação e fica na trilha de auditoria.
func TestTemplateRename(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()
	cookie, csrf := loginWeb(t, env, fx.admin.email)

	r := doReq(t, env, http.MethodPost, "/v1/templates",
		map[string]any{"name": "Pré-viagem", "kind": "pre_trip"}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusCreated, r.status, string(r.body))
	var tmpl struct {
		ID   uuid.UUID `json:"id"`
		Name string    `json:"name"`
	}
	require.NoError(t, json.Unmarshal(r.body, &tmpl))
	path := "/v1/templates/" + tmpl.ID.String()

	r = doReq(t, env, http.MethodPatch, path, map[string]any{"name": "  Saída do pátio  "}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var renamed struct {
		ID   uuid.UUID `json:"id"`
		Name string    `json:"name"`
	}
	require.NoError(t, json.Unmarshal(r.body, &renamed))
	require.Equal(t, tmpl.ID, renamed.ID)
	require.Equal(t, "Saída do pátio", renamed.Name)

	r = doReq(t, env, http.MethodPatch, path, map[string]any{"name": "   "}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusBadRequest, r.status, string(r.body))
	r = doReq(t, env, http.MethodPatch, path, map[string]any{"name": fmt.Sprintf("%0121d", 0)}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusBadRequest, r.status, string(r.body))
	r = doReq(t, env, http.MethodPatch, "/v1/templates/"+uuid.NewString(), map[string]any{"name": "Outro"}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusNotFound, r.status, string(r.body))

	var audits int
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from audit_log where action = 'catalog.template_rename' and target_id = $1`, tmpl.ID).Scan(&audits))
	require.Equal(t, 1, audits)
}

func TestReferenceDelta(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	cookie, _ := loginWeb(t, env, fx.admin.email)

	// carga inicial: unit + categoria do fixture
	r := doReq(t, env, http.MethodGet, "/v1/sync/reference", nil,
		map[string]string{"Cookie": "kx_session=" + cookie})
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	type delta struct {
		Cursor string `json:"cursor"`
		Units  []struct {
			ID uuid.UUID `json:"id"`
		} `json:"units"`
		Vehicles []struct {
			ID uuid.UUID `json:"id"`
		} `json:"vehicles"`
		NcCategories []struct {
			Code string `json:"code"`
		} `json:"nc_categories"`
		Templates []any `json:"templates"`
	}
	var full delta
	require.NoError(t, json.Unmarshal(r.body, &full))
	require.NotEmpty(t, full.Cursor)
	require.Len(t, full.Units, 1)
	require.Equal(t, fx.unitA, full.Units[0].ID)
	require.Len(t, full.NcCategories, 1)
	require.Equal(t, "FREIOS", full.NcCategories[0].Code)
	cursor1, err := time.Parse(time.RFC3339Nano, full.Cursor)
	require.NoError(t, err)

	// delta vazio imediatamente depois: nada mudou
	r = doReq(t, env, http.MethodGet, "/v1/sync/reference?since="+url.QueryEscape(full.Cursor), nil,
		map[string]string{"Cookie": "kx_session=" + cookie})
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var empty delta
	require.NoError(t, json.Unmarshal(r.body, &empty))
	require.Empty(t, empty.Units)
	require.Empty(t, empty.Vehicles)
	require.Empty(t, empty.NcCategories)

	// alteração: novo veículo via API → aparece no delta seguinte
	cookie2, csrf2 := loginWeb(t, env, fx.admin.email)
	vID := createVehicleViaAPI(t, env, cookie2, csrf2, "DEF2G34", fx.unitA)

	r = doReq(t, env, http.MethodGet, "/v1/sync/reference?since="+url.QueryEscape(full.Cursor), nil,
		map[string]string{"Cookie": "kx_session=" + cookie})
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var d2 delta
	require.NoError(t, json.Unmarshal(r.body, &d2))
	require.Len(t, d2.Vehicles, 1, "só o veículo alterado deve vir no delta")
	require.Equal(t, vID, d2.Vehicles[0].ID.String())
	require.Empty(t, d2.Units, "unidade não mudou")
	cursor2, err := time.Parse(time.RFC3339Nano, d2.Cursor)
	require.NoError(t, err)
	require.True(t, cursor2.After(cursor1), "cursor deve avançar: %s → %s", cursor1, cursor2)

	// since inválido → 400 com o campo
	r = doReq(t, env, http.MethodGet, "/v1/sync/reference?since=nao-e-data", nil,
		map[string]string{"Cookie": "kx_session=" + cookie})
	require.Equal(t, http.StatusBadRequest, r.status, string(r.body))
	require.Contains(t, string(r.body), "since")
}

// TestInviteExistingEmail — convidar e-mail já cadastrado só cria a
// membership (sem duplicar users, sem e-mail); e-mail novo cria users +
// auth_token(invite) e dispara o e-mail com o link /convite/.
func TestInviteExistingEmail(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()
	cookie, csrf := loginWeb(t, env, fx.admin.email)

	// e-mail existente: viewer vira manager da unidade
	r := doReq(t, env, http.MethodPost, "/v1/users",
		map[string]any{
			"email":       fx.viewer.email,
			"memberships": []any{map[string]any{"scope_type": "unit", "scope_id": fx.unitA.String(), "role": "manager"}},
		}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusAccepted, r.status, string(r.body))
	var inv struct {
		ExistingUser bool `json:"existing_user"`
		Invited      bool `json:"invited"`
	}
	require.NoError(t, json.Unmarshal(r.body, &inv))
	require.True(t, inv.ExistingUser)
	require.False(t, inv.Invited)

	var cnt int
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from users where email = $1`, fx.viewer.email).Scan(&cnt))
	require.Equal(t, 1, cnt, "convite de e-mail existente não pode duplicar users")
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from memberships where user_id = $1 and scope_type = 'unit' and scope_id = $2 and role = 'manager'`,
		fx.viewer.id, fx.unitA).Scan(&cnt))
	require.Equal(t, 1, cnt, "membership de unidade deve ter sido criada")
	_, ok := env.mailer.lastTo(fx.viewer.email)
	require.False(t, ok, "e-mail existente não recebe convite")

	// e-mail novo: cria users + auth_token invite e envia o link
	r = doReq(t, env, http.MethodPost, "/v1/users",
		map[string]any{
			"email":       "novo@tenant-a.com",
			"name":        "Novo Motorista",
			"memberships": []any{map[string]any{"scope_type": "tenant", "scope_id": fx.tenantA.String(), "role": "driver"}},
		}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusAccepted, r.status, string(r.body))
	require.NoError(t, json.Unmarshal(r.body, &inv))
	require.False(t, inv.ExistingUser)
	require.True(t, inv.Invited)

	var newID uuid.UUID
	require.NoError(t, env.admin.QueryRow(ctx,
		`select id from users where email = 'novo@tenant-a.com'`).Scan(&newID))
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from auth_tokens where user_id = $1 and kind = 'invite'`, newID).Scan(&cnt))
	require.Equal(t, 1, cnt, "auth_token invite deve existir")
	mail, ok := env.mailer.lastTo("novo@tenant-a.com")
	require.True(t, ok, "convite deve ser enviado")
	require.Contains(t, mail.html, "/convite/", "link do convite no sitemap (3.1)")

	// scope unit inexistente → 400
	r = doReq(t, env, http.MethodPost, "/v1/users",
		map[string]any{
			"email":       "outro@tenant-a.com",
			"memberships": []any{map[string]any{"scope_type": "unit", "scope_id": uuid.NewString(), "role": "viewer"}},
		}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusBadRequest, r.status, string(r.body))
}

// TestBlockEmitsEvent — block grava events(vehicle.blocked) + audit na mesma
// transação; repetição é 200 idempotente sem novo evento; unblock emite
// vehicle.unblocked e reativa.
func TestBlockEmitsEvent(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()
	cookie, csrf := loginWeb(t, env, fx.admin.email)
	vID := createVehicleViaAPI(t, env, cookie, csrf, "GHI3J45", fx.unitA)

	// block
	r := doReq(t, env, http.MethodPost, "/v1/vehicles/"+vID+"/block",
		map[string]any{"reason": "freio no limite"}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var v struct {
		Status string `json:"status"`
	}
	require.NoError(t, json.Unmarshal(r.body, &v))
	require.Equal(t, "blocked", v.Status)

	var cnt int
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from events where type = 'vehicle.blocked' and aggregate_id = $1`, vID).Scan(&cnt))
	require.Equal(t, 1, cnt, "block deve inserir a linha em events")
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from audit_log where action = 'catalog.vehicle_block' and target_id = $1`, vID).Scan(&cnt))
	require.Equal(t, 1, cnt, "block deve auditar")

	// block de novo → 200 idempotente, sem novo evento nem nova auditoria
	r = doReq(t, env, http.MethodPost, "/v1/vehicles/"+vID+"/block",
		map[string]any{"reason": "outra"}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from events where type = 'vehicle.blocked' and aggregate_id = $1`, vID).Scan(&cnt))
	require.Equal(t, 1, cnt, "block repetido não emite evento novo")

	// PATCH para active enquanto blocked → 409 (só /unblock sai de blocked)
	r = doReq(t, env, http.MethodPatch, "/v1/vehicles/"+vID,
		map[string]any{"status": "active"}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusConflict, r.status, string(r.body))

	// unblock → active + evento
	r = doReq(t, env, http.MethodPost, "/v1/vehicles/"+vID+"/unblock", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	require.NoError(t, json.Unmarshal(r.body, &v))
	require.Equal(t, "active", v.Status)
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from events where type = 'vehicle.unblocked' and aggregate_id = $1`, vID).Scan(&cnt))
	require.Equal(t, 1, cnt)
}

// TestBrandingContrast — primária sem contraste ≥ 4.5:1 com nenhum dos dois
// foregrounds (branco/tinta) → 400 com o campo; âmbar default passa. Vale
// para PATCH /tenant e POST /tenants (Parte 4.2).
func TestBrandingContrast(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	cookie, csrf := loginWeb(t, env, fx.admin.email)

	r := doReq(t, env, http.MethodPatch, "/v1/tenant",
		map[string]any{"branding": map[string]any{"primary_oklch": "oklch(0.58 0 0)"}}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusBadRequest, r.status, string(r.body))
	require.Contains(t, string(r.body), "branding.primary_oklch")

	r = doReq(t, env, http.MethodPatch, "/v1/tenant",
		map[string]any{"branding": map[string]any{"primary_oklch": "oklch(0.666 0.179 58)"}}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))

	// POST /tenants (partner_admin) aplica a mesma regra
	paCookie, paCSRF := loginWeb(t, env, fx.partnerAdmin.email)
	r = doReq(t, env, http.MethodPost, "/v1/tenants",
		map[string]any{"slug": "tenant-c", "name": "Tenant C",
			"branding": map[string]any{"primary_oklch": "oklch(0.58 0 0)"}}, webHdrs(paCookie, paCSRF))
	require.Equal(t, http.StatusBadRequest, r.status, string(r.body))

	r = doReq(t, env, http.MethodPost, "/v1/tenants",
		map[string]any{"slug": "tenant-c", "name": "Tenant C"}, webHdrs(paCookie, paCSRF))
	require.Equal(t, http.StatusCreated, r.status, string(r.body))
	var nt struct {
		ID uuid.UUID `json:"id"`
	}
	require.NoError(t, json.Unmarshal(r.body, &nt))
	var cnt int
	require.NoError(t, env.admin.QueryRow(context.Background(),
		`select count(*) from tenant_data_version where tenant_id = $1`, nt.ID).Scan(&cnt))
	require.Equal(t, 1, cnt, "CreateTenant deve criar tenant_data_version")

	// slug duplicado → 409
	r = doReq(t, env, http.MethodPost, "/v1/tenants",
		map[string]any{"slug": "tenant-c", "name": "Outro"}, webHdrs(paCookie, paCSRF))
	require.Equal(t, http.StatusConflict, r.status, string(r.body))
}

// TestTenantSenderNameIsSavedClean — o nome do remetente dos e-mails
// (Configurações > Notificações) é gravado e devolvido; o que quebraria o
// cabeçalho do e-mail (quebra de linha, < >, aspas, arroba) sai já ao salvar.
func TestTenantSenderNameIsSavedClean(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	cookie, csrf := loginWeb(t, env, fx.admin.email)

	r := doReq(t, env, http.MethodPatch, "/v1/tenant",
		map[string]any{"settings": map[string]any{"notification_sender_name": "Frota  Aurora" + string([]byte{13, 10}) + "Bcc: <x@y.z>"}}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var got struct {
		Settings struct {
			Name string `json:"notification_sender_name"`
		} `json:"settings"`
	}
	require.NoError(t, json.Unmarshal(r.body, &got))
	require.Equal(t, "Frota Aurora Bcc xy.z", got.Settings.Name)

	r = doReq(t, env, http.MethodGet, "/v1/tenant", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	require.NoError(t, json.Unmarshal(r.body, &got))
	require.Equal(t, "Frota Aurora Bcc xy.z", got.Settings.Name)
}

// TestAuthzMatrixCatalog — matriz papel×rota da Parte 6.2 nas rotas da
// etapa: sem credencial → 401; inspector não cria veículo (403); manager
// bloqueia (200) e inspector não (403); viewer não cria unidade (403);
// tenant B não vê veículo do A (404).
func TestAuthzMatrixCatalog(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	adminCookie, adminCSRF := loginWeb(t, env, fx.admin.email)
	vID := createVehicleViaAPI(t, env, adminCookie, adminCSRF, "JKL4M56", fx.unitA)

	// sem credencial → 401
	r := doReq(t, env, http.MethodGet, "/v1/vehicles", nil, nil)
	require.Equal(t, http.StatusUnauthorized, r.status, string(r.body))

	// inspector: lê (200) mas não cria veículo (403)
	inspCookie, inspCSRF := loginWeb(t, env, fx.inspector.email)
	r = doReq(t, env, http.MethodGet, "/v1/vehicles", nil,
		map[string]string{"Cookie": "kx_session=" + inspCookie})
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	r = doReq(t, env, http.MethodPost, "/v1/vehicles",
		map[string]any{"plate": "MNO5N78", "kind": "van"}, webHdrs(inspCookie, inspCSRF))
	require.Equal(t, http.StatusForbidden, r.status, string(r.body))

	// manager bloqueia (200); inspector não bloqueia (403)
	mgrCookie, mgrCSRF := loginWeb(t, env, fx.manager.email)
	r = doReq(t, env, http.MethodPost, "/v1/vehicles/"+vID+"/block", nil, webHdrs(mgrCookie, mgrCSRF))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	r = doReq(t, env, http.MethodPost, "/v1/vehicles/"+vID+"/unblock", nil, webHdrs(inspCookie, inspCSRF))
	require.Equal(t, http.StatusForbidden, r.status, string(r.body))

	// viewer: lê unidades (200), não cria (403)
	vwCookie, vwCSRF := loginWeb(t, env, fx.viewer.email)
	r = doReq(t, env, http.MethodGet, "/v1/units", nil,
		map[string]string{"Cookie": "kx_session=" + vwCookie})
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	r = doReq(t, env, http.MethodPost, "/v1/units",
		map[string]any{"code": "UND-02", "name": "Unidade 2"}, webHdrs(vwCookie, vwCSRF))
	require.Equal(t, http.StatusForbidden, r.status, string(r.body))

	// tenant B: lista vazia e veículo do tenant A → 404
	outCookie, _ := loginWeb(t, env, fx.outsider.email)
	r = doReq(t, env, http.MethodGet, "/v1/vehicles", nil,
		map[string]string{"Cookie": "kx_session=" + outCookie})
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	require.NotContains(t, string(r.body), vID)
	r = doReq(t, env, http.MethodGet, "/v1/vehicles/"+vID, nil,
		map[string]string{"Cookie": "kx_session=" + outCookie})
	require.Equal(t, http.StatusNotFound, r.status, string(r.body))

	// QR do veículo do tenant A: tenant B → 404; tenant A → 200
	var qr string
	require.NoError(t, env.admin.QueryRow(context.Background(),
		`select qr_code from vehicles where id = $1`, vID).Scan(&qr))
	r = doReq(t, env, http.MethodGet, "/v1/vehicles/qr/"+qr, nil,
		map[string]string{"Cookie": "kx_session=" + outCookie})
	require.Equal(t, http.StatusNotFound, r.status, string(r.body))
	r = doReq(t, env, http.MethodGet, "/v1/vehicles/qr/"+qr, nil,
		map[string]string{"Cookie": "kx_session=" + inspCookie})
	require.Equal(t, http.StatusOK, r.status, string(r.body))
}
