package demo

// parity_test.go — aceite TestSeedUsesComputeParity (Parte 9, ETAPA 7):
// o modo bulk (COPY, usado no histórico) e o caminho real (IngestBatch,
// usado nos últimos 7 dias) produzem o MESMO result/payload_hash/itens/NCs
// para o mesmo checklist — ambos derivam do mesmo plano e da mesma função
// pura checklist.Compute. Package interno (sem identity): monta só Postgres
// + RustFS + pools + checklist.Service.

import (
	"context"
	"database/sql"
	"encoding/hex"
	"net/url"
	"testing"
	"time"

	awss3aws "github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/credentials"
	awss3 "github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"github.com/stretchr/testify/require"
	"github.com/testcontainers/testcontainers-go"
	tcpostgres "github.com/testcontainers/testcontainers-go/modules/postgres"
	"github.com/testcontainers/testcontainers-go/wait"

	kxdb "kxfleet/api/db"
	"kxfleet/api/internal/checklist"
	genapi "kxfleet/api/internal/gen/api"
	"kxfleet/api/internal/platform/db"
	kxs3 "kxfleet/api/internal/platform/s3"
)

type parityEnv struct {
	admin *pgx.Conn
	pools *db.Pools
	svc   *Service
	cl    *checklist.Service
}

