package checklist_test

// Testes de aceite da Etapa 5 (checklist) — testcontainers Postgres 17 +
// Redis 7 + RustFS (S3-compatível; a imagem do MinIO saiu do Docker Hub),
// servidor httptest montado por identity.NewMux(svc, catAPI,
// clAPI), o mesmo construtor do main. Sem Docker saudável, todos pulam.
//
// Os 8 testes nomeados na spec (Parte 9, ETAPA 5): TestIngestIdempotent,
// TestIngestPartialBatch, TestIngestAtomicRollback, TestResultComputation (em
// compute_test.go), TestDaysSincePrev, TestPresignConstraints (S3 real),
// TestWorkOrderFromNC, TestDeviceRateLimit — mais hash 422, matriz de
// autorização e /me/export.

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/credentials"
	awss3 "github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"github.com/redis/go-redis/v9"
	"github.com/stretchr/testify/require"
	"github.com/testcontainers/testcontainers-go"
	tcpostgres "github.com/testcontainers/testcontainers-go/modules/postgres"
	"github.com/testcontainers/testcontainers-go/wait"
	"github.com/xuri/excelize/v2"

	kxdb "kxfleet/api/db"
	"kxfleet/api/internal/access"
	"kxfleet/api/internal/catalog"
	"kxfleet/api/internal/checklist"
	"kxfleet/api/internal/identity"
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
	testBucket          = "kxfleet-test"
	s3User              = "rustfs"
	s3Pass              = "rustfs-secret"
)

// ---- harness ------------------------------------------------------------

// fakeMailQueue captura os destinatários dos e-mails enfileirados (Etapa 6:
// identity/catalog não enviam mais direto — enfileiram na tx do fato).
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

type testEnv struct {
	admin      *pgx.Conn
	pools      *db.Pools
	rdb        *redis.Client
	server     *httptest.Server
	baseURL    string
	s3Endpoint string
	s3Client   *awss3.Client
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

	// RustFS (S3-compatível) — substituto do MinIO, cuja imagem saiu do
	// Docker Hub em 2025 (pull access denied) e no quay.io exige login.
	s3Ctr, err := testcontainers.Run(ctx, "rustfs/rustfs:latest",
		testcontainers.WithExposedPorts("9000/tcp"),
		testcontainers.WithEnv(map[string]string{
			"RUSTFS_ACCESS_KEY": s3User,
			"RUSTFS_SECRET_KEY": s3Pass,
		}),
		testcontainers.WithWaitStrategy(wait.ForListeningPort("9000/tcp")),
	)
	require.NoError(t, err)
	t.Cleanup(func() {
		c, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		_ = testcontainers.TerminateContainer(s3Ctr, testcontainers.StopContext(c))
	})
	s3Host, err := s3Ctr.Host(ctx)
	require.NoError(t, err)
	s3Port, err := s3Ctr.MappedPort(ctx, "9000/tcp")
	require.NoError(t, err)
	s3Endpoint := "http://" + s3Host + ":" + s3Port.Port()

	s3creds := credentials.NewStaticCredentialsProvider(s3User, s3Pass, "")
	s3Client := awss3.NewFromConfig(aws.Config{
		Region: "auto", Credentials: s3creds, BaseEndpoint: aws.String(s3Endpoint),
	}, func(o *awss3.Options) { o.UsePathStyle = true })
	require.Eventually(t, func() bool {
		_, err := s3Client.CreateBucket(ctx, &awss3.CreateBucketInput{Bucket: aws.String(testBucket)})
		return err == nil
	}, 30*time.Second, 500*time.Millisecond, "RustFS deve aceitar CreateBucket")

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
	s3Cfg := kxs3.Config{Endpoint: s3Endpoint, Bucket: testBucket, AccessKey: s3User, SecretKey: s3Pass}
	idSvc := identity.NewService(identity.Deps{
		Pools:     pools,
		Redis:     rdb,
		Sessions:  auth.NewSessionStore(rdb, testSessionSecret),
		JWT:       signer,
		MailQueue: mailer,
		Cfg:       identity.Config{WebOrigin: testWebOrigin, DemoMode: true},
	})
	catSvc := catalog.NewService(catalog.Deps{
		Pools:     pools,
		MailQueue: mailer,
		Sessions:  idSvc,
		S3:        kxs3.New(s3Cfg),
		FieldKey:  mustDecodeKey(t),
		Cfg:       catalog.Config{WebOrigin: testWebOrigin, DemoMode: true},
	})
	clSvc := checklist.NewService(checklist.Deps{Pools: pools, S3: kxs3.New(s3Cfg),
		FieldKey: mustDecodeKey(t), FieldKeyVersion: "k1"})
	// Central de controle ligada em TODA a suíte: sem política publicada nada pode mudar.
	clSvc.SetPolicy(access.NewService(pools))
	// formulário por link: mesmas dependências do main (fila de e-mail, limites no Redis)
	notifSvc := notifications.NewService(notifications.Deps{Pools: pools, Email: notifications.NewEmailSender(true, "")})
	formLinks := checklist.NewFormLinkAPI(clSvc, checklist.FormLinkConfig{
		WebOrigin: testWebOrigin, Mailer: notifSvc,
		Limiter: auth.NewLimiter(rdb), Attempts: checklist.NewFormLinkAttemptGuard(rdb),
		IPLimit: 1000000, // a suíte concentra tudo no mesmo IP; o limite por token segue valendo
	})
	mux, err := identity.NewMux(idSvc, identity.MuxDeps{
		Catalog:   catalog.NewAPI(catSvc),
		Checklist: checklist.NewAPI(clSvc),
		FormLinks: formLinks,
	})
	require.NoError(t, err)
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)

	return &testEnv{admin: admin, pools: pools, rdb: rdb, server: server, baseURL: server.URL,
		s3Endpoint: s3Endpoint, s3Client: s3Client}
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
	tenantA      uuid.UUID
	tenantB      uuid.UUID
	unitA        uuid.UUID
	ncFreios     uuid.UUID
	ncEletrica   uuid.UUID
	versionID    uuid.UUID // versão published do template da frota
	vehicleA     string    // placa ABC1D23
	vehicleAID   uuid.UUID
	vehicleB     string
	vehicleBID   uuid.UUID
	admin        fxUser
	viewer       fxUser
	inspector    fxUser
	manager      fxUser
	outsider     fxUser
	inspectorDev uuid.UUID // device do login mobile do inspetor
	inspectorTok string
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

