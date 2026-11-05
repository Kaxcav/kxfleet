package demo_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	awss3 "github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/demo"
)

func TestSeedPreservesSharedUserAndPartnerAdmin(t *testing.T) {
	env := newTestEnv(t)
	env.seed(t)
	ctx := context.Background()

	var sharedID, partnerAdminID string
	var adminCreatedAt time.Time
	require.NoError(t, env.admin.QueryRow(ctx,
		`select id::text from users where email = 'insp01@transnorte.demo'`).Scan(&sharedID))
	require.NoError(t, env.admin.QueryRow(ctx,
		`select id::text, created_at from users where email = $1`, demo.PartnerAdminEmail).
		Scan(&partnerAdminID, &adminCreatedAt))

	externalPartner, externalTenant := uuid.New(), uuid.New()
	externalDevice, externalAuth, externalRefresh := uuid.New(), uuid.New(), uuid.New()
	_, err := env.admin.Exec(ctx, `insert into partners (id, slug, name) values ($1, 'external-shared', 'External')`, externalPartner)
	require.NoError(t, err)
	_, err = env.admin.Exec(ctx, `insert into tenants (id, partner_id, slug, name)
		values ($1, $2, 'external-shared-tenant', 'External Tenant')`, externalTenant, externalPartner)
	require.NoError(t, err)
	_, err = env.admin.Exec(ctx, `insert into memberships (user_id, scope_type, scope_id, tenant_id, role)
		values ($1, 'tenant', $2, $2, 'viewer')`, sharedID, externalTenant)
	require.NoError(t, err)
	_, err = env.admin.Exec(ctx, `insert into devices (id, user_id, tenant_id, platform, app_version)
		values ($1, $2, $3, 'android', 'external')`, externalDevice, sharedID, externalTenant)
	require.NoError(t, err)
	_, err = env.admin.Exec(ctx, `insert into auth_tokens (id, user_id, kind, token_hash, tenant_id, expires_at)
		values ($1, $2, 'reset', gen_random_bytes(32), $3, now() + interval '1 hour')`, externalAuth, sharedID, externalTenant)
	require.NoError(t, err)
	_, err = env.admin.Exec(ctx, `insert into refresh_tokens (id, user_id, device_id, family_id, token_hash, expires_at)
		values ($1, $2, $3, $4, gen_random_bytes(32), now() + interval '30 days')`,
		externalRefresh, sharedID, externalDevice, uuid.New())
	require.NoError(t, err)
	adminToken := uuid.New()
	_, err = env.admin.Exec(ctx, `insert into auth_tokens (id, user_id, kind, token_hash, expires_at)
		values ($1, $2, 'reset', gen_random_bytes(32), now() + interval '1 hour')`, adminToken, partnerAdminID)
	require.NoError(t, err)

	env.seed(t)

	for name, query := range map[string]string{
		"shared user":         `select count(*) from users where id = $1`,
		"external membership": `select count(*) from memberships where user_id = $1 and tenant_id = $2`,
		"external device":     `select count(*) from devices where id = $1`,
		"external auth":       `select count(*) from auth_tokens where id = $1`,
		"external refresh":    `select count(*) from refresh_tokens where id = $1`,
	} {
		switch name {
		case "shared user":
			require.Equal(t, int64(1), env.count(t, query, sharedID), name)
		case "external membership":
			require.Equal(t, int64(1), env.count(t, query, sharedID, externalTenant), name)
		case "external device":
			require.Equal(t, int64(1), env.count(t, query, externalDevice), name)
		case "external auth":
			require.Equal(t, int64(1), env.count(t, query, externalAuth), name)
		case "external refresh":
			require.Equal(t, int64(1), env.count(t, query, externalRefresh), name)
		}
	}
	require.Equal(t, int64(1), env.count(t,
		`select count(*) from memberships m join tenants t on t.id = m.tenant_id
		 where m.user_id = $1 and t.slug = 'transnorte' and m.role = 'inspector'`, sharedID),
		"membership demo deve ser recriada sem duplicar a conta")
	require.Equal(t, int64(1), env.count(t,
		`select count(*) from devices d join tenants t on t.id = d.tenant_id
		 where d.user_id = $1 and t.slug = 'transnorte'`, sharedID))

	var gotAdminCreatedAt time.Time
	require.NoError(t, env.admin.QueryRow(ctx,
		`select created_at from users where id = $1`, partnerAdminID).Scan(&gotAdminCreatedAt))
	require.Equal(t, adminCreatedAt, gotAdminCreatedAt, "partner_admin não pode ser apagado e recriado")
	require.Equal(t, int64(1), env.count(t,
		`select count(*) from memberships where user_id = $1 and scope_type = 'partner' and role = 'partner_admin'`, partnerAdminID))
	require.Equal(t, int64(1), env.count(t, `select count(*) from auth_tokens where id = $1`, adminToken))
}