func newParityEnv(t *testing.T) *parityEnv {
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

	t.Setenv("KXFLEET_API_DB_PASSWORD", "api-test-password")
	t.Setenv("KXFLEET_WORKER_DB_PASSWORD", "worker-test-password")
	t.Setenv("KXFLEET_MIGRATE_DB_PASSWORD", "migrate-test-password")
	goose.SetBaseFS(kxdb.Migrations)
	require.NoError(t, goose.SetDialect("postgres"))
	sqlConn, err := sql.Open("pgx", adminURL)
	require.NoError(t, err)
	require.NoError(t, goose.Up(sqlConn, "migrations"))
	_ = sqlConn.Close()

	s3Ctr, err := testcontainers.Run(ctx, "rustfs/rustfs:latest",
		testcontainers.WithExposedPorts("9000/tcp"),
		testcontainers.WithEnv(map[string]string{
			"RUSTFS_ACCESS_KEY": "rustfs",
			"RUSTFS_SECRET_KEY": "rustfs-secret",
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
	s3Client := awss3.NewFromConfig(awss3aws.Config{
		Region: "auto", Credentials: credentials.NewStaticCredentialsProvider("rustfs", "rustfs-secret", ""),
		BaseEndpoint: awss3aws.String(s3Endpoint),
	}, func(o *awss3.Options) { o.UsePathStyle = true })
	require.Eventually(t, func() bool {
		_, err := s3Client.CreateBucket(ctx, &awss3.CreateBucketInput{Bucket: awss3aws.String("kxfleet-test")})
		return err == nil
	}, 30*time.Second, 500*time.Millisecond)

	u, err := url.Parse(adminURL)
	require.NoError(t, err)
	apiURL := *u
	apiURL.User = url.UserPassword("kxfleet_api", "api-test-password")
	workerURL := *u
	workerURL.User = url.UserPassword("kxfleet_worker", "worker-test-password")
	pools, err := db.NewPools(ctx, apiURL.String(), workerURL.String())
	require.NoError(t, err)
	t.Cleanup(pools.Close)

	admin, err := pgx.Connect(ctx, adminURL)
	require.NoError(t, err)
	t.Cleanup(func() { _ = admin.Close(context.Background()) })

	s3Cfg := kxs3.Config{Endpoint: s3Endpoint, Bucket: "kxfleet-test", AccessKey: "rustfs", SecretKey: "rustfs-secret"}
	cl := checklist.NewService(checklist.Deps{Pools: pools, S3: kxs3.New(s3Cfg)})
	svc := NewService(Deps{Pools: pools, CL: cl, S3: kxs3.New(s3Cfg)})
	return &parityEnv{admin: admin, pools: pools, svc: svc, cl: cl}
}

func TestSeedUsesComputeParity(t *testing.T) {
	env := newParityEnv(t)
	ctx := context.Background()
	// relógio fixo compartilhado: o seed e a rederivação do plano precisam
	// do mesmo dayKey (tenant/trator/dia) para baterem ids e rng stream.
	opts := SeedOptions{Days: 8, Scale: 1, Now: time.Now().Truncate(time.Second)}
	_, err := env.svc.Seed(ctx, opts)
	require.NoError(t, err)

	// rederiva o mundo do seed (determinístico) e pega o plano do dia 7
	// (o único dia bulk com Days=8) do transnorte.
	world, err := buildTenantPlan(TenantTransnorte, TransnorteCadenceDays, TransnorteInspectors,
		TransnorteManagers, TransnorteTractors, TransnorteTrailers, opts)
	require.NoError(t, err)
	plans, err := world.dayPlans(7, opts, false)
	require.NoError(t, err)
	require.NotEmpty(t, plans)
	plan := plans[0]

	// o plano rederivado é exatamente o que o seed gravou em bulk
	var storedResult string
	var storedHash []byte
	require.NoError(t, env.admin.QueryRow(ctx,
		`select result, payload_hash from checklists where client_id = $1`, plan.ClientID).
		Scan(&storedResult, &storedHash))
	hash, err := plan.PayloadHash()
	require.NoError(t, err)
	require.Equal(t, plan.Result, storedResult, "result gravado pelo bulk == result do plano")
	require.Equal(t, hex.EncodeToString(storedHash), hex.EncodeToString(hash[:]),
		"payload_hash gravado pelo bulk == hash do plano")

	bulkItemRows := env.countWhere(t, `select count(*) from checklist_items where checklist_id = $1`, plan.ChecklistID)
	bulkNCRows := env.countWhere(t, `select count(*) from nonconformities where checklist_id = $1`, plan.ChecklistID)
	require.EqualValues(t, len(plan.Items), bulkItemRows)
	require.EqualValues(t, plan.NOKCount, bulkNCRows)

	// apaga a linha bulk (NCs primeiro — FK sem cascade) e reinsere pelo
	// caminho real IngestBatch
	_, err = env.admin.Exec(ctx, `delete from nonconformities where checklist_id = $1`, plan.ChecklistID)
	require.NoError(t, err)
	tag, err := env.admin.Exec(ctx, `delete from checklists where id = $1`, plan.ChecklistID)
	require.NoError(t, err)
	require.EqualValues(t, 1, tag.RowsAffected())

	principal := inspectorPrincipal(world.id, plan.Inspector)
	req := &genapi.SyncBatchRequest{
		ClientBatchId: uuid.New(),
		DeviceId:      plan.Inspector.DeviceID,
		Checklists:    []genapi.SyncChecklist{plan.SyncRequest(hash)},
	}
	res, err := env.cl.IngestBatch(ctx, principal, req)
	require.NoError(t, err)
	require.Empty(t, res.Rejected)
	require.Len(t, res.Accepted, 1)

	// o caminho real gravou o mesmo result/hash/itens/NCs
	var gotResult string
	var gotHash []byte
	require.NoError(t, env.admin.QueryRow(ctx,
		`select result, payload_hash from checklists where client_id = $1`, plan.ClientID).
		Scan(&gotResult, &gotHash))
	require.Equal(t, storedResult, gotResult, "result: caminho real == bulk")
	require.Equal(t, hex.EncodeToString(storedHash), hex.EncodeToString(gotHash),
		"payload_hash: caminho real == bulk")
	require.EqualValues(t, bulkItemRows, env.countWhere(t,
		`select count(*) from checklist_items where checklist_id = $1`, res.Accepted[0].Id))
	require.EqualValues(t, bulkNCRows, env.countWhere(t,
		`select count(*) from nonconformities where checklist_id = $1`, res.Accepted[0].Id))
}

func (e *parityEnv) countWhere(t *testing.T, query string, args ...any) int64 {
	t.Helper()
	var n int64
	require.NoError(t, e.admin.QueryRow(context.Background(), query, args...).Scan(&n))
	return n
}