// seedFixture cria tenants A/B, unidade, categorias FREIOS+ELETRICA, usuários
// por papel, dois veículos e um template published com 4 itens (freio crítico
// bloqueante com foto obrigatória, luzes ok_nok_na, horímetro number, obs text).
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
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-b', 'Tenant B') returning id`, partnerID).Scan(&fx.tenantB))
	require.NoError(t, env.admin.QueryRow(ctx,
		`insert into units (tenant_id, code, name) values ($1, 'UND-01', 'Unidade 1') returning id`, fx.tenantA).Scan(&fx.unitA))
	require.NoError(t, env.admin.QueryRow(ctx,
		`insert into nc_categories (tenant_id, code, label, "group") values ($1, 'FREIOS', 'Freios', 'seguranca') returning id`, fx.tenantA).Scan(&fx.ncFreios))
	require.NoError(t, env.admin.QueryRow(ctx,
		`insert into nc_categories (tenant_id, code, label, "group") values ($1, 'ELETRICA', 'Elétrica', 'eletrica') returning id`, fx.tenantA).Scan(&fx.ncEletrica))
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
	fx.outsider = createUser(t, env, "admin@tenant-b.com", "Admin B")
	addMembership(t, env, fx.outsider.id, "tenant", fx.tenantB, &fx.tenantB, "tenant_admin")

	// veículos e template via API (caminho real)
	cookie, csrf := loginWeb(t, env, fx.admin.email)
	fx.vehicleA = "ABC1D23"
	fx.vehicleAID = uuid.MustParse(createVehicleViaAPI(t, env, cookie, csrf, fx.vehicleA, fx.unitA))
	fx.vehicleB = "DEF2G34"
	fx.vehicleBID = uuid.MustParse(createVehicleViaAPI(t, env, cookie, csrf, fx.vehicleB, fx.unitA))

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
				"severity": "critical", "nc_category_code": "FREIOS",
				"photo_required_on_nok": true, "blocks_vehicle_on_nok": true},
			map[string]any{"code": "luzes", "label": "Luzes", "type": "ok_nok_na",
				"severity": "medium", "nc_category_code": "ELETRICA"},
		}},
		map[string]any{"code": "motor", "label": "Motor", "items": []any{
			map[string]any{"code": "horimetro", "label": "Horímetro", "type": "number"},
		}},
		map[string]any{"code": "obs", "label": "Observações", "items": []any{
			map[string]any{"code": "observacao", "label": "Observação", "type": "text"},
		}},
	}}
	// o corpo do PATCH é o TemplateSchema direto (não {"schema": ...})
	r = doReq(t, env, http.MethodPatch, "/v1/templates/"+tmpl.ID.String()+"/versions/1",
		schema, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	r = doReq(t, env, http.MethodPost, "/v1/templates/"+tmpl.ID.String()+"/versions/1/publish", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	// backdate o publish: os checklists de teste usam datas passadas e a
	// ingestão exige published_at <= started_at
	_, err = env.admin.Exec(ctx,
		`update checklist_template_versions set published_at = '2026-01-01T00:00:00Z' where id = $1`, fx.versionID)
	require.NoError(t, err)

	// login mobile do inspetor (bearer com claim dev)
	fx.inspectorTok, _ = loginMobile(t, env, fx.inspector.email)
	require.NoError(t, env.admin.QueryRow(ctx,
		`select id from devices where user_id = $1 order by created_at desc limit 1`, fx.inspector.id).Scan(&fx.inspectorDev))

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

// ---- helpers HTTP ----------------------------------------------------------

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

// flushLoginRateLimits limpa os buckets rl:login:* do Redis de teste. A suíte
// concentra muitos logins no mesmo IP (127.0.0.1 do httptest) e estouraria o
// limite de 5/min/IP da Parte 6.1 — que não é o objeto destes testes.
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
	// push_token único por login: matchOrCreateDevice dedup por token, e os
	// testes precisam de devices distintos (rate limit por device, 6.3)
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
		AccessToken  *string `json:"access_token"`
		RefreshToken *string `json:"refresh_token"`
	}
	require.NoError(t, json.Unmarshal(r.body, &lr))
	require.NotNil(t, lr.AccessToken)
	require.NotNil(t, lr.RefreshToken)
	return *lr.AccessToken, *lr.RefreshToken
}

func webHdrs(cookie, csrf string) map[string]string {
	return map[string]string{"Cookie": "kx_session=" + cookie, "X-CSRF-Token": csrf}
}

func bearerHdrs(token string) map[string]string {
	return map[string]string{"Authorization": "Bearer " + token}
}

// ---- builders de batch ------------------------------------------------------

// fakeSHA devolve um hex sha256 determinístico para seeds de teste.
func fakeSHA(seed string) string {
	sum := sha256.Sum256([]byte(seed))
	return hex.EncodeToString(sum[:])
}

// mkChecklist monta o checklist como mapa cru (fidelidade de hash: o servidor
// recomputa JCS sobre o JSON exato) e preenche payload_hash.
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

// mkBatch monta o body cru do batch (bytes exatos enviados ao servidor).
func mkBatch(t *testing.T, deviceID uuid.UUID, checklists ...map[string]any) []byte {
	t.Helper()
	body, err := json.Marshal(map[string]any{
		"client_batch_id": uuid.Must(uuid.NewV7()).String(),
		"device_id":       deviceID.String(),
		"checklists":      checklists,
	})
	require.NoError(t, err)
	return body
}

func okItems() []map[string]any {
	return []map[string]any{
		{"section_code": "cabine", "item_code": "freio_servico", "answer": "ok"},
		{"section_code": "cabine", "item_code": "luzes", "answer": "ok"},
		{"section_code": "motor", "item_code": "horimetro", "answer": "ok", "value_number": 15234.5},
		{"section_code": "obs", "item_code": "observacao", "answer": "ok", "value_text": "tudo certo"},
	}
}

func postBatch(t *testing.T, env *testEnv, token string, body []byte) httpResp {
	t.Helper()
	return doReq(t, env, http.MethodPost, "/v1/sync/batches", body, bearerHdrs(token))
}

type batchResult struct {
	Accepted []struct {
		ClientID string `json:"client_id"`
		ID       string `json:"id"`
		Result   string `json:"result"`
	} `json:"accepted"`
	Rejected []struct {
		ClientID string `json:"client_id"`
		Code     string `json:"code"`
		Message  string `json:"message"`
	} `json:"rejected"`
}

func parseBatchResult(t *testing.T, body []byte) batchResult {
	t.Helper()
	var br batchResult
	require.NoError(t, json.Unmarshal(body, &br))
	return br
}

// ---- os 8 aceites + extras ---------------------------------------------------

