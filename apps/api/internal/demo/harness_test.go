package demo_test

// Harness de integração da Etapa 7 — testcontainers Postgres 17 + Redis 7 +
// RustFS (S3 real para presign/PUT/confirm), mesmo padrão das Etapas 4–6.
// O mux é montado por identity.NewMux com o módulo demo, igual ao main.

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

	kxdb "kxfleet/api/db"
	"kxfleet/api/internal/catalog"
	"kxfleet/api/internal/checklist"
	"kxfleet/api/internal/demo"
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
	testSessionSecret   = "test-session-secret-key-32bytes!"
	testJWTSeedB64      = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY="
	testWebOrigin       = "http://localhost:5173"
	testFieldKeyB64     = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY="
	testBucket          = "kxfleet-test"
	s3User              = "rustfs"
	s3Pass              = "rustfs-secret"

	// volume do seed nos testes de integração (rápido; o volume completo é
	// validado local via `task seed`).
	testSeedScale = 1
	testSeedDays  = 8
)

type fakeMailQueue struct{}

func (fakeMailQueue) EnqueueEmail(_ context.Context, _ pgx.Tx, _, _ uuid.UUID, _, _ string) error {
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
	svc        *demo.Service
	cl         *checklist.Service
	runner     *metrics.Runner
	metricsSvc *metrics.Service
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
	mailer := fakeMailQueue{}
	s3Cfg := kxs3.Config{Endpoint: s3Endpoint, Bucket: testBucket, AccessKey: s3User, SecretKey: s3Pass}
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
	catSvc := catalog.NewService(catalog.Deps{
		Pools:     pools,
		MailQueue: mailer,
		Sessions:  idSvc,
		S3:        kxs3.New(s3Cfg),
		FieldKey:  fieldKey,
		Cfg:       catalog.Config{WebOrigin: testWebOrigin, DemoMode: true},
	})
	clSvc := checklist.NewService(checklist.Deps{Pools: pools, S3: kxs3.New(s3Cfg)})
	demoSvc := demo.NewService(demo.Deps{Pools: pools, CL: clSvc, S3: kxs3.New(s3Cfg)})

	metricsSvc := metrics.NewService(metrics.Deps{Pools: pools, Redis: rdb, S3: kxs3.New(s3Cfg)})
	alertEngine := metrics.NewAlertEngine(pools)
	notifSvc := notifications.NewService(notifications.Deps{
		Pools: pools, Email: notifications.NewEmailSender(true, ""), Push: notifications.NewExpoPushSender(""),
	})
	runner := metrics.NewRunner(pools, metricsSvc, alertEngine, notifSvc)
	runner.AddVolatile(metricsSvc.NewSSEForwarder())

	mux, err := identity.NewMux(idSvc, identity.MuxDeps{
		Catalog:       catalog.NewAPI(catSvc),
		Checklist:     checklist.NewAPI(clSvc),
		Metrics:       metrics.NewAPI(metricsSvc),
		Notifications: notifications.NewAPI(notifSvc),
		Demo:          demo.NewAPI(demoSvc, true),
		Stream:        metricsSvc.StreamHandler(),
		Readyz:        metricsSvc.ReadyzHandler(),
	})
	require.NoError(t, err)
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)

	return &testEnv{admin: admin, pools: pools, rdb: rdb, server: server, baseURL: server.URL,
		s3Endpoint: s3Endpoint, s3Client: s3Client, svc: demoSvc, cl: clSvc, runner: runner, metricsSvc: metricsSvc}
}

func roleURL(t *testing.T, adminURL, user, password string) string {
	t.Helper()
	u, err := url.Parse(adminURL)
	require.NoError(t, err)
	u.User = url.UserPassword(user, password)
	return u.String()
}

// seed roda o seed nos parâmetros de teste.
func (e *testEnv) seed(t *testing.T) *demo.SeedStats {
	t.Helper()
	stats, err := e.svc.Seed(context.Background(), demo.SeedOptions{Days: testSeedDays, Scale: testSeedScale})
	require.NoError(t, err)
	return stats
}

func (e *testEnv) count(t *testing.T, query string, args ...any) int64 {
	t.Helper()
	var n int64
	require.NoError(t, e.admin.QueryRow(context.Background(), query, args...).Scan(&n))
	return n
}

// ---- helpers HTTP -------------------------------------------------------------

type httpResp struct {
	status  int
	body    []byte
	cookies []*http.Cookie
}

func (e *testEnv) doReq(t *testing.T, method, path string, body any, hdrs map[string]string) httpResp {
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
	resp, err := http.DefaultClient.Do(req)
	require.NoError(t, err)
	defer func() { _ = resp.Body.Close() }()
	data, err := io.ReadAll(resp.Body)
	require.NoError(t, err)
	return httpResp{status: resp.StatusCode, body: data, cookies: resp.Cookies()}
}

func (e *testEnv) login(t *testing.T, email, password string) (string, string) {
	t.Helper()
	r := e.doReq(t, http.MethodPost, "/v1/auth/login",
		map[string]any{"email": email, "password": password}, nil)
	require.Equal(t, http.StatusOK, r.status, "login %s: %s", email, string(r.body))
	var lr struct {
		CsrfToken *string `json:"csrf_token"`
	}
	require.NoError(t, json.Unmarshal(r.body, &lr))
	require.NotNil(t, lr.CsrfToken)
	for _, c := range r.cookies {
		if c.Name == "kx_session" {
			return c.Value, *lr.CsrfToken
		}
	}
	require.FailNow(t, "cookie kx_session ausente no login")
	return "", ""
}

func webHdrs(cookie, csrf string) map[string]string {
	return map[string]string{"Cookie": "kx_session=" + cookie, "X-CSRF-Token": csrf}
}
