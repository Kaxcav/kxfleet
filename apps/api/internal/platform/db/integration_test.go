package db_test

// Testes de integração (testcontainers + Postgres 17).
//
// Critério de aceite da Etapa 2 — mas exigem Docker, que NÃO está disponível
// na máquina de desenvolvimento local: rodam em CI e na máquina do dono.
// Sem Docker saudável, todos fazem t.Skip (testcontainers.SkipIfProviderIsNotHealthy).

import (
	"context"
	"database/sql"
	"fmt"
	"net/url"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"github.com/stretchr/testify/require"
	"github.com/testcontainers/testcontainers-go"
	tcpostgres "github.com/testcontainers/testcontainers-go/modules/postgres"

	kxdb "kxfleet/api/db"
	"kxfleet/api/internal/platform/db"
)

const (
	testAPIPassword     = "api-test-password"
	testWorkerPassword  = "worker-test-password"
	testMigratePassword = "migrate-test-password"
)

// startPostgres sobe um Postgres 17 efêmero ou pula o teste sem Docker.
func startPostgres(t *testing.T) (adminURL string) {
	t.Helper()
	testcontainers.SkipIfProviderIsNotHealthy(t)

	ctx := context.Background()
	ctr, err := tcpostgres.Run(ctx, "postgres:17-alpine",
		tcpostgres.WithDatabase("kxfleet_test"),
		tcpostgres.WithUsername("postgres"),
		tcpostgres.WithPassword("postgres"),
		tcpostgres.BasicWaitStrategies(),
	)
	require.NoError(t, err)
	t.Cleanup(func() {
		cleanupCtx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		_ = testcontainers.TerminateContainer(ctr, testcontainers.StopContext(cleanupCtx))
	})

	adminURL, err = ctr.ConnectionString(ctx, "sslmode=disable")
	require.NoError(t, err)
	return adminURL
}

// migrateUp aplica todas as migrations com as senhas de role em env (ENVSUB da 0006).
func migrateUp(t *testing.T, adminURL string) {
	t.Helper()
	t.Setenv("KXFLEET_API_DB_PASSWORD", testAPIPassword)
	t.Setenv("KXFLEET_WORKER_DB_PASSWORD", testWorkerPassword)
	t.Setenv("KXFLEET_MIGRATE_DB_PASSWORD", testMigratePassword)

	goose.SetBaseFS(kxdb.Migrations)
	require.NoError(t, goose.SetDialect("postgres"))
	conn, err := sql.Open("pgx", adminURL)
	require.NoError(t, err)
	t.Cleanup(func() { _ = conn.Close() })
	require.NoError(t, goose.Up(conn, "migrations"))
}

func roleURL(t *testing.T, adminURL, user, password string) string {
	t.Helper()
	u, err := url.Parse(adminURL)
	require.NoError(t, err)
	u.User = url.UserPassword(user, password)
	return u.String()
}

// TestMigrationsUpDown — aceite: "task db:migrate sobe do zero e down desce",
// incluindo as partições mensais (12 passadas + corrente + 12 futuras + default).
func TestMigrationsUpDown(t *testing.T) {
	adminURL := startPostgres(t)
	migrateUp(t, adminURL)

	ctx := context.Background()
	conn, err := pgx.Connect(ctx, adminURL)
	require.NoError(t, err)
	defer func() { _ = conn.Close(ctx) }()

	// partições mensais de checklists: 25 mensais + 1 default
	var partitions int
	require.NoError(t, conn.QueryRow(ctx,
		`select count(*) from pg_inherits
		 where inhparent = 'checklists'::regclass`).Scan(&partitions))
	require.Equal(t, 26, partitions, "checklists deve ter 25 partições mensais + default")

	// create_month_partitions é idempotente
	_, err = conn.Exec(ctx,
		`select create_month_partitions(
		   (date_trunc('month', current_date) - interval '12 months')::date,
		   (date_trunc('month', current_date) + interval '12 months')::date)`)
	require.NoError(t, err)

	// roles criados com os atributos da Parte 6.2
	var apiBypass, workerBypass bool
	require.NoError(t, conn.QueryRow(ctx,
		`select rolbypassrls from pg_roles where rolname = 'kxfleet_api'`).Scan(&apiBypass))
	require.NoError(t, conn.QueryRow(ctx,
		`select rolbypassrls from pg_roles where rolname = 'kxfleet_worker'`).Scan(&workerBypass))
	require.False(t, apiBypass, "kxfleet_api não pode ter BYPASSRLS")
	require.True(t, workerBypass, "kxfleet_worker precisa de BYPASSRLS")

	// down até o zero
	sqlConn, err := sql.Open("pgx", adminURL)
	require.NoError(t, err)
	defer func() { _ = sqlConn.Close() }()
	require.NoError(t, goose.DownTo(sqlConn, "migrations", 0))

	var tables int
	require.NoError(t, conn.QueryRow(ctx,
		`select count(*) from pg_tables where schemaname = 'public'
		   and tablename <> 'goose_db_version'`).Scan(&tables))
	require.Equal(t, 0, tables, "down até 0 deve remover todas as tabelas")

	// sobe de novo para garantir idempotência do ciclo
	require.NoError(t, goose.Up(sqlConn, "migrations"))
}