// TestIngestIdempotent — o mesmo batch 3× devolve exatamente a mesma resposta
// e persiste 1 só checklist (idempotência dupla: batch + client_id).
func TestIngestIdempotent(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()

	cl := mkChecklist(t, fx, fx.vehicleAID, time.Date(2026, 11, 4, 8, 17, 40, 0, time.UTC), okItems())
	body := mkBatch(t, fx.inspectorDev, cl)

	var first string
	for i := 0; i < 3; i++ {
		r := postBatch(t, env, fx.inspectorTok, body)
		require.Equal(t, http.StatusOK, r.status, "tentativa %d: %s", i+1, string(r.body))
		if i == 0 {
			first = string(r.body)
			br := parseBatchResult(t, r.body)
			require.Len(t, br.Accepted, 1, "resposta: %s", string(r.body))
			require.Empty(t, br.Rejected)
			require.Equal(t, "approved", br.Accepted[0].Result)
			continue
		}
		require.JSONEq(t, first, string(r.body), "replay %d deve devolver a mesma resposta", i+1)
	}

	var cnt int
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from checklists where tenant_id = $1 and client_id = $2`,
		fx.tenantA, cl["client_id"]).Scan(&cnt))
	require.Equal(t, 1, cnt, "replay não pode duplicar o checklist")
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from sync_batches where device_id = $1`, fx.inspectorDev).Scan(&cnt))
	require.Equal(t, 1, cnt, "uma linha de sync_batch por (device, client_batch_id)")
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from events where type = 'checklist.submitted'`).Scan(&cnt))
	require.Equal(t, 1, cnt, "um evento checklist.submitted")
}

// TestIngestPartialBatch — 2 válidos + 1 inválido: 2 aceitos, 1 rejeitado com
// código estável e ZERO linhas do rejeitado (aceite parcial, não atômico).
func TestIngestPartialBatch(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()

	ok1 := mkChecklist(t, fx, fx.vehicleAID, time.Date(2026, 11, 4, 8, 0, 0, 0, time.UTC), okItems())
	// luzes nok sem foto exigida → approved_with_restrictions + NC
	ok2Items := []map[string]any{
		{"section_code": "cabine", "item_code": "freio_servico", "answer": "ok"},
		{"section_code": "cabine", "item_code": "luzes", "answer": "nok"},
		{"section_code": "motor", "item_code": "horimetro", "answer": "ok", "value_number": 8800},
	}
	ok2 := mkChecklist(t, fx, fx.vehicleBID, time.Date(2026, 11, 4, 9, 0, 0, 0, time.UTC), ok2Items)
	bad := mkChecklist(t, fx, fx.vehicleAID, time.Date(2026, 11, 4, 10, 0, 0, 0, time.UTC),
		[]map[string]any{{"section_code": "cabine", "item_code": "nao_existe", "answer": "ok"}})
	body := mkBatch(t, fx.inspectorDev, ok1, ok2, bad)

	r := postBatch(t, env, fx.inspectorTok, body)
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	br := parseBatchResult(t, r.body)
	require.Len(t, br.Accepted, 2, "dois válidos entram")
	require.Len(t, br.Rejected, 1, "um inválido é rejeitado")
	require.Equal(t, "unknown_item_code", br.Rejected[0].Code)
	require.Equal(t, cl(bad), br.Rejected[0].ClientID)
	require.Equal(t, "approved_with_restrictions", br.Accepted[1].Result)

	// zero linhas do rejeitado
	var cnt int
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from checklists where tenant_id = $1 and client_id = $2`,
		fx.tenantA, cl(bad)).Scan(&cnt))
	require.Equal(t, 0, cnt, "rejeitado não persiste checklist")
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from nonconformities where tenant_id = $1`, fx.tenantA).Scan(&cnt))
	require.Equal(t, 1, cnt, "só a NC do checklist válido com nok")
	var catCode string
	require.NoError(t, env.admin.QueryRow(ctx,
		`select c.code from nonconformities n join nc_categories c on c.id = n.nc_category_id`).Scan(&catCode))
	require.Equal(t, "ELETRICA", catCode)
}

func cl(m map[string]any) string { return m["client_id"].(string) }

// TestIngestAtomicRollback — falha DEPOIS de inserir itens (foto duplicada na
// mesma checklist → unique em object_key) desfaz tudo: checklist, veículos,
// itens, fotos e NCs do checklist; o batch não fica registrado e pode ser
// reenviado corrigido.
func TestIngestAtomicRollback(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()

	dupSHA := fakeSHA("foto-duplicada")
	items := []map[string]any{
		{"section_code": "cabine", "item_code": "freio_servico", "answer": "ok"},
		{"section_code": "cabine", "item_code": "luzes", "answer": "nok"},
	}
	bad := mkChecklist(t, fx, fx.vehicleAID, time.Date(2026, 11, 4, 8, 0, 0, 0, time.UTC), items)
	bad["photos"] = []any{
		map[string]any{"client_photo_id": uuid.Must(uuid.NewV7()).String(), "item_code": "luzes",
			"sha256": dupSHA, "bytes": 1204, "content_type": "image/jpeg"},
		map[string]any{"client_photo_id": uuid.Must(uuid.NewV7()).String(), "item_code": "luzes",
			"sha256": dupSHA, "bytes": 1204, "content_type": "image/jpeg"}, // mesma chave → 23505
	}
	sum, err := checklist.PayloadHash(stripHash(bad))
	require.NoError(t, err)
	bad["payload_hash"] = hex.EncodeToString(sum[:])
	batchID := uuid.Must(uuid.NewV7())
	body, err := json.Marshal(map[string]any{
		"client_batch_id": batchID.String(), "device_id": fx.inspectorDev.String(),
		"checklists": []any{bad},
	})
	require.NoError(t, err)

	r := postBatch(t, env, fx.inspectorTok, body)
	require.Equal(t, http.StatusInternalServerError, r.status, "falha inesperada aborta o batch: %s", string(r.body))

	var cnt int
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from checklists where tenant_id = $1 and client_id = $2`, fx.tenantA, cl(bad)).Scan(&cnt))
	require.Equal(t, 0, cnt, "checklist deve ter rolado back")
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from checklist_photos where tenant_id = $1`, fx.tenantA).Scan(&cnt))
	require.Equal(t, 0, cnt, "fotos devem ter rolado back")
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from nonconformities where tenant_id = $1`, fx.tenantA).Scan(&cnt))
	require.Equal(t, 0, cnt, "NCs devem ter rolado back")
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from sync_batches where client_batch_id = $1`, batchID).Scan(&cnt))
	require.Equal(t, 0, cnt, "batch falho não grava sync_batches")
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from events where type = 'checklist.submitted'`).Scan(&cnt))
	require.Equal(t, 0, cnt, "eventos devem ter rolado back")

	// reenvio corrigido com o MESMO client_batch_id processa normalmente
	good := mkChecklist(t, fx, fx.vehicleAID, time.Date(2026, 11, 4, 8, 0, 0, 0, time.UTC), items)
	body, err = json.Marshal(map[string]any{
		"client_batch_id": batchID.String(), "device_id": fx.inspectorDev.String(),
		"checklists": []any{good},
	})
	require.NoError(t, err)
	r = postBatch(t, env, fx.inspectorTok, body)
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	br := parseBatchResult(t, r.body)
	require.Len(t, br.Accepted, 1)
	require.Equal(t, "approved_with_restrictions", br.Accepted[0].Result)
}

