package identity_test

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"sync"
	"testing"
	"time"

	"github.com/go-jose/go-jose/v4"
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

type ssoTestEnv struct {
	admin    *pgx.Conn
	pools    *db.Pools
	redis    *redis.Client
	server   *httptest.Server
	baseURL  string
	fieldKey []byte
}

func newSSOTestEnv(t *testing.T) *ssoTestEnv {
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

	fieldKey := make([]byte, 32)
	for i := range fieldKey {
		fieldKey[i] = byte(i + 1)
	}

	svc := identity.NewService(identity.Deps{
		Pools:     pools,
		Redis:     rdb,
		Sessions:  auth.NewSessionStore(rdb, testSessionSecret),
		JWT:       signer,
		MailQueue: &fakeMailQueue{},
		FieldKey:  fieldKey,
		Cfg:       identity.Config{WebOrigin: testWebOrigin, DemoMode: true},
	})
	mux, err := identity.NewMux(svc, identity.MuxDeps{})
	require.NoError(t, err)
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)

	return &ssoTestEnv{
		admin:    admin,
		pools:    pools,
		redis:    rdb,
		server:   server,
		baseURL:  server.URL,
		fieldKey: fieldKey,
	}
}

type mockIdP struct {
	server  *httptest.Server
	privKey *rsa.PrivateKey
	kid     string
	mu      sync.Mutex
	tokens  map[string]string
}

func newMockIdP(t *testing.T) *mockIdP {
	t.Helper()
	privKey, err := rsa.GenerateKey(rand.Reader, 2048)
	require.NoError(t, err)

	idp := &mockIdP{
		privKey: privKey,
		kid:     "mock-key-1",
		tokens:  make(map[string]string),
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/.well-known/openid-configuration", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"issuer":                                idp.server.URL,
			"authorization_endpoint":                idp.server.URL + "/oauth2/v2.0/authorize",
			"token_endpoint":                        idp.server.URL + "/oauth2/v2.0/token",
			"jwks_uri":                              idp.server.URL + "/discovery/v2.0/keys",
			"id_token_signing_alg_values_supported": []string{"RS256"},
		})
	})

	mux.HandleFunc("/discovery/v2.0/keys", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		jwk := jose.JSONWebKey{
			Key:       &idp.privKey.PublicKey,
			KeyID:     idp.kid,
			Algorithm: string(jose.RS256),
			Use:       "sig",
		}
		_ = json.NewEncoder(w).Encode(jose.JSONWebKeySet{
			Keys: []jose.JSONWebKey{jwk},
		})
	})

	mux.HandleFunc("/oauth2/v2.0/token", func(w http.ResponseWriter, r *http.Request) {
		if err := r.ParseForm(); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		code := r.FormValue("code")
		idp.mu.Lock()
		token := idp.tokens[code]
		idp.mu.Unlock()

		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"access_token": "mock-access-token",
			"token_type":   "Bearer",
			"expires_in":   3600,
			"id_token":     token,
		})
	})

	idp.server = httptest.NewServer(mux)
	t.Cleanup(idp.server.Close)
	return idp
}

func (idp *mockIdP) registerToken(code, token string) {
	idp.mu.Lock()
	defer idp.mu.Unlock()
	idp.tokens[code] = token
}

func (idp *mockIdP) signIDToken(t *testing.T, aud, nonce, tid, oid string) string {
	return idp.signIDTokenCustom(t, aud, nonce, tid, oid, "user@example.com", "Test SSO User", []string{"group-a", "group-b"})
}

func (idp *mockIdP) signIDTokenCustom(t *testing.T, aud, nonce, tid, oid, email, name string, groups []string) string {
	t.Helper()
	signingKey := jose.SigningKey{
		Algorithm: jose.RS256,
		Key: &jose.JSONWebKey{
			Key:       idp.privKey,
			Algorithm: string(jose.RS256),
			KeyID:     idp.kid,
		},
	}
	signer, err := jose.NewSigner(signingKey, (&jose.SignerOptions{}).WithType("JWT"))
	require.NoError(t, err)

	now := time.Now()
	payload := map[string]any{
		"iss":            idp.server.URL,
		"aud":            aud,
		"sub":            "sub-" + oid,
		"exp":            now.Add(1 * time.Hour).Unix(),
		"iat":            now.Unix(),
		"nonce":          nonce,
		"oid":            oid,
		"tid":            tid,
		"email":          email,
		"email_verified": true,
		"name":           name,
		"groups":         groups,
	}

	payloadBytes, err := json.Marshal(payload)
	require.NoError(t, err)

	jws, err := signer.Sign(payloadBytes)
	require.NoError(t, err)

	rawToken, err := jws.CompactSerialize()
	require.NoError(t, err)
	return rawToken
}

