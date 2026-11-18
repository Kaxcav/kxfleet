// cmd/access-reset destrava uma empresa trancada por defeito na Central de
// controle: publica a política VAZIA (tudo ligado) como versão nova, auditada
// (`access.policy_reset`). Conecta com DATABASE_URL_MIGRATE (role dona, fora do RLS),
// igual ao cmd/bootstrap.
//
// Uso:
//
//	go run ./cmd/access-reset -tenant <slug|uuid>
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"os"
	"time"

	"github.com/jackc/pgx/v5"

	"kxfleet/api/internal/access"
)

func main() {
	tenant := flag.String("tenant", "", "slug ou uuid da empresa")
	flag.Parse()
	if err := run(*tenant); err != nil {
		log.Fatal("access-reset: ", err)
	}
}

func run(tenant string) error {
	if tenant == "" {
		return errors.New("obrigatório: -tenant <slug|uuid>")
	}
	databaseURL := os.Getenv("DATABASE_URL_MIGRATE")
	if databaseURL == "" {
		return errors.New("variável de ambiente ausente: DATABASE_URL_MIGRATE")
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	conn, err := pgx.Connect(ctx, databaseURL)
	if err != nil {
		return fmt.Errorf("conectar: %w", err)
	}
	defer func() { _ = conn.Close(context.Background()) }()

	id, version, err := access.ResetTenant(ctx, conn, tenant)
	if err != nil {
		return err
	}
	fmt.Printf("política da empresa %s reiniciada: versão %d publicada (vazia, tudo ligado)\n", id, version)
	return nil
}