func stripHash(m map[string]any) map[string]any {
	out := map[string]any{}
	for k, v := range m {
		if k != "payload_hash" {
			out[k] = v
		}
	}
	return out
}

// TestDaysSincePrev — o 2º checklist do veículo registra os dias civis desde o
// 1º no fuso da unidade (America/Sao_Paulo); o 1º fica NULL.
func TestDaysSincePrev(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()

	c1 := mkChecklist(t, fx, fx.vehicleAID, time.Date(2026, 10, 20, 10, 0, 0, 0, time.UTC), okItems())
	r := postBatch(t, env, fx.inspectorTok, mkBatch(t, fx.inspectorDev, c1))
	require.Equal(t, http.StatusOK, r.status, string(r.body))

	// 23/out 15:00 UTC = 23/out 12:00 em SP; 20/out 10:00 UTC = 20/out 07:00
	// SP → 3 dias civis
	c2 := mkChecklist(t, fx, fx.vehicleAID, time.Date(2026, 10, 23, 15, 0, 0, 0, time.UTC), okItems())
	r = postBatch(t, env, fx.inspectorTok, mkBatch(t, fx.inspectorDev, c2))
	require.Equal(t, http.StatusOK, r.status, string(r.body))

	var days1, days2 *int
	require.NoError(t, env.admin.QueryRow(ctx,
		`select days_since_prev from checklists where tenant_id = $1 and client_id = $2`, fx.tenantA, cl(c1)).Scan(&days1))
	require.NoError(t, env.admin.QueryRow(ctx,
		`select days_since_prev from checklists where tenant_id = $1 and client_id = $2`, fx.tenantA, cl(c2)).Scan(&days2))
	require.Nil(t, days1, "primeiro checklist do veículo não tem anterior")
	require.NotNil(t, days2)
	require.Equal(t, 3, *days2, "3 dias civis entre 20/out e 23/out")

	// checklist de OUTRO veículo não interfere
	c3 := mkChecklist(t, fx, fx.vehicleBID, time.Date(2026, 10, 22, 9, 0, 0, 0, time.UTC), okItems())
	r = postBatch(t, env, fx.inspectorTok, mkBatch(t, fx.inspectorDev, c3))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var days3 *int
	require.NoError(t, env.admin.QueryRow(ctx,
		`select days_since_prev from checklists where tenant_id = $1 and client_id = $2`, fx.tenantA, cl(c3)).Scan(&days3))
	require.Nil(t, days3, "primeiro checklist do veículo B não tem anterior")
}