func TestSSOEntraFlow(t *testing.T) {
	env := newSSOTestEnv(t)
	idp := newMockIdP(t)
	ctx := context.Background()

	// 1. Seed: partner, tenant, sso_config, usuário provisionado
	var partnerID uuid.UUID
	require.NoError(t, env.admin.QueryRow(ctx,
		`insert into partners (slug, name) values ('partner-sso', 'Partner SSO') returning id`).Scan(&partnerID))

	var tenantID uuid.UUID
	tenantSlug := "tenant-sso"
	require.NoError(t, env.admin.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name, status) values ($1, $2, 'Tenant SSO', 'active') returning id`,
		partnerID, tenantSlug).Scan(&tenantID))

	entraTenantID := "entra-tid-123"
	clientID := "client-sso-app"
	clientSecret := "secret-entra-val"
	redirectURI := env.baseURL + "/v1/auth/entra/callback"

	clientSecretEnc, err := identity.SealClientSecret(env.fieldKey, tenantID, clientID, clientSecret)
	require.NoError(t, err)

	groupRoleMapJSON := `{"group-a": {"role": "manager"}}`
	_, err = env.admin.Exec(ctx,
		`insert into tenant_sso_config (tenant_id, entra_tenant_id, client_id, client_secret_enc, key_version, redirect_uri, issuer, group_role_map, allowed_email_domains, enabled)
		 values ($1, $2, $3, $4, 'k1', $5, $6, $7::jsonb, array['transnorte.com.br', 'example.com'], true)`,
		tenantID, entraTenantID, clientID, clientSecretEnc, redirectURI, idp.server.URL, groupRoleMapJSON)
	require.NoError(t, err)

	userOID := "user-oid-789"
	authJSON := fmt.Sprintf(`{"entra_oid": %q, "entra_tenant_id": %q}`, userOID, entraTenantID)
	var userID uuid.UUID
	require.NoError(t, env.admin.QueryRow(ctx,
		`insert into users (email, name, auth, status) values ($1, 'Usuário SSO', $2::jsonb, 'active') returning id`,
		"sso-user@transnorte.com.br", authJSON).Scan(&userID))

	_, err = env.admin.Exec(ctx,
		`insert into memberships (user_id, scope_type, scope_id, tenant_id, role) values ($1, 'tenant', $2, $2, 'tenant_admin')`,
		userID, tenantID)
	require.NoError(t, err)

	client := &http.Client{
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}

	// Subteste: Tenant sem SSO configurado -> 404
	respNoSSO, err := client.Get(env.baseURL + "/v1/auth/entra/start?tenant=inexistente")
	require.NoError(t, err)
	defer respNoSSO.Body.Close()
	require.Equal(t, http.StatusNotFound, respNoSSO.StatusCode)

	// (a) start -> 302 com Location para authorize do mock e state gravado no Redis
	respStart, err := client.Get(env.baseURL + "/v1/auth/entra/start?tenant=" + tenantSlug)
	require.NoError(t, err)
	defer respStart.Body.Close()
	require.Equal(t, http.StatusFound, respStart.StatusCode)

	loc := respStart.Header.Get("Location")
	require.NotEmpty(t, loc)
	u, err := url.Parse(loc)
	require.NoError(t, err)
	require.Equal(t, idp.server.URL+"/oauth2/v2.0/authorize", u.Scheme+"://"+u.Host+u.Path)

	state := u.Query().Get("state")
	require.NotEmpty(t, state)

	// Captura o nonce do state salvo no Redis
	rawState, err := env.redis.Get(ctx, "sso:state:"+state).Result()
	require.NoError(t, err)
	var st struct {
		Slug     string `json:"slug"`
		TenantID string `json:"tenant_id"`
		Nonce    string `json:"nonce"`
		Verifier string `json:"verifier"`
		Issuer   string `json:"issuer"`
		ClientID string `json:"client_id"`
	}
	require.NoError(t, json.Unmarshal([]byte(rawState), &st))
	require.Equal(t, tenantSlug, st.Slug)
	require.Equal(t, tenantID.String(), st.TenantID)
	require.Equal(t, idp.server.URL, st.Issuer)
	require.Equal(t, clientID, st.ClientID)
	require.NotEmpty(t, st.Nonce)
	require.NotEmpty(t, st.Verifier)

	// (b) callback(code, state) -> 302 para WebOrigin + Set-Cookie de sessão
	code := "mock-auth-code-1"
	idToken := idp.signIDToken(t, clientID, st.Nonce, entraTenantID, userOID)
	idp.registerToken(code, idToken)

	callbackURL := fmt.Sprintf("%s/v1/auth/entra/callback?code=%s&state=%s", env.baseURL, url.QueryEscape(code), url.QueryEscape(state))
	respCb, err := client.Get(callbackURL)
	require.NoError(t, err)
	defer respCb.Body.Close()
	require.Equal(t, http.StatusFound, respCb.StatusCode)
	require.Equal(t, testWebOrigin, respCb.Header.Get("Location"))

	var sessionCookie *http.Cookie
	for _, c := range respCb.Cookies() {
		if c.Name == auth.SessionCookieName {
			sessionCookie = c
			break
		}
	}
	require.NotNil(t, sessionCookie, "cookie kx_session deve existir na resposta do callback")
	require.NotEmpty(t, sessionCookie.Value)
	require.True(t, sessionCookie.HttpOnly)

	// Valida que o state foi consumido do Redis (uso único)
	_, err = env.redis.Get(ctx, "sso:state:"+state).Result()
	require.ErrorIs(t, err, redis.Nil)

	// (c) state inexistente -> 400
	respInvalidState, err := client.Get(env.baseURL + "/v1/auth/entra/callback?code=some-code&state=non-existent-state")
	require.NoError(t, err)
	defer respInvalidState.Body.Close()
	require.Equal(t, http.StatusBadRequest, respInvalidState.StatusCode)

	// (d) usuário NOVO cujo grupo mapeia para um papel -> JIT provisiona user + membership e retorna 302 com sessão
	respStartNew, err := client.Get(env.baseURL + "/v1/auth/entra/start?tenant=" + tenantSlug)
	require.NoError(t, err)
	defer respStartNew.Body.Close()
	require.Equal(t, http.StatusFound, respStartNew.StatusCode)

	uNew, err := url.Parse(respStartNew.Header.Get("Location"))
	require.NoError(t, err)
	stateNew := uNew.Query().Get("state")
	require.NotEmpty(t, stateNew)

	rawStateNew, err := env.redis.Get(ctx, "sso:state:"+stateNew).Result()
	require.NoError(t, err)
	var stNew struct {
		Nonce string `json:"nonce"`
	}
	require.NoError(t, json.Unmarshal([]byte(rawStateNew), &stNew))

	newOID := "new-user-oid-456"
	newEmail := "novo-usuario@transnorte.com.br"
	newName := "Novo Usuário JIT"
	codeNew := "mock-auth-code-new"
	idTokenNew := idp.signIDTokenCustom(t, clientID, stNew.Nonce, entraTenantID, newOID, newEmail, newName, []string{"group-a"})
	idp.registerToken(codeNew, idTokenNew)

	callbackURLNew := fmt.Sprintf("%s/v1/auth/entra/callback?code=%s&state=%s", env.baseURL, url.QueryEscape(codeNew), url.QueryEscape(stateNew))
	respCbNew, err := client.Get(callbackURLNew)
	require.NoError(t, err)
	defer respCbNew.Body.Close()
	require.Equal(t, http.StatusFound, respCbNew.StatusCode)
	require.Equal(t, testWebOrigin, respCbNew.Header.Get("Location"))

	var newSessionCookie *http.Cookie
	for _, c := range respCbNew.Cookies() {
		if c.Name == auth.SessionCookieName {
			newSessionCookie = c
			break
		}
	}
	require.NotNil(t, newSessionCookie, "cookie kx_session deve existir para usuário provisionado JIT")
	require.NotEmpty(t, newSessionCookie.Value)

	// Verifica no banco que o user e a membership foram criados
	var createdUserID uuid.UUID
	var createdName string
	var createdOID string
	var createdTID string
	err = env.admin.QueryRow(ctx,
		`select id, name, auth->>'entra_oid', auth->>'entra_tenant_id' from users where email = $1`,
		newEmail,
	).Scan(&createdUserID, &createdName, &createdOID, &createdTID)
	require.NoError(t, err)
	require.Equal(t, newName, createdName)
	require.Equal(t, newOID, createdOID)
	require.Equal(t, entraTenantID, createdTID)

	var createdRole string
	err = env.admin.QueryRow(ctx,
		`select role from memberships where user_id = $1 and tenant_id = $2`,
		createdUserID, tenantID,
	).Scan(&createdRole)
	require.NoError(t, err)
	require.Equal(t, "manager", createdRole)

	// (e) usuário cujo id_token NÃO traz grupo mapeado (grupo desconhecido) -> 403 (deny-by-default)
	respStartUnmapped, err := client.Get(env.baseURL + "/v1/auth/entra/start?tenant=" + tenantSlug)
	require.NoError(t, err)
	defer respStartUnmapped.Body.Close()
	require.Equal(t, http.StatusFound, respStartUnmapped.StatusCode)

	uUnmapped, err := url.Parse(respStartUnmapped.Header.Get("Location"))
	require.NoError(t, err)
	stateUnmapped := uUnmapped.Query().Get("state")
	require.NotEmpty(t, stateUnmapped)

	rawStateUnmapped, err := env.redis.Get(ctx, "sso:state:"+stateUnmapped).Result()
	require.NoError(t, err)
	var stUnmapped struct {
		Nonce string `json:"nonce"`
	}
	require.NoError(t, json.Unmarshal([]byte(rawStateUnmapped), &stUnmapped))

	unmappedOID := "unmapped-user-oid-999"
	codeUnmapped := "mock-auth-code-unmapped"
	idTokenUnmapped := idp.signIDTokenCustom(t, clientID, stUnmapped.Nonce, entraTenantID, unmappedOID, "unmapped@transnorte.com.br", "Sem Grupo Mapeado", []string{"grupo-desconhecido"})
	idp.registerToken(codeUnmapped, idTokenUnmapped)

	callbackURLUnmapped := fmt.Sprintf("%s/v1/auth/entra/callback?code=%s&state=%s", env.baseURL, url.QueryEscape(codeUnmapped), url.QueryEscape(stateUnmapped))
	respUnmapped, err := client.Get(callbackURLUnmapped)
	require.NoError(t, err)
	defer respUnmapped.Body.Close()
	require.Equal(t, http.StatusForbidden, respUnmapped.StatusCode)

	var existsUnmapped bool
	err = env.admin.QueryRow(ctx,
		`select exists(select 1 from users where auth->>'entra_oid' = $1)`,
		unmappedOID,
	).Scan(&existsUnmapped)
	require.NoError(t, err)
	require.False(t, existsUnmapped)

	// (f) usuário cujo id_token traz groups vazio -> 403 (deny-by-default)
	respStartEmpty, err := client.Get(env.baseURL + "/v1/auth/entra/start?tenant=" + tenantSlug)
	require.NoError(t, err)
	defer respStartEmpty.Body.Close()
	require.Equal(t, http.StatusFound, respStartEmpty.StatusCode)

	uEmpty, err := url.Parse(respStartEmpty.Header.Get("Location"))
	require.NoError(t, err)
	stateEmpty := uEmpty.Query().Get("state")
	require.NotEmpty(t, stateEmpty)

	rawStateEmpty, err := env.redis.Get(ctx, "sso:state:"+stateEmpty).Result()
	require.NoError(t, err)
	var stEmpty struct {
		Nonce string `json:"nonce"`
	}
	require.NoError(t, json.Unmarshal([]byte(rawStateEmpty), &stEmpty))

	emptyOID := "empty-groups-oid-000"
	codeEmpty := "mock-auth-code-empty"
	idTokenEmpty := idp.signIDTokenCustom(t, clientID, stEmpty.Nonce, entraTenantID, emptyOID, "empty@transnorte.com.br", "Grupos Vazios", []string{})
	idp.registerToken(codeEmpty, idTokenEmpty)

	callbackURLEmpty := fmt.Sprintf("%s/v1/auth/entra/callback?code=%s&state=%s", env.baseURL, url.QueryEscape(codeEmpty), url.QueryEscape(stateEmpty))
	respEmpty, err := client.Get(callbackURLEmpty)
	require.NoError(t, err)
	defer respEmpty.Body.Close()
	require.Equal(t, http.StatusForbidden, respEmpty.StatusCode)
}
