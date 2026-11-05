// cmd/seed executa o seed demo de forma síncrona (ETAPA 7, Parte 9 — aceite
// "task seed termina em < 10 min local"). Deixe a API rodando durante o seed:
// os consumidores da Etapa 6 drenam o outbox em paralelo e, ao final, a fila
// converge em minutos. Env: mesmas variáveis do cmd/api (Parte 8.5) — pelo
// menos DATABASE_URL, DATABASE_URL_WORKER e S3_*.
package main

import (
	"context"
	"fmt"
	"log"
	"os"
	"time"

	"kxfleet/api/internal/checklist"
	"kxfleet/api/internal/demo"
	"kxfleet/api/internal/platform/config"
	kxdb "kxfleet/api/internal/platform/db"
	kxs3 "kxfleet/api/internal/platform/s3"
)

func main() {
	if err := run(); err != nil {
		log.Fatal("seed: ", err)
	}
}

func run() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Minute)
	defer cancel()

	pools, err := kxdb.NewPools(ctx, cfg.DatabaseURL, cfg.DatabaseURLWorker)
	if err != nil {
		return err
	}
	defer pools.Close()

	s3Client := kxs3.New(kxs3.Config{
		Endpoint:  cfg.S3Endpoint,
		Bucket:    cfg.S3Bucket,
		AccessKey: cfg.S3AccessKey,
		SecretKey: cfg.S3SecretKey,
	})
	clSvc := checklist.NewService(checklist.Deps{Pools: pools, S3: s3Client})
	svc := demo.NewService(demo.Deps{Pools: pools, CL: clSvc, S3: s3Client})

	stats, err := svc.Seed(ctx, demo.SeedOptions{})
	if err != nil {
		return err
	}

	out := fmt.Sprintf(`seed demo concluído em %s
  parceiro:  %s (%s)
  tenants:   %v
  checklists: %v (itens: %v, NCs: %v, eventos: %v)
  partições default: %d linhas (esperado 0)
  logins:    %s / %s / %s (senhas no docs/demo/roteiro.md)
`,
		stats.Elapsed.Round(time.Second), demo.PartnerSlug, stats.PartnerID,
		stats.Tenants, stats.Checklists, stats.Items, stats.NCs, stats.Events,
		stats.DefaultParts,
		demo.PartnerAdminEmail, demo.TransnorteAdminEmail, demo.LogsulAdminEmail)
	if _, err := os.Stdout.WriteString(out); err != nil {
		return err
	}
	return nil
}