// TestPresignConstraints — presign recusa content_type fora da lista e bytes
// > 2 MiB (validator, 400); presign válido assina PUT exato que o S3 aceita
// e rejeita em divergência; confirm marca uploaded + photo.uploaded (uma vez);
// assinatura usa a signature_key; detalhe devolve URLs de leitura que baixam
// os bytes. Cobre também o aceite "crítico nok → rejected + blocked + eventos".
func TestPresignConstraints(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()

	photoBytes := []byte("jpeg-sintético-do-freio")
	photoSHA := fakeSHA("foto-freio")
	sigBytes := []byte("png-da-assinatura")
	sigSHA := fakeSHA("assinatura")

	items := []map[string]any{
		{"section_code": "cabine", "item_code": "freio_servico", "answer": "nok", "value_text": "pedal baixo"},
		{"section_code": "cabine", "item_code": "luzes", "answer": "ok"},
	}
	clCritical := mkChecklist(t, fx, fx.vehicleAID, time.Date(2026, 11, 4, 8, 0, 0, 0, time.UTC), items)
	cl := clCritical
	// foto obrigatória do freio + assinatura
	cl["photos"] = []any{map[string]any{
		"client_photo_id": uuid.Must(uuid.NewV7()).String(), "item_code": "freio_servico",
		"sha256": photoSHA, "bytes": len(photoBytes), "content_type": "image/jpeg",
		"taken_at": "2026-11-04T08:15:10Z",
	}}
	cl["signature"] = map[string]any{"sha256": sigSHA, "bytes": len(sigBytes), "content_type": "image/png"}
	sum, err := checklist.PayloadHash(stripHash(cl))
	require.NoError(t, err)
	cl["payload_hash"] = hex.EncodeToString(sum[:])

	r := postBatch(t, env, fx.inspectorTok, mkBatch(t, fx.inspectorDev, cl))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	br := parseBatchResult(t, r.body)
	require.Len(t, br.Accepted, 1)
	require.Equal(t, "rejected", br.Accepted[0].Result, "nok crítico → rejected")
	checklistID := br.Accepted[0].ID

	// veículo bloqueado + 3 eventos + auditoria do bloqueio automático
	var status string
	require.NoError(t, env.admin.QueryRow(ctx,
		`select status from vehicles where id = $1`, fx.vehicleAID).Scan(&status))
	require.Equal(t, "blocked", status, "blocks_vehicle_on_nok bloqueia o veículo")
	var cnt int
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from events where type = 'checklist.submitted'`).Scan(&cnt))
	require.Equal(t, 1, cnt)
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from events where type = 'nonconformity.opened'`).Scan(&cnt))
	require.Equal(t, 1, cnt)
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from events where type = 'vehicle.blocked' and aggregate_id = $1`, fx.vehicleAID).Scan(&cnt))
	require.Equal(t, 1, cnt)
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from audit_log where action = 'checklist.vehicle_block_auto'`).Scan(&cnt))
	require.Equal(t, 1, cnt)

	// presign: content_type inválido → 400 (validator)
	r = doReq(t, env, http.MethodPost, "/v1/photos/presign",
		map[string]any{"photos": []any{map[string]any{
			"sha256": photoSHA, "bytes": len(photoBytes), "content_type": "image/gif"}}},
		bearerHdrs(fx.inspectorTok))
	require.Equal(t, http.StatusBadRequest, r.status, string(r.body))

	// presign: bytes > 2 MiB → 400 (validator)
	r = doReq(t, env, http.MethodPost, "/v1/photos/presign",
		map[string]any{"photos": []any{map[string]any{
			"sha256": photoSHA, "bytes": 2097153, "content_type": "image/jpeg"}}},
		bearerHdrs(fx.inspectorTok))
	require.Equal(t, http.StatusBadRequest, r.status, string(r.body))

	// presign: foto não declarada → 400 de domínio
	r = doReq(t, env, http.MethodPost, "/v1/photos/presign",
		map[string]any{"photos": []any{map[string]any{
			"sha256": fakeSHA("foto-fantasma"), "bytes": 10, "content_type": "image/jpeg"}}},
		bearerHdrs(fx.inspectorTok))
	require.Equal(t, http.StatusBadRequest, r.status, string(r.body))

	// presign válido (foto + assinatura no mesmo lote)
	r = doReq(t, env, http.MethodPost, "/v1/photos/presign",
		map[string]any{"photos": []any{
			map[string]any{"sha256": photoSHA, "bytes": len(photoBytes), "content_type": "image/jpeg"},
			map[string]any{"sha256": sigSHA, "bytes": len(sigBytes), "content_type": "image/png"},
		}}, bearerHdrs(fx.inspectorTok))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var pre struct {
		Uploads []struct {
			UploadURL string            `json:"upload_url"`
			ObjectKey string            `json:"object_key"`
			Headers   map[string]string `json:"headers"`
		} `json:"uploads"`
	}
	require.NoError(t, json.Unmarshal(r.body, &pre))
	require.Len(t, pre.Uploads, 2)
	require.Contains(t, pre.Uploads[0].ObjectKey, "."+extOf("image/jpeg"))
	require.Contains(t, pre.Uploads[1].ObjectKey, ".png")

	// PUT real no S3 com os headers exatos
	putBytes(t, pre.Uploads[0].UploadURL, pre.Uploads[0].Headers, photoBytes)
	putBytes(t, pre.Uploads[1].UploadURL, pre.Uploads[1].Headers, sigBytes)

	// PUT com Content-Length divergente → S3 recusa (assinatura exata)
	badReq, err := http.NewRequest(http.MethodPut, pre.Uploads[0].UploadURL, bytes.NewReader(append(photoBytes, 0x00)))
	require.NoError(t, err)
	badReq.Header.Set("Content-Type", "image/jpeg")
	badResp, err := http.DefaultClient.Do(badReq)
	require.NoError(t, err)
	_ = badResp.Body.Close()
	require.GreaterOrEqual(t, badResp.StatusCode, 400, "divergência de bytes deve falhar no S3")

	// confirm (2× → idempotente, um só evento)
	keys := []string{pre.Uploads[0].ObjectKey, pre.Uploads[1].ObjectKey}
	for i := 0; i < 2; i++ {
		r = doReq(t, env, http.MethodPost, "/v1/photos/confirm",
			map[string]any{"object_keys": keys}, bearerHdrs(fx.inspectorTok))
		require.Equal(t, http.StatusNoContent, r.status, "confirm %d: %s", i+1, string(r.body))
	}
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from events where type = 'photo.uploaded'`).Scan(&cnt))
	require.Equal(t, 1, cnt, "só a foto (não a assinatura) emite photo.uploaded, uma vez")
	var photoStatus string
	require.NoError(t, env.admin.QueryRow(ctx,
		`select status from checklist_photos where tenant_id = $1`, fx.tenantA).Scan(&photoStatus))
	require.Equal(t, "uploaded", photoStatus)

	// confirm de chave desconhecida → 400
	r = doReq(t, env, http.MethodPost, "/v1/photos/confirm",
		map[string]any{"object_keys": []string{"t/x/c/y/z.jpg"}}, bearerHdrs(fx.inspectorTok))
	require.Equal(t, http.StatusBadRequest, r.status, string(r.body))

	// detalhe: URLs assinadas de leitura baixam os bytes originais
	adminCookie, _ := loginWeb(t, env, fx.admin.email)
	r = doReq(t, env, http.MethodGet, "/v1/checklists/"+checklistID, nil,
		map[string]string{"Cookie": "kx_session=" + adminCookie})
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var detail struct {
		Checklist struct {
			Result       string  `json:"result"`
			SignatureURL *string `json:"signature_url"`
			PayloadHash  *string `json:"payload_hash"`
		} `json:"checklist"`
		Photos []struct {
			ObjectKey string  `json:"object_key"`
			URL       *string `json:"url"`
			Status    string  `json:"status"`
		} `json:"photos"`
		Nonconformities []struct {
			ItemCode string  `json:"item_code"`
			Severity string  `json:"severity"`
			Category *string `json:"nc_category_code"`
		} `json:"nonconformities"`
	}
	require.NoError(t, json.Unmarshal(r.body, &detail))
	require.Equal(t, "rejected", detail.Checklist.Result)
	require.Len(t, detail.Photos, 1)
	require.Equal(t, "uploaded", detail.Photos[0].Status)
	require.NotNil(t, detail.Photos[0].URL, "foto do detalhe tem URL assinada")
	require.NotNil(t, detail.Checklist.SignatureURL, "assinatura tem URL assinada")
	require.NotNil(t, detail.Checklist.PayloadHash)
	require.Len(t, detail.Nonconformities, 1)
	require.Equal(t, "freio_servico", detail.Nonconformities[0].ItemCode)
	require.Equal(t, "critical", detail.Nonconformities[0].Severity)

	downloaded := getBytes(t, *detail.Photos[0].URL)
	require.Equal(t, photoBytes, downloaded, "URL assinada baixa a foto original")
	downloaded = getBytes(t, *detail.Checklist.SignatureURL)
	require.Equal(t, sigBytes, downloaded, "URL assinada baixa a assinatura original")

	r = doReq(t, env, http.MethodGet, "/v1/checklists/"+checklistID+"/pdf", nil,
		map[string]string{"Cookie": "kx_session=" + adminCookie})
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	require.Equal(t, "application/pdf", r.headers.Get("Content-Type"))
	require.Equal(t, "%PDF-", string(r.body[:5]))
	require.Contains(t, string(r.body), *detail.Checklist.PayloadHash)

	r = doReq(t, env, http.MethodGet, "/v1/export/checklists.xlsx", nil,
		map[string]string{"Cookie": "kx_session=" + adminCookie})
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	workbook, err := excelize.OpenReader(bytes.NewReader(r.body))
	require.NoError(t, err)
	defer workbook.Close()
	// Layout novo da planilha (D-009 do teste de 18/11/2026): código curto da tela, coluna Formulário,
	// resultado em português e a aba Respostas com as respostas do checklist exportado.
	for cell, expected := range map[string]string{
		"A2": strings.ToUpper(checklistID[len(checklistID)-8:]), "F2": "Reprovado", "J2": "1", "K2": *detail.Checklist.PayloadHash,
	} {
		value, err := workbook.GetCellValue("Checklists", cell, excelize.Options{RawCellValue: true})
		require.NoError(t, err)
		require.Equal(t, expected, value, cell)
	}
	answerRows, err := workbook.GetRows("Respostas")
	require.NoError(t, err)
	require.Greater(t, len(answerRows), 1, "a aba Respostas traz as respostas do checklist exportado")

	bytesClient := kxs3.New(kxs3.Config{
		Endpoint: env.s3Endpoint, Bucket: testBucket, AccessKey: s3User, SecretKey: s3Pass,
	})
	backup := []byte("backup-diario")
	require.NoError(t, bytesClient.PutBytes(ctx, "test/backup.bin", "application/octet-stream", backup))
	stored, contentType, err := bytesClient.GetBytes(ctx, "test/backup.bin")
	require.NoError(t, err)
	require.Equal(t, "application/octet-stream", contentType)
	require.Equal(t, backup, stored)
}

func extOf(ct string) string {
	switch ct {
	case "image/jpeg":
		return "jpg"
	case "image/png":
		return "png"
	}
	return "webp"
}

func putBytes(t *testing.T, url string, headers map[string]string, data []byte) {
	t.Helper()
	req, err := http.NewRequest(http.MethodPut, url, bytes.NewReader(data))
	require.NoError(t, err)
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	resp, err := http.DefaultClient.Do(req)
	require.NoError(t, err)
	defer func() { _ = resp.Body.Close() }()
	require.Equal(t, http.StatusOK, resp.StatusCode, "PUT no presign deve ser aceito pelo S3")
}

func getBytes(t *testing.T, url string) []byte {
	t.Helper()
	resp, err := http.Get(url)
	require.NoError(t, err)
	defer func() { _ = resp.Body.Close() }()
	data, err := io.ReadAll(resp.Body)
	require.NoError(t, err)
	require.Equal(t, http.StatusOK, resp.StatusCode, "GET assinado deve funcionar")
	return data
}

// TestWorkOrderFromNC — manager cria OS a partir da NC: 201, NC → in_progress,
// evento work_order.created + auditoria; segunda tentativa → 409; PATCH
// resolved emite nonconformity.resolved e audita; inspector é 403 nas duas.
func TestWorkOrderFromNC(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()

	items := []map[string]any{
		{"section_code": "cabine", "item_code": "freio_servico", "answer": "ok"},
		{"section_code": "cabine", "item_code": "luzes", "answer": "nok"},
	}
	c1 := mkChecklist(t, fx, fx.vehicleAID, time.Date(2026, 11, 4, 8, 0, 0, 0, time.UTC), items)
	r := postBatch(t, env, fx.inspectorTok, mkBatch(t, fx.inspectorDev, c1))
	require.Equal(t, http.StatusOK, r.status, string(r.body))

	var ncID string
	require.NoError(t, env.admin.QueryRow(ctx,
		`select id from nonconformities where tenant_id = $1`, fx.tenantA).Scan(&ncID))

	mgrCookie, mgrCSRF := loginWeb(t, env, fx.manager.email)
	inspCookie, inspCSRF := loginWeb(t, env, fx.inspector.email)

	// inspector não cria OS nem edita NC (403)
	r = doReq(t, env, http.MethodPost, "/v1/nonconformities/"+ncID+"/work-order",
		map[string]any{"title": "Trocar luz"}, webHdrs(inspCookie, inspCSRF))
	require.Equal(t, http.StatusForbidden, r.status, string(r.body))
	r = doReq(t, env, http.MethodPatch, "/v1/nonconformities/"+ncID,
		map[string]any{"status": "resolved"}, webHdrs(inspCookie, inspCSRF))
	require.Equal(t, http.StatusForbidden, r.status, string(r.body))

	// manager cria a OS
	r = doReq(t, env, http.MethodPost, "/v1/nonconformities/"+ncID+"/work-order",
		map[string]any{"title": "Trocar luz do farol", "note": "peça em estoque"}, webHdrs(mgrCookie, mgrCSRF))
	require.Equal(t, http.StatusCreated, r.status, string(r.body))
	var wo struct {
		ID         string  `json:"id"`
		Status     string  `json:"status"`
		SourceNcID *string `json:"source_nc_id"`
	}
	require.NoError(t, json.Unmarshal(r.body, &wo))
	require.Equal(t, "open", wo.Status)
	require.NotNil(t, wo.SourceNcID)
	require.Equal(t, ncID, *wo.SourceNcID)

	var ncStatus, ncWO string
	require.NoError(t, env.admin.QueryRow(ctx,
		`select status, work_order_id::text from nonconformities where id = $1`, ncID).Scan(&ncStatus, &ncWO))
	require.Equal(t, "in_progress", ncStatus, "NC vinculada vai para in_progress")
	require.Equal(t, wo.ID, ncWO)

	// O.S. de verdade: a OS é uma linha de service_orders (mesmo id), de origem interna, com
	// histórico; nada é gravado em work_orders
	var soStep, soOrigin, soTitle, soNote, soNC string
	require.NoError(t, env.admin.QueryRow(ctx,
		`select step, origin, title, note, nc_id::text from service_orders where id = $1`, wo.ID).
		Scan(&soStep, &soOrigin, &soTitle, &soNote, &soNC))
	require.Equal(t, "open", soStep)
	require.Equal(t, "internal", soOrigin)
	require.Equal(t, "Trocar luz do farol", soTitle)
	require.Equal(t, "peça em estoque", soNote)
	require.Equal(t, ncID, soNC)
	var cnt int
	require.NoError(t, env.admin.QueryRow(ctx, `select count(*) from work_orders`).Scan(&cnt))
	require.Equal(t, 0, cnt, "work_orders não recebe mais escrita")
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from service_order_history where service_order_id = $1 and kind = 'created'`, wo.ID).Scan(&cnt))
	require.Equal(t, 1, cnt)

	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from events where type = 'work_order.created'`).Scan(&cnt))
	require.Equal(t, 1, cnt)
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from audit_log where action = 'checklist.work_order_create'`).Scan(&cnt))
	require.Equal(t, 1, cnt)

	// segunda OS para a mesma NC → 409
	r = doReq(t, env, http.MethodPost, "/v1/nonconformities/"+ncID+"/work-order",
		map[string]any{"title": "Outra OS"}, webHdrs(mgrCookie, mgrCSRF))
	require.Equal(t, http.StatusConflict, r.status, string(r.body))

	// resolve (in_progress → resolved) com evento + auditoria
	r = doReq(t, env, http.MethodPatch, "/v1/nonconformities/"+ncID,
		map[string]any{"status": "resolved", "note": "luz trocada"}, webHdrs(mgrCookie, mgrCSRF))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from events where type = 'nonconformity.resolved'`).Scan(&cnt))
	require.Equal(t, 1, cnt)
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from audit_log where action = 'checklist.nc_update'`).Scan(&cnt))
	require.Equal(t, 1, cnt)

	// transição inválida (resolved → dismissed) → 409; dismissed sem nota → 400
	r = doReq(t, env, http.MethodPatch, "/v1/nonconformities/"+ncID,
		map[string]any{"status": "dismissed", "note": "tarde demais"}, webHdrs(mgrCookie, mgrCSRF))
	require.Equal(t, http.StatusConflict, r.status, string(r.body))

	// NC nova para testar dismissed: exige note (400 sem) e emite .dismissed
	c2 := mkChecklist(t, fx, fx.vehicleBID, time.Date(2026, 11, 4, 9, 0, 0, 0, time.UTC), items)
	r = postBatch(t, env, fx.inspectorTok, mkBatch(t, fx.inspectorDev, c2))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var nc2 string
	require.NoError(t, env.admin.QueryRow(ctx,
		`select id from nonconformities where tenant_id = $1 and status = 'open'`, fx.tenantA).Scan(&nc2))
	r = doReq(t, env, http.MethodPatch, "/v1/nonconformities/"+nc2,
		map[string]any{"status": "dismissed"}, webHdrs(mgrCookie, mgrCSRF))
	require.Equal(t, http.StatusBadRequest, r.status, string(r.body))
	r = doReq(t, env, http.MethodPatch, "/v1/nonconformities/"+nc2,
		map[string]any{"status": "dismissed", "note": "falso positivo"}, webHdrs(mgrCookie, mgrCSRF))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from events where type = 'nonconformity.dismissed'`).Scan(&cnt))
	require.Equal(t, 1, cnt)

	// NC inexistente → 404; de outro tenant → 404 (RLS)
	r = doReq(t, env, http.MethodGet, "/v1/nonconformities/"+uuid.NewString(), nil,
		map[string]string{"Cookie": "kx_session=" + mgrCookie})
	require.Equal(t, http.StatusNotFound, r.status, string(r.body))
	outCookie, _ := loginWeb(t, env, fx.outsider.email)
	r = doReq(t, env, http.MethodGet, "/v1/nonconformities/"+ncID, nil,
		map[string]string{"Cookie": "kx_session=" + outCookie})
	require.Equal(t, http.StatusNotFound, r.status, string(r.body))
}

// TestDeviceRateLimit — 60 batches/min por device (Parte 6.3): o 61º no mesmo
// minuto recebe 429 com RateLimit-* e Retry-After.
func TestDeviceRateLimit(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)

	c1 := mkChecklist(t, fx, fx.vehicleAID, time.Date(2026, 11, 4, 8, 0, 0, 0, time.UTC), okItems())
	body := mkBatch(t, fx.inspectorDev, c1)

	var last httpResp
	for i := 0; i < 61; i++ {
		last = postBatch(t, env, fx.inspectorTok, body)
		if i < 60 {
			require.Equal(t, http.StatusOK, last.status, "request %d dentro do limite", i+1)
		}
	}
	require.Equal(t, http.StatusTooManyRequests, last.status, "61º batch no minuto → 429")
	require.Equal(t, "60", last.headers.Get("RateLimit-Limit"))
	require.NotEmpty(t, last.headers.Get("Retry-After"))
	require.Contains(t, string(last.body), "rate_limited")

	// limite é por device: outro device (outro login mobile) continua aceito
	tok2, _ := loginMobile(t, env, fx.inspector.email)
	var dev2 uuid.UUID
	require.NoError(t, env.admin.QueryRow(context.Background(),
		`select id from devices where user_id = $1 order by created_at desc limit 1`, fx.inspector.id).Scan(&dev2))
	body2 := mkBatch(t, dev2, mkChecklist(t, fx, fx.vehicleBID, time.Date(2026, 11, 4, 8, 0, 0, 0, time.UTC), okItems()))
	r := postBatch(t, env, tok2, body2)
	require.Equal(t, http.StatusOK, r.status, "device diferente tem limite próprio: %s", string(r.body))
}

// TestHashMismatch — payload_hash divergente do JCS recomputado → 422 e zero
// persistência (decisão #15).
func TestHashMismatch(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()

	c1 := mkChecklist(t, fx, fx.vehicleAID, time.Date(2026, 11, 4, 8, 0, 0, 0, time.UTC), okItems())
	c1["payload_hash"] = fakeSHA("hash-errado") // adultera depois de calcular
	r := postBatch(t, env, fx.inspectorTok, mkBatch(t, fx.inspectorDev, c1))
	require.Equal(t, 422, r.status, string(r.body))
	require.Contains(t, string(r.body), "payload_hash_mismatch")

	var cnt int
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*) from checklists where tenant_id = $1`, fx.tenantA).Scan(&cnt))
	require.Equal(t, 0, cnt, "hash divergente não persiste nada")
}

