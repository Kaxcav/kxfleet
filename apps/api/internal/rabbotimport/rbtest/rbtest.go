// Package rbtest sobe um Postgres 17 (testcontainers) com as migrations
// aplicadas, para os testes de aceitação da carga (rabbotimport e
// cmd/import-rabbot). Sem Docker saudável, o teste é pulado.
package rbtest

import (
	"context"
	"database/sql"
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
)

// Env é o banco de teste.
type Env struct {
	AdminURL string
	Admin    *pgx.Conn
	TenantA  uuid.UUID // slug "tenant-a"
	TenantB  uuid.UUID // slug "tenant-b"
}

// APIURL devolve a URL de conexão como o role kxfleet_api (sujeito a RLS).
func (e *Env) APIURL(t *testing.T) string {
	t.Helper()
	u, err := url.Parse(e.AdminURL)
	require.NoError(t, err)
	u.User = url.UserPassword("kxfleet_api", "api-test-password")
	return u.String()
}

// New sobe o container, aplica as migrations e cria dois tenants.
func New(t *testing.T) *Env {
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

	admin, err := pgx.Connect(ctx, adminURL)
	require.NoError(t, err)
	t.Cleanup(func() { _ = admin.Close(context.Background()) })

	e := &Env{AdminURL: adminURL, Admin: admin}
	var partner uuid.UUID
	require.NoError(t, admin.QueryRow(ctx, `insert into partners (slug, name) values ('p1','Parceiro 1') returning id`).Scan(&partner))
	require.NoError(t, admin.QueryRow(ctx, `insert into tenants (partner_id, slug, name) values ($1,'tenant-a','Tenant A') returning id`, partner).Scan(&e.TenantA))
	require.NoError(t, admin.QueryRow(ctx, `insert into tenants (partner_id, slug, name) values ($1,'tenant-b','Tenant B') returning id`, partner).Scan(&e.TenantB))
	return e
}
