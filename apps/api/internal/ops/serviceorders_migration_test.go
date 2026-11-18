package ops_test

// Teste 2 da SPEC "O.S. de verdade": as migrations 0040–0043 copiam work_orders para
// service_orders COM O MESMO id e situação equivalente; o down desfaz só a cópia e o up
// pode rodar de novo. Roda sobre um banco que já tem work_orders na versão 39.

import (
	"context"
	"database/sql"
	"testing"

	"github.com/jackc/pgx/v5"
	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"github.com/stretchr/testify/require"

	dbmigrations "kxfleet/api/db"
)

func TestWorkOrdersMigrationKeepsIDsAndIsReversible(t *testing.T) {
	ctx := context.Background()
	adminURL := startPostgres(t)
	t.Setenv("KXFLEET_API_DB_PASSWORD", testAPIPassword)
	t.Setenv("KXFLEET_WORKER_DB_PASSWORD", testWorkerPassword)
	t.Setenv("KXFLEET_MIGRATE_DB_PASSWORD", testMigratePassword)

	goose.SetBaseFS(dbmigrations.Migrations)
	require.NoError(t, goose.SetDialect("postgres"))
	conn, err := sql.Open("pgx", adminURL)
	require.NoError(t, err)
	t.Cleanup(func() { _ = conn.Close() })
	require.NoError(t, goose.UpTo(conn, "migrations", 39))

	admin, err := pgx.Connect(ctx, adminURL)
	require.NoError(t, err)
	t.Cleanup(func() { _ = admin.Close(ctx) })
	one := func(query string, args ...any) string {
		t.Helper()
		var id string
		require.NoError(t, admin.QueryRow(ctx, query, args...).Scan(&id))
		return id
	}

	partner := one(`insert into partners (slug, name) values ('p-mig', 'P') returning id::text`)
	tenant := one(`insert into tenants (partner_id, slug, name) values ($1, 'mig', 'Mig') returning id::text`, partner)
	user := one(`insert into users (email, name) values ('mig@os.test', 'Mig') returning id::text`)
	vehicle := one(`insert into vehicles (tenant_id, plate, kind) values ($1, 'MIG1A23', 'truck') returning id::text`, tenant)
	cat := one(`insert into nc_categories (tenant_id, code, label) values ($1, 'FREIOS', 'Freios') returning id::text`, tenant)
	nc := func(item string, withCat bool) string {
		if withCat {
			return one(`insert into nonconformities (tenant_id, checklist_id, completed_at, vehicle_id, item_code, severity, nc_category_id)
			            values ($1, gen_random_uuid(), now(), $2, $3, 'high', $4) returning id::text`, tenant, vehicle, item, cat)
		}
		return one(`insert into nonconformities (tenant_id, checklist_id, completed_at, vehicle_id, item_code, severity)
		            values ($1, gen_random_uuid(), now(), $2, $3, 'high') returning id::text`, tenant, vehicle, item)
	}
	ncCat, ncPlain, ncTaken := nc("a", true), nc("b", false), nc("c", false)
	wo := func(status, title string, source *string, doneAt bool) string {
		return one(`insert into work_orders (tenant_id, vehicle_id, source_nc_id, status, title, note, created_by, done_at)
		            values ($1, $2, $3::uuid, $4, $5, 'nota ' || $5, $6, case when $7 then now() else null end) returning id::text`,
			tenant, vehicle, source, status, title, user, doneAt)
	}
	woOpen := wo("open", "Aberta com categoria", &ncCat, false)
	woProgress := wo("in_progress", "Em andamento", &ncPlain, false)
	woDone := wo("done", "Concluída", nil, true)
	woCancelled := wo("cancelled", "Cancelada", nil, false)
	woSkipped := wo("open", "NC já tem O.S.", &ncTaken, false)
	// a NC "c" já tem O.S. em service_orders: a existente vale, a work_order não é copiada
	existing := one(`insert into service_orders (tenant_id, vehicle_id, title, nc_id) values ($1, $2, 'Já existia', $3) returning id::text`, tenant, vehicle, ncTaken)

	// a coluna nonconformities.work_order_id ainda aponta para work_orders
	_, err = admin.Exec(ctx, `update nonconformities set work_order_id = $1, status = 'in_progress' where id = $2`, woOpen, ncCat)
	require.NoError(t, err)

	require.NoError(t, goose.UpTo(conn, "migrations", 43))

	type row struct {
		Step, Title, Kind, Origin, Category string
		Note, NC                            *string
		Completed, Cancelled                bool
		Migrated                            bool
		CreatedBy                           *string
	}
	get := func(id string) (row, bool) {
		var r row
		err := admin.QueryRow(ctx, `select step, title, kind, origin, category, note, nc_id::text,
		                                    completed_at is not null, cancelled_at is not null,
		                                    migrated_from_work_order, created_by::text
		                              from service_orders where id = $1`, id).
			Scan(&r.Step, &r.Title, &r.Kind, &r.Origin, &r.Category, &r.Note, &r.NC, &r.Completed, &r.Cancelled, &r.Migrated, &r.CreatedBy)
		if err == pgx.ErrNoRows {
			return r, false
		}
		require.NoError(t, err)
		return r, true
	}

	r, ok := get(woOpen)
	require.True(t, ok, "mesmo id")
	require.Equal(t, "open", r.Step)
	require.Equal(t, "Aberta com categoria", r.Title)
	require.Equal(t, "corrective", r.Kind)
	require.Equal(t, "internal", r.Origin)
	require.Equal(t, "Freios", r.Category, "categoria da não conformidade")
	require.Equal(t, "nota Aberta com categoria", *r.Note)
	require.Equal(t, ncCat, *r.NC)
	require.Equal(t, user, *r.CreatedBy)
	require.True(t, r.Migrated)
	require.False(t, r.Completed)

	r, ok = get(woProgress)
	require.True(t, ok)
	require.Equal(t, "in_progress", r.Step)
	require.Equal(t, "Geral", r.Category, "sem categoria: Geral")

	r, ok = get(woDone)
	require.True(t, ok)
	require.Equal(t, "completed", r.Step)
	require.True(t, r.Completed, "completed_at = done_at")
	require.Nil(t, r.NC)

	r, ok = get(woCancelled)
	require.True(t, ok)
	require.Equal(t, "cancelled", r.Step)
	require.True(t, r.Cancelled)

	_, ok = get(woSkipped)
	require.False(t, ok, "NC que já tem service_orders não copia")
	r, ok = get(existing)
	require.True(t, ok)
	require.False(t, r.Migrated)

	var n int
	require.NoError(t, admin.QueryRow(ctx, `select count(*) from work_orders`).Scan(&n))
	require.Equal(t, 5, n, "work_orders não é apagada")
	// o vínculo da NC continua valendo com o id da O.S. (a chave estrangeira antiga saiu)
	var linked string
	require.NoError(t, admin.QueryRow(ctx, `select work_order_id::text from nonconformities where id = $1`, ncCat).Scan(&linked))
	require.Equal(t, woOpen, linked)

	// uma O.S. criada depois do up (id que work_orders não conhece) pode ser ligada à NC
	fresh := one(`insert into service_orders (tenant_id, vehicle_id, title) values ($1, $2, 'Nova') returning id::text`, tenant, vehicle)
	_, err = admin.Exec(ctx, `update nonconformities set work_order_id = $1 where id = $2`, fresh, ncPlain)
	require.NoError(t, err)

	// down: desfaz só a cópia (e devolve a chave estrangeira antiga, soltando o vínculo da O.S. nova)
	require.NoError(t, goose.DownTo(conn, "migrations", 39))
	for _, id := range []string{woOpen, woProgress, woDone, woCancelled} {
		var exists bool
		require.NoError(t, admin.QueryRow(ctx, `select exists (select 1 from service_orders where id = $1)`, id).Scan(&exists))
		require.False(t, exists, "o down remove as linhas copiadas")
	}
	require.NoError(t, admin.QueryRow(ctx, `select count(*) from work_orders`).Scan(&n))
	require.Equal(t, 5, n)
	require.NoError(t, admin.QueryRow(ctx, `select count(*) from service_orders`).Scan(&n))
	require.Equal(t, 2, n, "ficam a que já existia e a criada depois do up")
	require.NoError(t, admin.QueryRow(ctx, `select work_order_id::text from nonconformities where id = $1`, ncCat).Scan(&linked))
	require.Equal(t, woOpen, linked, "vínculo com work_orders preservado")
	var dangling *string
	require.NoError(t, admin.QueryRow(ctx, `select work_order_id::text from nonconformities where id = $1`, ncPlain).Scan(&dangling))
	require.Nil(t, dangling, "vínculo com O.S. que work_orders não conhece é solto")

	// e o up roda de novo
	require.NoError(t, goose.Up(conn, "migrations"))
	require.NoError(t, admin.QueryRow(ctx, `select count(*) from service_orders where migrated_from_work_order`).Scan(&n))
	require.Equal(t, 4, n)
}