// TestAuthzAndScope — matriz de papéis da Parte 6.2 nas rotas da etapa:
// viewer/manager não submetem batch (403); inspector lê só os próprios;
// manager/viewer leem o tenant; outsider não vê nada (lista vazia, 404 no
// detalhe); inspector não lê NCs (403).
func TestAuthzAndScope(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()

	// inspector submete 2 checklists
	c1 := mkChecklist(t, fx, fx.vehicleAID, time.Date(2026, 11, 4, 8, 0, 0, 0, time.UTC), okItems())
	c2 := mkChecklist(t, fx, fx.vehicleAID, time.Date(2026, 11, 4, 9, 0, 0, 0, time.UTC),
		[]map[string]any{
			{"section_code": "cabine", "item_code": "freio_servico", "answer": "ok"},
			{"section_code": "cabine", "item_code": "luzes", "answer": "nok"},
		})
	r := postBatch(t, env, fx.inspectorTok, mkBatch(t, fx.inspectorDev, c1, c2))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	br := parseBatchResult(t, r.body)
	require.Len(t, br.Accepted, 2)
	checklistID := br.Accepted[0].ID

	// viewer e manager NÃO submetem batch
	for _, u := range []fxUser{fx.viewer, fx.manager} {
		tok, _ := loginMobile(t, env, u.email)
		var dev uuid.UUID
		require.NoError(t, env.admin.QueryRow(ctx,
			`select id from devices where user_id = $1 limit 1`, u.id).Scan(&dev))
		r := postBatch(t, env, tok, mkBatch(t, dev,
			mkChecklist(t, fx, fx.vehicleAID, time.Date(2026, 11, 4, 10, 0, 0, 0, time.UTC), okItems())))
		require.Equal(t, http.StatusForbidden, r.status, "%s não pode submeter batch", u.email)
	}

	// lista como inspector: só os próprios (2)
	r = doReq(t, env, http.MethodGet, "/v1/checklists", nil, bearerHdrs(fx.inspectorTok))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var page struct {
		Items []struct {
			ID            string `json:"id"`
			InspectorName string `json:"inspector_name"`
			VehiclePlate  string `json:"vehicle_plate"`
			UnitName      string `json:"unit_name"`
		} `json:"items"`
		NextCursor *string `json:"next_cursor"`
	}
	require.NoError(t, json.Unmarshal(r.body, &page))
	require.Len(t, page.Items, 2, "inspector vê os 2 próprios checklists")
	require.Equal(t, "Inspector A", page.Items[0].InspectorName)
	require.Equal(t, "ABC1D23", page.Items[0].VehiclePlate)
	require.Equal(t, "Unidade 1", page.Items[0].UnitName)

	// lista como admin (web): também os 2
	adminCookie, _ := loginWeb(t, env, fx.admin.email)
	r = doReq(t, env, http.MethodGet, "/v1/checklists", nil, map[string]string{"Cookie": "kx_session=" + adminCookie})
	require.Equal(t, http.StatusOK, r.status)
	var page2 struct {
		Items []struct {
			ID string `json:"id"`
		} `json:"items"`
	}
	require.NoError(t, json.Unmarshal(r.body, &page2))
	require.Len(t, page2.Items, 2)

	// filtro por resultado
	r = doReq(t, env, http.MethodGet, "/v1/checklists?result=approved_with_restrictions", nil,
		map[string]string{"Cookie": "kx_session=" + adminCookie})
	require.Equal(t, http.StatusOK, r.status)
	require.NoError(t, json.Unmarshal(r.body, &page2))
	require.Len(t, page2.Items, 1, "só um teve luzes nok")

	// outsider: lista vazia e detalhe 404
	outCookie, _ := loginWeb(t, env, fx.outsider.email)
	r = doReq(t, env, http.MethodGet, "/v1/checklists", nil, map[string]string{"Cookie": "kx_session=" + outCookie})
	require.Equal(t, http.StatusOK, r.status)
	require.NoError(t, json.Unmarshal(r.body, &page2))
	require.Empty(t, page2.Items)
	r = doReq(t, env, http.MethodGet, "/v1/checklists/"+checklistID, nil,
		map[string]string{"Cookie": "kx_session=" + outCookie})
	require.Equal(t, http.StatusNotFound, r.status, "detalhe de outro tenant → 404")

	// inspector não lê NCs; manager lê
	r = doReq(t, env, http.MethodGet, "/v1/nonconformities", nil, bearerHdrs(fx.inspectorTok))
	require.Equal(t, http.StatusForbidden, r.status, string(r.body))
	mgrCookie, _ := loginWeb(t, env, fx.manager.email)
	r = doReq(t, env, http.MethodGet, "/v1/nonconformities", nil, map[string]string{"Cookie": "kx_session=" + mgrCookie})
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var ncPage struct {
		Items []struct {
			ItemCode     string `json:"item_code"`
			VehiclePlate string `json:"vehicle_plate"`
			Category     string `json:"nc_category_code"`
			UnitName     string `json:"unit_name"`
		} `json:"items"`
	}
	require.NoError(t, json.Unmarshal(r.body, &ncPage))
	require.Len(t, ncPage.Items, 1)
	require.Equal(t, "luzes", ncPage.Items[0].ItemCode)
	require.Equal(t, "ABC1D23", ncPage.Items[0].VehiclePlate)
	require.Equal(t, "ELETRICA", ncPage.Items[0].Category)
	require.Equal(t, "Unidade 1", ncPage.Items[0].UnitName)

	// detalhe do checklist por outro inspector (criado agora) → 404
	insp2 := createUser(t, env, "inspector2@tenant-a.com", "Inspector 2")
	addMembership(t, env, insp2.id, "tenant", fx.tenantA, &fx.tenantA, "inspector")
	tok2, _ := loginMobile(t, env, insp2.email)
	r = doReq(t, env, http.MethodGet, "/v1/checklists/"+checklistID, nil, bearerHdrs(tok2))
	require.Equal(t, http.StatusNotFound, r.status, "inspector não vê checklist alheio")
	// e a própria lista vem vazia
	r = doReq(t, env, http.MethodGet, "/v1/checklists", nil, bearerHdrs(tok2))
	require.Equal(t, http.StatusOK, r.status)
	require.NoError(t, json.Unmarshal(r.body, &page))
	require.Empty(t, page.Items)
}

