package identity_test

// Testes de aceite da Etapa 3 (identity) — testcontainers Postgres 17 + Redis 7,
// servidor httptest montado por identity.NewMux (o mesmo construtor do main).
// Sem Docker saudável, todos pulam (testcontainers.SkipIfProviderIsNotHealthy).
//
// Os 7 testes nomeados na spec (Parte 9, ETAPA 3):
//   TestLoginWebCSRF, TestLoginMobileDevice, TestRefreshRotationReuse,
//   TestBootstrapScopes, TestForgotResetInvite, TestAuthzMatrixIdentity,
//   TestRateLimitLogin.

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/netip"
	"net/http/httptest"
	"net/url"
	"regexp"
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
	"kxfleet/api/internal/identity"
	"kxfleet/api/internal/platform/auth"
	"kxfleet/api/internal/platform/db"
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
)

// ---- harness ------------------------------------------------------------

type sentMail struct{ to, subject, html string }

// fakeMailQueue captura os e-mails enfileirados (Etapa 6: identity/catalog
// não enviam mais direto — enfileiram na tx do fato). O destinatário é
// resolvido pelo user_id na própria tx, como o drenador faria.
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
}

func newTestEnv(t *testing.T) *testEnv { return newTestEnvWith(t, nil) }

// newTestEnvWith permite ajustar a identity.Config (ex.: proxies confiáveis).
func newTestEnvWith(t *testing.T, mod func(*identity.Config)) *testEnv {
	t.Helper()
	testcontainers.SkipIfProviderIsNotHealthy(t)
	ctx := context.Background()

	// Postgres 17 + migrations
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

	// Redis 7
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

	// pools como kxfleet_api / kxfleet_worker (RLS real)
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
	fieldKey := make([]byte, 32)
	for i := range fieldKey {
		fieldKey[i] = byte(i + 1)
	}
	idCfg := identity.Config{WebOrigin: testWebOrigin, DemoMode: true}
	if mod != nil {
		mod(&idCfg)
	}
	svc := identity.NewService(identity.Deps{
		Pools:     pools,
		Redis:     rdb,
		Sessions:  auth.NewSessionStore(rdb, testSessionSecret),
		JWT:       signer,
		MailQueue: mailer,
		FieldKey:  fieldKey,
		Cfg:       idCfg,
	})
	mux, err := identity.NewMux(svc, identity.MuxDeps{})
	require.NoError(t, err)
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)

	return &testEnv{admin: admin, pools: pools, server: server, mailer: mailer, baseURL: server.URL}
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
	admin        fxUser // tenant_admin do tenant A
	viewer       fxUser // viewer do tenant A
	inspector    fxUser // inspector do tenant A
	mobile       fxUser // manager do tenant A (login mobile)
	partnerAdmin fxUser // partner_admin do parceiro (2 tenants)
	outsider     fxUser // tenant_admin do tenant B
}