func TestSeedWithRunnerActiveKeepsAggregatesExact(t *testing.T) {
	env := newTestEnv(t)
	first := env.seed(t)
	ctx, stop := context.WithCancel(context.Background())
	runnerDone := make(chan error, 1)
	go func() { runnerDone <- env.runner.Run(ctx) }()
	waitRunnerDrained(t, env)

	second, err := env.svc.Seed(context.Background(), demo.SeedOptions{Days: testSeedDays, Scale: testSeedScale})
	require.NoError(t, err)
	require.Equal(t, first.Checklists, second.Checklists)
	waitRunnerDrained(t, env)
	stop()
	require.NoError(t, <-runnerDone)

	for slug, tid := range second.Tenants {
		var aggTotal, dbTotal int64
		require.NoError(t, env.admin.QueryRow(context.Background(),
			`select coalesce(sum(total), 0) from agg_checklists_daily where tenant_id = $1`, tid).Scan(&aggTotal))
		require.NoError(t, env.admin.QueryRow(context.Background(),
			`select count(*) from checklists where tenant_id = $1`, tid).Scan(&dbTotal))
		require.Equal(t, dbTotal, aggTotal, "%s: lote antigo não pode duplicar agregado", slug)

		var aggOpened, aggResolved, dbOpened, dbResolved int64
		require.NoError(t, env.admin.QueryRow(context.Background(),
			`select coalesce(sum(opened), 0), coalesce(sum(resolved), 0)
			 from agg_nc_daily where tenant_id = $1`, tid).Scan(&aggOpened, &aggResolved))
		require.NoError(t, env.admin.QueryRow(context.Background(),
			`select count(*), count(*) filter (where status in ('resolved', 'dismissed'))
			 from nonconformities where tenant_id = $1`, tid).Scan(&dbOpened, &dbResolved))
		require.Equal(t, dbOpened, aggOpened, "%s: aberturas de NC", slug)
		require.Equal(t, dbResolved, aggResolved, "%s: resoluções de NC", slug)
	}

	transnorte := second.Tenants[demo.TenantTransnorte]
	require.Equal(t, int64(3), env.count(t, `select count(*) from vehicles where tenant_id = $1 and status = 'blocked'`, transnorte))
	require.Equal(t, int64(3), env.count(t, `select count(*) from vehicle_state where tenant_id = $1 and blocked`, transnorte))
}

func waitRunnerDrained(t *testing.T, env *testEnv) {
	t.Helper()
	require.Eventually(t, func() bool {
		var drained bool
		err := env.admin.QueryRow(context.Background(), `
			with safe as (
			  select coalesce(max(seq), 0)::bigint as max_seq from events
			  where xmin::text::bigint < pg_snapshot_xmin(pg_current_snapshot())::text::bigint
			)
			select (select coalesce(max(last_seq), 0) from event_cursors where consumer = 'metrics') >= safe.max_seq
			   and (select coalesce(max(last_seq), 0) from event_cursors where consumer = 'alerts') >= safe.max_seq
			from safe`).Scan(&drained)
		return err == nil && drained
	}, 90*time.Second, 100*time.Millisecond, "runner deve drenar a nova geração")
}