// TestExportMe — /me/export inclui os checklists do titular (Parte 6.5).
func TestExportMe(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)

	c1 := mkChecklist(t, fx, fx.vehicleAID, time.Date(2026, 11, 4, 8, 0, 0, 0, time.UTC), okItems())
	r := postBatch(t, env, fx.inspectorTok, mkBatch(t, fx.inspectorDev, c1))
	require.Equal(t, http.StatusOK, r.status, string(r.body))

	r = doReq(t, env, http.MethodGet, "/v1/me/export", nil, bearerHdrs(fx.inspectorTok))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var export struct {
		User struct {
			Email string `json:"email"`
		} `json:"user"`
		Checklists []struct {
			ID     string `json:"id"`
			Result string `json:"result"`
		} `json:"checklists"`
	}
	require.NoError(t, json.Unmarshal(r.body, &export))
	require.Equal(t, fx.inspector.email, export.User.Email)
	require.Len(t, export.Checklists, 1, "export traz o checklist do titular")
	require.Equal(t, "approved", export.Checklists[0].Result)

	// manager não submeteu nada → export sem checklists
	mgrCookie, _ := loginWeb(t, env, fx.manager.email)
	r = doReq(t, env, http.MethodGet, "/v1/me/export", nil, map[string]string{"Cookie": "kx_session=" + mgrCookie})
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	require.NoError(t, json.Unmarshal(r.body, &export))
	require.Empty(t, export.Checklists)
}