func createUser(t *testing.T, env *testEnv, email, name string, withPassword bool) fxUser {
	t.Helper()
	ctx := context.Background()
	authJSON := `{}`
	if withPassword {
		hash, err := auth.HashPassword(testPassword)
		require.NoError(t, err)
		authJSON = fmt.Sprintf(`{"password_hash": %q}`, hash)
	}
	var id uuid.UUID
	require.NoError(t, env.admin.QueryRow(ctx,
		`insert into users (email, name, auth) values ($1, $2, $3::jsonb) returning id`,
		email, name, authJSON).Scan(&id))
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
	_, err := env.admin.Exec(ctx,
		`insert into tenant_data_version (tenant_id, version) values ($1, 7), ($2, 9)`, fx.tenantA, fx.tenantB)
	require.NoError(t, err)

	fx.admin = createUser(t, env, "admin@tenant-a.com", "Admin A", true)
	addMembership(t, env, fx.admin.id, "tenant", fx.tenantA, &fx.tenantA, "tenant_admin")

	fx.viewer = createUser(t, env, "viewer@tenant-a.com", "Viewer A", true)
	addMembership(t, env, fx.viewer.id, "tenant", fx.tenantA, &fx.tenantA, "viewer")

	fx.inspector = createUser(t, env, "inspector@tenant-a.com", "Inspector A", true)
	addMembership(t, env, fx.inspector.id, "tenant", fx.tenantA, &fx.tenantA, "inspector")

	fx.mobile = createUser(t, env, "mobile@tenant-a.com", "Mobile A", true)
	addMembership(t, env, fx.mobile.id, "tenant", fx.tenantA, &fx.tenantA, "manager")

	fx.partnerAdmin = createUser(t, env, "admin@parceiro.com", "Admin Parceiro", true)
	addMembership(t, env, fx.partnerAdmin.id, "partner", fx.partnerID, nil, "partner_admin")

	fx.outsider = createUser(t, env, "admin@tenant-b.com", "Admin B", true)
	addMembership(t, env, fx.outsider.id, "tenant", fx.tenantB, &fx.tenantB, "tenant_admin")

	return fx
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

// loginWeb autentica pela rota real e devolve (cookie kx_session, csrf_token).
func loginWeb(t *testing.T, env *testEnv, email, password string) (string, string) {
	t.Helper()
	r := doReq(t, env, http.MethodPost, "/v1/auth/login",
		map[string]any{"email": email, "password": password}, nil)
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var lr struct {
		CsrfToken *string `json:"csrf_token"`
	}
	require.NoError(t, json.Unmarshal(r.body, &lr))
	require.NotNil(t, lr.CsrfToken, "login web deve devolver csrf_token")
	return cookieValue(t, r, "kx_session"), *lr.CsrfToken
}

// loginMobile autentica com client=mobile e devolve (access, refresh).
func loginMobile(t *testing.T, env *testEnv, email, password string) (string, string) {
	t.Helper()
	r := doReq(t, env, http.MethodPost, "/v1/auth/login?client=mobile",
		map[string]any{
			"email":    email,
			"password": password,
			"device":   map[string]any{"platform": "android", "app_version": "1.0.0", "push_token": "push-" + email},
		}, nil)
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var lr struct {
		AccessToken  *string `json:"access_token"`
		RefreshToken *string `json:"refresh_token"`
	}
	require.NoError(t, json.Unmarshal(r.body, &lr))
	require.NotNil(t, lr.AccessToken, "login mobile deve devolver access_token")
	require.NotNil(t, lr.RefreshToken, "login mobile deve devolver refresh_token")
	return *lr.AccessToken, *lr.RefreshToken
}

var tokenLinkRe = regexp.MustCompile(`token=([A-Za-z0-9_\-]+)`)

func extractToken(t *testing.T, html string) string {
	t.Helper()
	m := tokenLinkRe.FindStringSubmatch(html)
	require.Len(t, m, 2, "e-mail deve conter link com token: %s", html)
	return m[1]
}

// ---- os 7 aceites ---------------------------------------------------------

// TestLoginWebCSRF — login web emite cookie kx_session + csrf_token; todo
// método não-GET com cookie exige X-CSRF-Token (Parte 6.1).
func TestLoginWebCSRF(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)

	cookie, csrf := loginWeb(t, env, fx.admin.email, testPassword)
	require.NotEmpty(t, cookie)

	// logout SEM X-CSRF-Token → 403 csrf_token_invalid
	r := doReq(t, env, http.MethodPost, "/v1/auth/logout", nil,
		map[string]string{"Cookie": "kx_session=" + cookie})
	require.Equal(t, http.StatusForbidden, r.status, string(r.body))
	require.Contains(t, string(r.body), "csrf_token_invalid")

	// logout COM X-CSRF-Token → 204 e cookie expirado
	r = doReq(t, env, http.MethodPost, "/v1/auth/logout", nil,
		map[string]string{"Cookie": "kx_session=" + cookie, "X-CSRF-Token": csrf})
	require.Equal(t, http.StatusNoContent, r.status, string(r.body))

	// sessão morreu: GET autenticado com o mesmo cookie → 401
	r = doReq(t, env, http.MethodGet, "/v1/bootstrap", nil,
		map[string]string{"Cookie": "kx_session=" + cookie})
	require.Equal(t, http.StatusUnauthorized, r.status, string(r.body))
}

