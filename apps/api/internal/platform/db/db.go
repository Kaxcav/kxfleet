// Package db provê os dois pools de conexão da Parte 6.2/8.5 e os helpers de
// transação com o contexto RLS (set_config ... , true) dentro de cada
// transação de request.
//
//   - Pool "api" (DATABASE_URL, role kxfleet_api, sem BYPASSRLS): todo request.
//   - Pool "worker" (DATABASE_URL_WORKER, role kxfleet_worker, BYPASSRLS):
//     consumidores de evento, tickers e seed.
package db

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Scope é o contexto de autorização aplicado via set_config(..., true) em
// toda transação de request (Parte 6.2). UUIDs zero viram '' (vazio), o que
// casa com nullif(current_setting(...), '')::uuid das políticas.
type Scope struct {
	UserID    uuid.UUID
	TenantID  uuid.UUID
	PartnerID uuid.UUID
	UnitIDs   []uuid.UUID
}

// DemoSeedAdvisoryLock coordena seed, injetor e consumidores entre processos.
// O seed usa o lock exclusivo; ticks do injetor e lotes do runner usam o modo
// compartilhado, impedindo purge ou aplicação de lotes antigos durante o reseed.
const DemoSeedAdvisoryLock int64 = 0x6b78666c656574

// Pools agrupa os dois pools de conexão.
type Pools struct {
	API    *pgxpool.Pool
	Worker *pgxpool.Pool
}

// NewPools abre os dois pools a partir das URLs da Parte 8.5 e faz ping.
// Se workerURL for vazio, o pool worker reusa o da API (apenas dev local).
func NewPools(ctx context.Context, databaseURL, workerURL string) (*Pools, error) {
	api, err := newPool(ctx, databaseURL)
	if err != nil {
		return nil, fmt.Errorf("db: pool api: %w", err)
	}
	if workerURL == "" {
		workerURL = databaseURL
	}
	worker, err := newPool(ctx, workerURL)
	if err != nil {
		api.Close()
		return nil, fmt.Errorf("db: pool worker: %w", err)
	}
	return &Pools{API: api, Worker: worker}, nil
}

func newPool(ctx context.Context, url string) (*pgxpool.Pool, error) {
	cfg, err := pgxpool.ParseConfig(url)
	if err != nil {
		return nil, fmt.Errorf("parse da URL: %w", err)
	}
	cfg.MaxConnIdleTime = 5 * time.Minute
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, fmt.Errorf("conectar: %w", err)
	}
	pingCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if err := pool.Ping(pingCtx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("ping: %w", err)
	}
	return pool, nil
}

// Close fecha os dois pools.
func (p *Pools) Close() {
	p.API.Close()
	if p.Worker != p.API {
		p.Worker.Close()
	}
}

// WithRequestTx executa fn numa transação do pool api com o contexto RLS
// aplicado: SELECT set_config('app.user_id'|'app.tenant_id'|'app.partner_id'|
// 'app.unit_ids', $n, true) — SET LOCAL não aceita bind (Parte 6.2).
func (p *Pools) WithRequestTx(ctx context.Context, scope Scope, fn func(tx pgx.Tx) error) error {
	return withTx(ctx, p.API, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx,
			`select set_config('app.user_id', $1, true),
			        set_config('app.tenant_id', $2, true),
			        set_config('app.partner_id', $3, true),
			        set_config('app.unit_ids', $4, true)`,
			uuidOrEmpty(scope.UserID), uuidOrEmpty(scope.TenantID),
			uuidOrEmpty(scope.PartnerID), joinUUIDs(scope.UnitIDs),
		); err != nil {
			return fmt.Errorf("db: set_config do escopo RLS: %w", err)
		}
		return fn(tx)
	})
}

// WithWorkerTx executa fn numa transação do pool worker (BYPASSRLS — sem
// set_config; usado por consumidores, tickers e seed).
func (p *Pools) WithWorkerTx(ctx context.Context, fn func(tx pgx.Tx) error) error {
	return withTx(ctx, p.Worker, fn)
}

func withTx(ctx context.Context, pool *pgxpool.Pool, fn func(tx pgx.Tx) error) (err error) {
	tx, err := pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return fmt.Errorf("db: begin: %w", err)
	}
	defer func() {
		// Rollback após Commit é no-op; garante rollback em erro/panic-free return.
		if rbErr := tx.Rollback(ctx); rbErr != nil && err == nil && rbErr != pgx.ErrTxClosed {
			err = fmt.Errorf("db: rollback: %w", rbErr)
		}
	}()
	if err := fn(tx); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("db: commit: %w", err)
	}
	return nil
}

func uuidOrEmpty(id uuid.UUID) string {
	if id == uuid.Nil {
		return ""
	}
	return id.String()
}

// joinUUIDs serializa o escopo de unidades como lista separada por vírgula
// (o formato de app.unit_ids é interpretado pelos consumidores que o usarem).
func joinUUIDs(ids []uuid.UUID) string {
	if len(ids) == 0 {
		return ""
	}
	parts := make([]string, len(ids))
	for i, id := range ids {
		parts[i] = id.String()
	}
	return strings.Join(parts, ",")
}
