// Package metrics implementa o módulo da Etapa 6 (Partes 3.4, 8.3 e 9):
// consumidores de eventos com leitura segura (metrics, alerts, sse),
// agregados agg_*, vehicle_state com health score, regras de alerta com
// dedupe diário, /today, /dashboards/{id}/query, /vehicles/{id}/health e
// /timeline, SSE /stream com replay por Last-Event-ID, /rum, /readyz e os
// tickers (regras por tempo, retenção, partições, purga de consumer_applied e
// backup PgDumpToR2 quando configurado).
//
// O pacote NÃO importa identity nem catalog (identity.NewMux compõe os
// handlers) — helpers de authz/auditoria/paginação são cópias deliberadas.
package metrics

import (
	"context"
	"errors"
	"sync"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/redis/go-redis/v9"

	dbgen "kxfleet/api/internal/gen/db"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/httpx"
	"kxfleet/api/internal/platform/s3"
)

// Erros de domínio mapeados para Problem nos handlers (Parte 8.5).
var (
	ErrNotFound  = errors.New("metrics: não encontrado")
	ErrForbidden = errors.New("metrics: acesso negado")
	ErrConflict  = errors.New("metrics: conflito")
)

// Deps do construtor — montadas em cmd/api/main.go e nos testes.
type Deps struct {
	Pools             *kxdb.Pools
	Redis             *redis.Client // nil → dashboards sem cache (computa sempre)
	S3                *s3.Client    // nil → retenção não remove objetos (pula fotos/assinaturas)
	BackupDatabaseURL string
	BackupStore       BackupObjectStore // nil → usa S3; explícito nos testes
}

// dailyTask é uma rotina extra registrada por outro módulo.
type dailyTask struct {
	name string
	fn   func(ctx context.Context) error
}

// Service concentra os consumidores, tickers e o estado compartilhado.
type Service struct {
	pools *kxdb.Pools
	redis *redis.Client
	s3    *s3.Client

	backupDatabaseURL string
	backupStore       BackupObjectStore
	backupLookPath    backupLookPathFunc
	backupCommand     backupCommandFunc
	backupMetadata    backupMetadataFunc
	backupAudit       backupAuditFunc

	hub *Hub

	// touched: tenants com data_version incrementada na leva corrente do
	// consumidor metrics (drenado pelo AfterBatch). O runner é
	// single-goroutine por consumidor; o mutex cobre chamadas de teste.
	mu      sync.Mutex
	touched map[uuid.UUID]int64

	// dailyTasks: rotinas extras da rotina diária (AddDailyTask), protegidas por mu.
	dailyTasks []dailyTask
}

func NewService(d Deps) *Service {
	backupStore := d.BackupStore
	if backupStore == nil && d.S3 != nil {
		backupStore = d.S3
	}
	return &Service{
		pools: d.Pools, redis: d.Redis, s3: d.S3, hub: NewHub(),
		backupDatabaseURL: d.BackupDatabaseURL, backupStore: backupStore,
	}
}

// Hub expõe o fan-out SSE (o handler /stream assina; o consumidor sse publica).
func (s *Service) Hub() *Hub { return s.hub }

// inTx executa fn numa transação de request com o escopo RLS do principal.
func (s *Service) inTx(ctx context.Context, p httpx.Principal, fn func(tx pgx.Tx, q *dbgen.Queries) error) error {
	return s.pools.WithRequestTx(ctx, p.Scope, func(tx pgx.Tx) error {
		return fn(tx, dbgen.New(tx))
	})
}