// TestLoginMobileDevice — login mobile devolve par de tokens e cria a linha
// em devices (match por push_token/platform+app_version).
func TestLoginMobileDevice(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)

	access, refresh := loginMobile(t, env, fx.mobile.email, testPassword)
	require.NotEmpty(t, access)
	require.NotEmpty(t, refresh)

	var count int
	require.NoError(t, env.admin.QueryRow(context.Background(),
		`select count(*) from devices where user_id = $1 and platform = 'android'`, fx.mobile.id).Scan(&count))
	require.Equal(t, 1, count, "login mobile deve criar o device")

	// segundo login com o mesmo push_token reutiliza o device (match)
	_, _ = loginMobile(t, env, fx.mobile.email, testPassword)
	require.NoError(t, env.admin.QueryRow(context.Background(),
		`select count(*) from devices where user_id = $1`, fx.mobile.id).Scan(&count))
	require.Equal(t, 1, count, "mesmo push_token deve casar com o device existente")
}

// TestRefreshRotationReuse — refresh rotativo: o par novo funciona, o token
// antigo reutilizado é detectado (401) e revoga a família inteira.
func TestRefreshRotationReuse(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()

	_, refresh1 := loginMobile(t, env, fx.mobile.email, testPassword)
	var deviceID uuid.UUID
	require.NoError(t, env.admin.QueryRow(ctx,
		`select id from devices where user_id = $1`, fx.mobile.id).Scan(&deviceID))

	// rotação legítima
	r := doReq(t, env, http.MethodPost, "/v1/auth/refresh",
		map[string]any{"refresh_token": refresh1, "device_id": deviceID.String()}, nil)
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var pair struct {
		AccessToken  string `json:"access_token"`
		RefreshToken string `json:"refresh_token"`
	}
	require.NoError(t, json.Unmarshal(r.body, &pair))
	require.NotEqual(t, refresh1, pair.RefreshToken, "rotação deve emitir refresh novo")

	// reuso do token antigo → 401 e família revogada
	r = doReq(t, env, http.MethodPost, "/v1/auth/refresh",
		map[string]any{"refresh_token": refresh1, "device_id": deviceID.String()}, nil)
	require.Equal(t, http.StatusUnauthorized, r.status, string(r.body))

	// o refresh recém-emitido (mesma família) também não vale mais
	r = doReq(t, env, http.MethodPost, "/v1/auth/refresh",
		map[string]any{"refresh_token": pair.RefreshToken, "device_id": deviceID.String()}, nil)
	require.Equal(t, http.StatusUnauthorized, r.status, string(r.body))
}

// TestBootstrapScopes — partner_admin vê todos os tenants do parceiro e
// alterna o tenant ativo com X-Tenant-Id; tenant alheio → 403.
func TestBootstrapScopes(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)

	cookie, _ := loginWeb(t, env, fx.partnerAdmin.email, testPassword)

	type bootstrapBody struct {
		Tenants []struct {
			ID uuid.UUID `json:"id"`
		} `json:"tenants"`
		ActiveTenant struct {
			ID uuid.UUID `json:"id"`
		} `json:"active_tenant"`
		DataVersion int64 `json:"data_version"`
	}

	// default: primeiro tenant do parceiro por slug (tenant-a)
	r := doReq(t, env, http.MethodGet, "/v1/bootstrap", nil,
		map[string]string{"Cookie": "kx_session=" + cookie})
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var b bootstrapBody
	require.NoError(t, json.Unmarshal(r.body, &b))
	require.Len(t, b.Tenants, 2, "partner_admin deve listar os 2 tenants")
	require.Equal(t, fx.tenantA, b.ActiveTenant.ID)
	require.Equal(t, int64(7), b.DataVersion)

	// X-Tenant-Id alterna o tenant ativo
	r = doReq(t, env, http.MethodGet, "/v1/bootstrap", nil,
		map[string]string{"Cookie": "kx_session=" + cookie, "X-Tenant-Id": fx.tenantB.String()})
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var b2 bootstrapBody
	require.NoError(t, json.Unmarshal(r.body, &b2))
	require.Equal(t, fx.tenantB, b2.ActiveTenant.ID)
	require.Equal(t, int64(9), b2.DataVersion)

	// usuário de outro tenant pedindo X-Tenant-Id alheio → 403
	cookieB, _ := loginWeb(t, env, fx.outsider.email, testPassword)
	r = doReq(t, env, http.MethodGet, "/v1/bootstrap", nil,
		map[string]string{"Cookie": "kx_session=" + cookieB, "X-Tenant-Id": fx.tenantA.String()})
	require.Equal(t, http.StatusForbidden, r.status, string(r.body))
}