// TestRLSIsolation — aceite: veículo do tenant A invisível no contexto do
// tenant B; kxfleet_api sem contexto → 0 linhas em toda tabela; worker lê tudo.
func TestRLSIsolation(t *testing.T) {
	adminURL := startPostgres(t)
	migrateUp(t, adminURL)

	ctx := context.Background()
	admin, err := pgx.Connect(ctx, adminURL)
	require.NoError(t, err)
	defer func() { _ = admin.Close(ctx) }()

	// fixture mínima: 1 partner, 2 tenants, 1 veículo por tenant
	var partnerID, tenantA, tenantB uuid.UUID
	require.NoError(t, admin.QueryRow(ctx,
		`insert into partners (slug, name) values ('p1', 'Parceiro 1') returning id`).Scan(&partnerID))
	require.NoError(t, admin.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'ta', 'Tenant A') returning id`, partnerID).Scan(&tenantA))
	require.NoError(t, admin.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tb', 'Tenant B') returning id`, partnerID).Scan(&tenantB))
	_, err = admin.Exec(ctx,
		`insert into vehicles (tenant_id, plate, kind) values ($1, 'ABC1D23', 'truck')`, tenantA)
	require.NoError(t, err)
	_, err = admin.Exec(ctx,
		`insert into vehicles (tenant_id, plate, kind) values ($1, 'XYZ9K88', 'truck')`, tenantB)
	require.NoError(t, err)

	pools, err := db.NewPools(ctx,
		roleURL(t, adminURL, "kxfleet_api", testAPIPassword),
		roleURL(t, adminURL, "kxfleet_worker", testWorkerPassword))
	require.NoError(t, err)
	defer pools.Close()

	// 1) kxfleet_api SEM contexto → 0 linhas em toda tabela com RLS
	rlsTables := []string{
		"partners", "tenants", "users", "memberships", "devices",
		"refresh_tokens", "auth_tokens", "units", "driver_profiles", "audit_log",
		"nc_categories", "vehicles", "checklist_templates", "checklist_template_versions",
		"checklists", "checklist_vehicles", "checklist_items", "checklist_photos",
		"nonconformities", "work_orders", "sync_batches", "events",
		"agg_checklists_daily", "agg_nc_daily", "vehicle_state", "tenant_data_version",
		"alert_rules", "alerts", "notifications", "rum_samples",
	}
	for _, table := range rlsTables {
		var count int
		require.NoError(t, pools.API.QueryRow(ctx,
			fmt.Sprintf("select count(*) from %s", table)).Scan(&count), "tabela %s", table)
		require.Equal(t, 0, count, "kxfleet_api sem contexto deve ver 0 linhas em %s", table)
	}

	// 2) contexto do tenant B → não vê o veículo do tenant A
	err = pools.WithRequestTx(ctx, db.Scope{TenantID: tenantB}, func(tx pgx.Tx) error {
		var count int
		if err := tx.QueryRow(ctx, `select count(*) from vehicles`).Scan(&count); err != nil {
			return err
		}
		if count != 1 {
			return fmt.Errorf("tenant B deveria ver exatamente 1 veículo, viu %d", count)
		}
		var plate string
		if err := tx.QueryRow(ctx,
			`select plate from vehicles where tenant_id = $1`, tenantA).Scan(&plate); err != pgx.ErrNoRows {
			return fmt.Errorf("veículo do tenant A vazou para o contexto de B (err=%v)", err)
		}
		return nil
	})
	require.NoError(t, err)

	// 3) contexto do tenant A vê o próprio veículo e o próprio tenant
	err = pools.WithRequestTx(ctx, db.Scope{TenantID: tenantA}, func(tx pgx.Tx) error {
		var plate, slug string
		if err := tx.QueryRow(ctx, `select plate from vehicles`).Scan(&plate); err != nil {
			return err
		}
		if plate != "ABC1D23" {
			return fmt.Errorf("tenant A deveria ver ABC1D23, viu %s", plate)
		}
		return tx.QueryRow(ctx, `select slug from tenants`).Scan(&slug)
	})
	require.NoError(t, err)

	// 4) contexto do partner vê os dois tenants (política tenant_or_partner)
	err = pools.WithRequestTx(ctx, db.Scope{PartnerID: partnerID}, func(tx pgx.Tx) error {
		var count int
		return tx.QueryRow(ctx, `select count(*) from tenants`).Scan(&count)
	})
	require.NoError(t, err)
	err = pools.WithRequestTx(ctx, db.Scope{PartnerID: partnerID}, func(tx pgx.Tx) error {
		var count int
		if err := tx.QueryRow(ctx, `select count(*) from tenants`).Scan(&count); err != nil {
			return err
		}
		if count != 2 {
			return fmt.Errorf("partner deveria ver 2 tenants, viu %d", count)
		}
		return nil
	})
	require.NoError(t, err)

	// 5) worker (BYPASSRLS) lê tudo
	err = pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		var count int
		if err := tx.QueryRow(ctx, `select count(*) from vehicles`).Scan(&count); err != nil {
			return err
		}
		if count != 2 {
			return fmt.Errorf("worker deveria ver 2 veículos, viu %d", count)
		}
		return nil
	})
	require.NoError(t, err)

	// 6) set_config não vaza entre transações: nova transação sem escopo → 0 linhas
	err = pools.WithRequestTx(ctx, db.Scope{}, func(tx pgx.Tx) error {
		var count int
		if err := tx.QueryRow(ctx, `select count(*) from vehicles`).Scan(&count); err != nil {
			return err
		}
		if count != 0 {
			return fmt.Errorf("contexto vazio deveria ver 0 veículos, viu %d", count)
		}
		return nil
	})
	require.NoError(t, err)
}
