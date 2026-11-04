// cmd/migrate aplica/reverte as migrations goose embutidas usando
// DATABASE_URL_MIGRATE (role kxfleet_migrate — Parte 6.2/8.5).
//
// Uso: migrate up | down | status
//
// A migration 0006 cria os roles kxfleet_api/kxfleet_worker/kxfleet_migrate
// com senhas vindas de env (goose ENVSUB): KXFLEET_API_DB_PASSWORD,
// KXFLEET_WORKER_DB_PASSWORD e KXFLEET_MIGRATE_DB_PASSWORD precisam estar
// definidas ao rodar `up` — ausência = falha rápida com o nome da variável.
package main

import (
	"database/sql"
	"fmt"
	"log/slog"
	"os"

	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"

	kxdb "kxfleet/api/db"
)

// rolePasswordEnvs são as variáveis consumidas pela 0006 via ENVSUB.
var rolePasswordEnvs = []string{
	"KXFLEET_API_DB_PASSWORD",
	"KXFLEET_WORKER_DB_PASSWORD",
	"KXFLEET_MIGRATE_DB_PASSWORD",
}

func main() {
	if err := run(os.Args[1:]); err != nil {
		slog.Error("migrate falhou", "err", err)
		os.Exit(1)
	}
}

func run(args []string) error {
	if len(args) != 1 {
		return fmt.Errorf("uso: migrate up | down | status")
	}
	cmd := args[0]

	url := os.Getenv("DATABASE_URL_MIGRATE")
	if url == "" {
		return fmt.Errorf("variável de ambiente ausente: DATABASE_URL_MIGRATE")
	}
	if cmd == "up" {
		for _, name := range rolePasswordEnvs {
			if os.Getenv(name) == "" {
				return fmt.Errorf("variável de ambiente ausente: %s (senha do role, usada pela migration 0006)", name)
			}
		}
	}

	goose.SetBaseFS(kxdb.Migrations)
	if err := goose.SetDialect("postgres"); err != nil {
		return fmt.Errorf("dialect: %w", err)
	}

	conn, err := sql.Open("pgx", url)
	if err != nil {
		return fmt.Errorf("abrir conexão: %w", err)
	}
	defer func() { _ = conn.Close() }()

	dir := "migrations"
	switch cmd {
	case "up":
		err = goose.Up(conn, dir)
	case "down":
		err = goose.Down(conn, dir)
	case "status":
		err = goose.Status(conn, dir)
	default:
		return fmt.Errorf("comando desconhecido %q: uso: migrate up | down | status", cmd)
	}
	if err != nil {
		return fmt.Errorf("goose %s: %w", cmd, err)
	}
	slog.Info("migrate ok", "cmd", cmd)
	return nil
}
