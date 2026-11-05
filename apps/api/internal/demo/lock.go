package demo

// Coordenação do ciclo de vida demo. O advisory lock é de sessão e vale para
// todos os processos conectados ao mesmo Postgres; a conexão fica retida até o
// fim da operação protegida. Nenhum lote do injetor pode atravessar o purge.

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	kxdb "kxfleet/api/internal/platform/db"
)

// ErrSeedRunning informa que uma operação ao vivo não pode iniciar/continuar
// porque um seed exclusivo está ativo ou aguardando locks compartilhados.
var ErrSeedRunning = errors.New("demo: seed em execução; operação ao vivo bloqueada")

func (s *Service) lockSeed(ctx context.Context) (*pgxpool.Conn, error) {
	conn, err := s.pools.Worker.Acquire(ctx)
	if err != nil {
		return nil, fmt.Errorf("demo: adquirir conexão do lock de seed: %w", err)
	}
	if _, err := conn.Exec(ctx, "select pg_advisory_lock($1)", kxdb.DemoSeedAdvisoryLock); err != nil {
		// Se o cancelamento correra com a aquisição, unlock_all/close evita
		// devolver ao pool uma sessão potencialmente bloqueada.
		unlockAdvisory(conn)
		return nil, fmt.Errorf("demo: advisory lock exclusivo: %w", err)
	}
	return conn, nil
}

// withLiveLock executa uma operação curta sob o lock compartilhado. O modo try
// evita que um injetor fique parado atrás de um reseed longo: ele encerra e
// pode ser iniciado novamente quando a nova geração estiver consistente.
func (s *Service) withLiveLock(ctx context.Context, fn func() error) error {
	conn, err := s.pools.Worker.Acquire(ctx)
	if err != nil {
		return fmt.Errorf("demo: adquirir conexão do lock live: %w", err)
	}
	defer unlockAdvisory(conn)

	var locked bool
	if err := conn.QueryRow(ctx, "select pg_try_advisory_lock_shared($1)", kxdb.DemoSeedAdvisoryLock).Scan(&locked); err != nil {
		return fmt.Errorf("demo: advisory lock compartilhado: %w", err)
	}
	if !locked {
		return ErrSeedRunning
	}
	return fn()
}

func unlockAdvisory(conn *pgxpool.Conn) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	// A conexão só carrega locks deste ciclo de vida; liberar todos os níveis
	// evita reutilizar uma sessão do pool com uma aquisição compartilhada residual.
	if _, err := conn.Exec(ctx, "select pg_advisory_unlock_all()"); err != nil {
		slog.Error("demo: falha ao liberar advisory lock; fechando conexão", "err", err)
		// Fechar a sessão garante liberação do lock mesmo com pool/contexto ruim.
		_ = conn.Conn().Close(ctx)
	}
	conn.Release()
}