// TestForgotResetInvite — fluxo anônimo completo: forgot (sempre 202) →
// reset com token de uso único → login com a senha nova → reset auditado;
// convite: GET lê sem consumir, POST cria a conta e inicia sessão web.
func TestForgotResetInvite(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()

	// forgot: 202 mesmo e dispara e-mail com o token
	r := doReq(t, env, http.MethodPost, "/v1/auth/forgot",
		map[string]any{"email": fx.viewer.email}, nil)
	require.Equal(t, http.StatusAccepted, r.status, string(r.body))
	mail, ok := env.mailer.lastTo(fx.viewer.email)
	require.True(t, ok, "forgot deve enviar e-mail para usuário existente")
	resetToken := extractToken(t, mail.html)

	// e-mail inexistente também responde 202 (silencioso por design)
	r = doReq(t, env, http.MethodPost, "/v1/auth/forgot",
		map[string]any{"email": "ninguem@tenant-a.com"}, nil)
	require.Equal(t, http.StatusAccepted, r.status, string(r.body))
	_, ok = env.mailer.lastTo("ninguem@tenant-a.com")
	require.False(t, ok, "e-mail inexistente não pode receber mensagem")

	// reset com o token
	r = doReq(t, env, http.MethodPost, "/v1/auth/reset",
		map[string]any{"token": resetToken, "password": "NovaSenha456!"}, nil)
	require.Equal(t, http.StatusNoContent, r.status, string(r.body))

	// token é de uso único
	r = doReq(t, env, http.MethodPost, "/v1/auth/reset",
		map[string]any{"token": resetToken, "password": "OutraSenha789!"}, nil)
	require.Equal(t, http.StatusBadRequest, r.status, string(r.body))

	// login com a senha nova funciona; a antiga não
	r = doReq(t, env, http.MethodPost, "/v1/auth/login",
		map[string]any{"email": fx.viewer.email, "password": "NovaSenha456!"}, nil)
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	r = doReq(t, env, http.MethodPost, "/v1/auth/login",
		map[string]any{"email": fx.viewer.email, "password": testPassword}, nil)
	require.Equal(t, http.StatusUnauthorized, r.status, string(r.body))

	// reset aparece na trilha de auditoria do tenant (Parte 9 aceite)
	adminCookie, _ := loginWeb(t, env, fx.admin.email, testPassword)
	r = doReq(t, env, http.MethodGet, "/v1/audit-log?action=auth.password_reset", nil,
		map[string]string{"Cookie": "kx_session=" + adminCookie})
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var page struct {
		Items []struct {
			Action string `json:"action"`
		} `json:"items"`
	}
	require.NoError(t, json.Unmarshal(r.body, &page))
	require.NotEmpty(t, page.Items, "auth.password_reset deve estar no audit-log")
	require.Equal(t, "auth.password_reset", page.Items[0].Action)

	// convite: usuário pendente (sem senha) + auth_token kind=invite com payload
	invited := createUser(t, env, "convidado@tenant-a.com", "Pendente", false)
	invToken, err := auth.OpaqueToken()
	require.NoError(t, err)
	sum := sha256.Sum256([]byte(invToken))
	payload := fmt.Sprintf(
		`{"memberships":[{"scope_type":"tenant","scope_id":%q,"tenant_id":%q,"role":"viewer"}]}`,
		fx.tenantA.String(), fx.tenantA.String())
	_, err = env.admin.Exec(ctx,
		`insert into auth_tokens (user_id, kind, token_hash, tenant_id, payload, expires_at)
		 values ($1, 'invite', $2, $3, $4::jsonb, now() + interval '7 days')`,
		invited.id, sum[:], fx.tenantA, payload)
	require.NoError(t, err)

	// GET lê os dados sem consumir o token
	r = doReq(t, env, http.MethodGet, "/v1/auth/invite/"+invToken, nil, nil)
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var info struct {
		Email      string  `json:"email"`
		TenantName *string `json:"tenant_name"`
	}
	require.NoError(t, json.Unmarshal(r.body, &info))
	require.Equal(t, invited.email, info.Email)
	require.NotNil(t, info.TenantName)
	require.Equal(t, "Tenant A", *info.TenantName)

	// POST cria a conta, inicia sessão web (cookie + csrf) e consome o token
	r = doReq(t, env, http.MethodPost, "/v1/auth/invite/"+invToken,
		map[string]any{"name": "Convidado Um", "password": "SenhaConvidado123!"}, nil)
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	require.NotEmpty(t, cookieValue(t, r, "kx_session"))
	var accepted struct {
		CsrfToken *string `json:"csrf_token"`
	}
	require.NoError(t, json.Unmarshal(r.body, &accepted))
	require.NotNil(t, accepted.CsrfToken)

	// token consumido: GET de novo → 404
	r = doReq(t, env, http.MethodGet, "/v1/auth/invite/"+invToken, nil, nil)
	require.Equal(t, http.StatusNotFound, r.status, string(r.body))

	// a conta criada faz login normalmente
	r = doReq(t, env, http.MethodPost, "/v1/auth/login",
		map[string]any{"email": invited.email, "password": "SenhaConvidado123!"}, nil)
	require.Equal(t, http.StatusOK, r.status, string(r.body))
}