func TestSeedStartLiveExclusionAcrossServices(t *testing.T) {
	env := newTestEnv(t)
	env.seed(t)
	other := demo.NewService(demo.Deps{Pools: env.pools, CL: env.cl})
	require.NoError(t, env.svc.StartLive(context.Background(), demo.LiveOptions{RatePerMin: 600, DurationMin: 1}))
	time.Sleep(250 * time.Millisecond)

	seedDone := make(chan error, 1)
	go func() {
		_, err := env.svc.Seed(context.Background(), demo.SeedOptions{Days: testSeedDays, Scale: testSeedScale})
		seedDone <- err
	}()
	require.Eventually(t, func() bool {
		err := other.StartLive(context.Background(), demo.LiveOptions{RatePerMin: 60, DurationMin: 1})
		if err == nil {
			other.StopLive()
			return false
		}
		return errors.Is(err, demo.ErrSeedRunning)
	}, 15*time.Second, 50*time.Millisecond, "advisory lock deve rejeitar live de outro serviço durante o seed")
	require.NoError(t, <-seedDone)

	tid := demoTenantID(t, env, demo.TenantTransnorte)
	before := env.count(t, `select count(*) from checklists where tenant_id = $1`, tid)
	time.Sleep(300 * time.Millisecond)
	require.Equal(t, before, env.count(t, `select count(*) from checklists where tenant_id = $1`, tid),
		"seed deve parar e drenar o injetor local")

	require.NoError(t, other.StartLive(context.Background(), demo.LiveOptions{RatePerMin: 60, DurationMin: 1}))
	other.StopLive()
}

func TestReseedDeletesOldS3ObjectsAfterCommit(t *testing.T) {
	env := newTestEnv(t)
	env.seed(t)
	first := objectKeys(t, env)
	require.NotEmpty(t, first)
	env.seed(t)
	second := objectKeys(t, env)
	require.NotEmpty(t, second)
	for key := range first {
		require.NotContains(t, second, key, "objeto da geração anterior deve ser removido")
	}
	require.Equal(t, databasePhotoKeys(t, env), second,
		"bucket e referências do banco devem convergir após o reseed")
}

func objectKeys(t *testing.T, env *testEnv) map[string]bool {
	t.Helper()
	out := map[string]bool{}
	pager := awss3.NewListObjectsV2Paginator(env.s3Client, &awss3.ListObjectsV2Input{Bucket: aws.String(testBucket)})
	for pager.HasMorePages() {
		page, err := pager.NextPage(context.Background())
		require.NoError(t, err)
		for _, obj := range page.Contents {
			if obj.Key != nil {
				out[*obj.Key] = true
			}
		}
	}
	return out
}

func databasePhotoKeys(t *testing.T, env *testEnv) map[string]bool {
	t.Helper()
	rows, err := env.admin.Query(context.Background(), `select object_key from checklist_photos`)
	require.NoError(t, err)
	defer rows.Close()
	out := map[string]bool{}
	for rows.Next() {
		var key string
		require.NoError(t, rows.Scan(&key))
		out[key] = true
	}
	require.NoError(t, rows.Err())
	return out
}

func TestSeedPreservesGlobalDevicesAndTokens(t *testing.T) {
	env := newTestEnv(t)
	env.seed(t)
	ctx := context.Background()

	var userID string
	require.NoError(t, env.admin.QueryRow(ctx,
		`select id::text from users where email = 'insp02@transnorte.demo'`).Scan(&userID))
	globalDevice, globalAuth, globalRefresh := uuid.New(), uuid.New(), uuid.New()
	_, err := env.admin.Exec(ctx, `insert into devices (id, user_id, platform, app_version)
		values ($1, $2, 'android', 'global')`, globalDevice, userID)
	require.NoError(t, err)
	_, err = env.admin.Exec(ctx, `insert into auth_tokens (id, user_id, kind, token_hash, expires_at)
		values ($1, $2, 'reset', gen_random_bytes(32), now() + interval '1 hour')`, globalAuth, userID)
	require.NoError(t, err)
	_, err = env.admin.Exec(ctx, `insert into refresh_tokens (id, user_id, device_id, family_id, token_hash, expires_at)
		values ($1, $2, $3, $4, gen_random_bytes(32), now() + interval '30 days')`,
		globalRefresh, userID, globalDevice, uuid.New())
	require.NoError(t, err)

	env.seed(t)

	require.Equal(t, int64(1), env.count(t, `select count(*) from users where id = $1`, userID))
	require.Equal(t, int64(1), env.count(t, `select count(*) from devices where id = $1`, globalDevice))
	require.Equal(t, int64(1), env.count(t, `select count(*) from auth_tokens where id = $1`, globalAuth))
	require.Equal(t, int64(1), env.count(t, `select count(*) from refresh_tokens where id = $1`, globalRefresh))
	require.Equal(t, int64(1), env.count(t, `select count(*) from memberships m join tenants t on t.id = m.tenant_id
		where m.user_id = $1 and t.slug = 'transnorte' and m.role = 'inspector'`, userID))
}
