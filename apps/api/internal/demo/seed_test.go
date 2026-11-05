package demo_test

// seed_test.go — aceite TestSeedIdempotent (Parte 9, ETAPA 7): rodar o seed
// duas vezes não duplica nada, as partições default continuam vazias e o
// login do partner_admin continua válido. (TestSeedUsesComputeParity fica em
// parity_test.go, no package interno, sem ciclo de imports.)

import (
	"context"
	"net/http"
	"testing"

	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/demo"
)

// TestSeedIdempotent — seed 2×: contagens idênticas (nada duplicado) e o
// login do partner_admin continua válido.
func TestSeedIdempotent(t *testing.T) {
	env := newTestEnv(t)

	snapshot := func() map[string]int64 {
		return map[string]int64{
			"checklists":  env.count(t, `select count(*) from checklists`),
			"items":       env.count(t, `select count(*) from checklist_items`),
			"ncs":         env.count(t, `select count(*) from nonconformities`),
			"vehicles":    env.count(t, `select count(*) from vehicles`),
			"users":       env.count(t, `select count(*) from users`),
			"memberships": env.count(t, `select count(*) from memberships`),
			"events":      env.count(t, `select count(*) from events`),
			"photos":      env.count(t, `select count(*) from checklist_photos`),
		}
	}

	stats := env.seed(t)
	first := snapshot()

	// login do partner_admin válido após o primeiro seed
	cookie, _ := env.login(t, demo.PartnerAdminEmail, demo.PartnerAdminPassword)
	require.NotEmpty(t, cookie)
	// login de um admin de tenant também
	cookie2, _ := env.login(t, demo.TransnorteAdminEmail, demo.TransnortePassword)
	require.NotEmpty(t, cookie2)

	stats2 := env.seed(t)
	second := snapshot()
	require.Equal(t, first, second, "rodar o seed duas vezes não pode duplicar conteúdo")
	require.Equal(t, stats.Checklists, stats2.Checklists)
	require.Equal(t, int64(0), stats2.DefaultParts, "partition default continua vazia")

	// login do partner_admin continua válido depois do re-seed
	cookie3, _ := env.login(t, demo.PartnerAdminEmail, demo.PartnerAdminPassword)
	require.NotEmpty(t, cookie3)

	// fotos persistidas apenas no caminho real (últimos 7 dias, com NOK)
	require.Greater(t, first["photos"], int64(0), "caminho real deve persistir fotos")
	require.Greater(t, first["memberships"], int64(20), "inspetores por unidade + managers + admins + partner")

	// conteúdo de outro tenant do MESMO banco não é tocado: inserir um tenant
	// estranho antes do re-seed e conferir que sobrevive
	_, err := env.admin.Exec(context.Background(),
		`insert into partners (slug, name) values ('outro', 'Outro') on conflict do nothing`)
	require.NoError(t, err)
	_, err = env.admin.Exec(context.Background(),
		`insert into tenants (partner_id, slug, name)
		 select id, 'outro-tenant', 'Outro' from partners where slug = 'outro'`)
	require.NoError(t, err)
	env.seed(t)
	require.Equal(t, int64(1), env.count(t, `select count(*) from tenants where slug = 'outro-tenant'`),
		"purge não pode apagar conteúdo de outros parceiros")

	// endpoints demo exigem auth (sanity do mux com o módulo demo montado)
	r := env.doReq(t, http.MethodPost, "/v1/demo/seed", nil, nil)
	require.Equal(t, http.StatusUnauthorized, r.status)
}

// TestSeedBulkAggregates — os agregados gravados direto pelo histórico bulk
// (sem eventos, decisão #35) batem com o reconto das tabelas: totais por
// resultado, NCs abertas e resolvidas (resolução creditada no dia do
// resolved_at), totais por veículo.
func TestSeedBulkAggregates(t *testing.T) {
	env := newTestEnv(t)
	_, err := env.svc.Seed(context.Background(), demo.SeedOptions{Days: 30, Scale: 1})
	require.NoError(t, err)
	ctx := context.Background()

	cutoff := `date_trunc('day', now() - interval '7 days')`
	for slug, tid := range map[string]string{
		demo.TenantTransnorte: demoTenantID(t, env, "transnorte"),
		demo.TenantLogsul:     demoTenantID(t, env, "logsul"),
	} {
		var aggTotal, aggApproved, aggRestricted, aggRejected int64
		require.NoError(t, env.admin.QueryRow(ctx, `
			select coalesce(sum(total),0), coalesce(sum(approved),0),
			       coalesce(sum(approved_restricted),0), coalesce(sum(rejected),0)
			from agg_checklists_daily where tenant_id = $1 and day < `+cutoff, tid).
			Scan(&aggTotal, &aggApproved, &aggRestricted, &aggRejected))
		var dbTotal, dbApproved, dbRestricted, dbRejected int64
		require.NoError(t, env.admin.QueryRow(ctx, `
			select count(*),
			       count(*) filter (where result='approved'),
			       count(*) filter (where result='approved_with_restrictions'),
			       count(*) filter (where result='rejected')
			from checklists where tenant_id = $1 and completed_at < `+cutoff, tid).
			Scan(&dbTotal, &dbApproved, &dbRestricted, &dbRejected))
		require.Equal(t, dbTotal, aggTotal, "%s: agg total == checklists bulk", slug)
		require.Equal(t, dbApproved, aggApproved, "%s: approved", slug)
		require.Equal(t, dbRestricted, aggRestricted, "%s: approved_with_restrictions", slug)
		require.Equal(t, dbRejected, aggRejected, "%s: rejected", slug)

		var aggOpened, aggResolved int64
		require.NoError(t, env.admin.QueryRow(ctx, `
			select coalesce(sum(opened),0), coalesce(sum(resolved),0)
			from agg_nc_daily where tenant_id = $1`, tid).
			Scan(&aggOpened, &aggResolved))
		var dbOpened, dbResolved int64
		require.NoError(t, env.admin.QueryRow(ctx, `
			select count(*), count(*) filter (where resolved_at is not null)
			from nonconformities where tenant_id = $1 and completed_at < `+cutoff, tid).
			Scan(&dbOpened, &dbResolved))
		require.Equal(t, dbOpened, aggOpened, "%s: NCs abertas no histórico bulk", slug)
		require.Equal(t, dbResolved, aggResolved, "%s: resoluções creditadas (resolved_at)", slug)

		var aggVeh int64
		require.NoError(t, env.admin.QueryRow(ctx, `
			select coalesce(sum(total),0) from agg_vehicle_daily
			where tenant_id = $1 and day < `+cutoff, tid).Scan(&aggVeh))
		var dbLinks int64
		require.NoError(t, env.admin.QueryRow(ctx, `
			select count(*) from checklist_vehicles cv
			join checklists c on c.id = cv.checklist_id
			where cv.tenant_id = $1 and c.completed_at < `+cutoff, tid).Scan(&dbLinks))
		require.Equal(t, dbLinks, aggVeh, "%s: vínculos veículo×checklist no agg diário", slug)
	}
}

func demoTenantID(t *testing.T, env *testEnv, slug string) string {
	t.Helper()
	var id string
	require.NoError(t, env.admin.QueryRow(context.Background(),
		`select id::text from tenants where slug = $1`, slug).Scan(&id))
	return id
}