// TestAuthzMatrixIdentity — matriz papel×rota da Parte 6.2 aplicada às rotas
// da etapa: sem credencial 401; viewer/inspector não leem audit-log (403);
// tenant_admin lê (200); bearer mobile acessa /bootstrap; cookie sem CSRF em
// POST → 403.
func TestAuthzMatrixIdentity(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)

	// sem credencial → 401
	r := doReq(t, env, http.MethodGet, "/v1/bootstrap", nil, nil)
	require.Equal(t, http.StatusUnauthorized, r.status, string(r.body))

	// viewer → 403 no audit-log
	viewerCookie, _ := loginWeb(t, env, fx.viewer.email, testPassword)
	r = doReq(t, env, http.MethodGet, "/v1/audit-log", nil,
		map[string]string{"Cookie": "kx_session=" + viewerCookie})
	require.Equal(t, http.StatusForbidden, r.status, string(r.body))

	// inspector → 403 no audit-log
	inspCookie, _ := loginWeb(t, env, fx.inspector.email, testPassword)
	r = doReq(t, env, http.MethodGet, "/v1/audit-log", nil,
		map[string]string{"Cookie": "kx_session=" + inspCookie})
	require.Equal(t, http.StatusForbidden, r.status, string(r.body))

	// tenant_admin → 200
	adminCookie, _ := loginWeb(t, env, fx.admin.email, testPassword)
	r = doReq(t, env, http.MethodGet, "/v1/audit-log", nil,
		map[string]string{"Cookie": "kx_session=" + adminCookie})
	require.Equal(t, http.StatusOK, r.status, string(r.body))

	// bearer mobile acessa /bootstrap
	access, _ := loginMobile(t, env, fx.mobile.email, testPassword)
	r = doReq(t, env, http.MethodGet, "/v1/bootstrap", nil,
		map[string]string{"Authorization": "Bearer " + access})
	require.Equal(t, http.StatusOK, r.status, string(r.body))

	// bearer inválido → 401
	r = doReq(t, env, http.MethodGet, "/v1/bootstrap", nil,
		map[string]string{"Authorization": "Bearer token-forjado"})
	require.Equal(t, http.StatusUnauthorized, r.status, string(r.body))

	// cookie sem X-CSRF-Token em POST → 403
	r = doReq(t, env, http.MethodPost, "/v1/auth/logout", nil,
		map[string]string{"Cookie": "kx_session=" + adminCookie})
	require.Equal(t, http.StatusForbidden, r.status, string(r.body))
}

