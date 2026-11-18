package ops_test

import (
	"database/sql"
	"testing"

	"github.com/pressly/goose/v3"
	"github.com/stretchr/testify/require"

	dbmigrations "kxfleet/api/db"
)

// As migrations 0070 a 0073 (Almoxarifado) descem e sobem de novo sem erro.
func TestStockMigrationsDownAndUp(t *testing.T) {
	env := newTestEnv(t)
	conn, err := sql.Open("pgx", env.adminURL)
	require.NoError(t, err)
	t.Cleanup(func() { _ = conn.Close() })
	goose.SetBaseFS(dbmigrations.Migrations)
	require.NoError(t, goose.SetDialect("postgres"))
	require.NoError(t, goose.DownTo(conn, "migrations", 69))
	var n int
	require.NoError(t, conn.QueryRow(`select count(*) from information_schema.tables where table_name in ('stock_requests','stock_request_items')`).Scan(&n))
	require.Equal(t, 0, n)
	require.NoError(t, conn.QueryRow(`select count(*) from information_schema.columns where table_name = 'stock_items' and column_name in ('kind','application','client_code')`).Scan(&n))
	require.Equal(t, 0, n)
	require.NoError(t, goose.Up(conn, "migrations"))
	require.NoError(t, conn.QueryRow(`select count(*) from information_schema.tables where table_name in ('stock_requests','stock_request_items')`).Scan(&n))
	require.Equal(t, 2, n)
}