// TestRateLimitLogin — 6 tentativas erradas no mesmo e-mail/IP: as primeiras
// respondem 401 e a 6ª responde 429 (rate limit e/ou lockout progressivo da
// Parte 6.1 — ambos produzem 429 com Retry-After).
func TestRateLimitLogin(t *testing.T) {
	env := newTestEnv(t)
	_ = seedFixture(t, env)

	hdrs := map[string]string{"X-Forwarded-For": "203.0.113.7"}
	var lastStatus int
	for i := 1; i <= 5; i++ {
		r := doReq(t, env, http.MethodPost, "/v1/auth/login",
			map[string]any{"email": "admin@tenant-a.com", "password": "senha-errada"}, hdrs)
		lastStatus = r.status
		require.Contains(t, []int{http.StatusUnauthorized, http.StatusTooManyRequests}, r.status,
			"tentativa %d: %s", i, string(r.body))
	}
	require.NotEqual(t, http.StatusOK, lastStatus)

	// 6ª tentativa: limite de 5/min por IP estourado (lockout também armado)
	r := doReq(t, env, http.MethodPost, "/v1/auth/login",
		map[string]any{"email": "admin@tenant-a.com", "password": "senha-errada"}, hdrs)
	require.Equal(t, http.StatusTooManyRequests, r.status, string(r.body))
	require.NotEmpty(t, r.headers.Get("Retry-After"), "429 deve trazer Retry-After")
}

// TestRateLimitLoginTrustedProxy — com TRUSTED_PROXY_CIDRS definida, o limite por IP deixa de
// ser contornável forjando X-Forwarded-For: origem não confiável tem o cabeçalho ignorado;
// origem confiável (o proxy) tem o IP lido do cabeçalho, da direita para a esquerda.
func TestRateLimitLoginTrustedProxy(t *testing.T) {
	login := func(env *testEnv, i int, xff string) httpResp {
		return doReq(t, env, http.MethodPost, "/v1/auth/login",
			map[string]any{"email": fmt.Sprintf("alvo%d@tenant-a.com", i), "password": "senha-errada"},
			map[string]string{"X-Forwarded-For": xff})
	}

	t.Run("origem não confiável: IP forjado a cada tentativa não escapa do limite", func(t *testing.T) {
		env := newTestEnvWith(t, func(c *identity.Config) {
			c.TrustedProxies = []netip.Prefix{netip.MustParsePrefix("10.0.0.0/8")} // o cliente do teste é 127.0.0.1
		})
		_ = seedFixture(t, env)
		var last httpResp
		for i := 1; i <= 8; i++ {
			last = login(env, i, fmt.Sprintf("203.0.113.%d", i))
		}
		require.Equal(t, http.StatusTooManyRequests, last.status, string(last.body))
	})

	t.Run("origem confiável: cada cliente do cabeçalho tem o seu limite", func(t *testing.T) {
		env := newTestEnvWith(t, func(c *identity.Config) {
			c.TrustedProxies = []netip.Prefix{netip.MustParsePrefix("127.0.0.1/32")}
		})
		_ = seedFixture(t, env)
		for i := 1; i <= 8; i++ {
			// o cliente real é o último endereço não confiável; a ponta esquerda é forjável e não conta
			r := login(env, i, fmt.Sprintf("6.6.6.6, 203.0.113.%d", i))
			require.Equal(t, http.StatusUnauthorized, r.status, "tentativa %d: %s", i, string(r.body))
		}
		var last httpResp
		for i := 1; i <= 6; i++ {
			last = login(env, 100+i, "1.1.1.1, 198.51.100.50")
		}
		require.Equal(t, http.StatusTooManyRequests, last.status, string(last.body))
	})
}
