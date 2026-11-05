package metrics

// Runner do pool worker (Parte 9): uma goroutine por processo consome o
// outbox `events` para cada consumidor registrado (metrics, alerts,
// notifications, sse) com LISTEN kx_events + polling de 2 s.
//
// Leitura segura: ReadEventsAfter só enxerga transações já encerradas
// (xmin < pg_snapshot_xmin(pg_current_snapshot())) — uma tx longa que
// commita depois com seq menor NÃO é pulada, porque o predicado esconde
// também os eventos de seq maior commitados enquanto ela estava aberta
// (o consumidor só vê um prefixo contíguo; decisão em decisoes-pendentes).
//
// Processamento: uma transação por evento com consumer_applied na mesma tx
// (idempotência exata — crash entre aplicar e avançar o cursor reprocessa
// sem efeito). Ordem estrita de seq por consumidor: um evento que falha
// segura os seguintes; na 5ª falha consecutiva o evento vai para
// dead_letters (+ consumer_applied, para destravar a fila) com log ERROR
// e o consumo segue. O cursor (event_cursors) avança para o último seq
// decidido do lote.

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	dbgen "kxfleet/api/internal/gen/db"
	kxdb "kxfleet/api/internal/platform/db"
)

// maxEventFailures — tentativas consecutivas antes do dead letter (Parte 9).
const maxEventFailures = 5

// Consumer processa eventos do outbox em ordem estrita de seq.
type Consumer interface {
	// Name é a chave do cursor (event_cursors.consumer / consumer_applied).
	Name() string
	// StartFromLatest: true → primeira execução começa no max(seq) (nunca
	// reage ao histórico: notifications, sse); false → do início (metrics,
	// alerts: constroem agregados e reavaliações do histórico).
	StartFromLatest() bool
	// Apply processa um evento dentro da transação do consumidor (q e tx
	// prontos; eventos emitidos aqui commitam junto — outbox).
	Apply(ctx context.Context, tx pgx.Tx, q *dbgen.Queries, ev dbgen.Event) error
}

// BatchHook opcional: chamado após cada leva com ao menos um evento
// aplicado (metrics usa para emitir metrics.updated por tenant).
type BatchHook interface {
	AfterBatch(ctx context.Context) error
}

// Runner orquestra os consumidores sobre o pool worker.
type Runner struct {
	pools     *kxdb.Pools
	consumers []*consumerEntry
}

type consumerEntry struct {
	c        Consumer
	volatile bool // cursor só em memória (sse): não persiste nem dead-letters
	cursor   int64
	loaded   bool
	failures map[int64]int
}

// NewRunner registra os consumidores persistentes (cursor em
// event_cursors). Registre o forwarder SSE com AddVolatile.
func NewRunner(pools *kxdb.Pools, consumers ...Consumer) *Runner {
	r := &Runner{pools: pools}
	for _, c := range consumers {
		r.consumers = append(r.consumers, &consumerEntry{c: c, failures: map[int64]int{}})
	}
	return r
}

// AddVolatile registra consumidor sem cursor persistido nem dead letters
// (forwarder SSE: começa no max(seq) a cada boot; falhas são descartadas —
// clientes reconectam com Last-Event-ID).
func (r *Runner) AddVolatile(c Consumer) {
	r.consumers = append(r.consumers, &consumerEntry{c: c, volatile: true, failures: map[int64]int{}})
}

func (r *Runner) entry(name string) *consumerEntry {
	for _, e := range r.consumers {
		if e.c.Name() == name {
			return e
		}
	}
	return nil
}

// ensureCursor carrega o cursor persistido uma vez; na primeira execução
// aplica a política de início do consumidor e grava (persistentes).
func (r *Runner) ensureCursor(ctx context.Context, e *consumerEntry) error {
	if e.loaded {
		return nil
	}
	q := dbgen.New(r.pools.Worker)
	if e.volatile {
		maxSeq, err := q.MaxEventSeqSafe(ctx)
		if err != nil {
			return err
		}
		e.cursor = maxSeq
		e.loaded = true
		return nil
	}
	cur, err := q.GetEventCursor(ctx, e.c.Name())
	if errors.Is(err, pgx.ErrNoRows) {
		start := int64(0)
		if e.c.StartFromLatest() {
			maxSeq, err := q.MaxEventSeqSafe(ctx)
			if err != nil {
				return err
			}
			start = maxSeq
		}
		if err := r.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
			return dbgen.New(tx).UpsertEventCursor(ctx, dbgen.UpsertEventCursorParams{
				Consumer: e.c.Name(), LastSeq: start,
			})
		}); err != nil {
			return err
		}
		e.cursor = start
		e.loaded = true
		return nil
	}
	if err != nil {
		return err
	}
	e.cursor = cur.LastSeq
	e.loaded = true
	return nil
}

// ProcessOnce processa uma leva (≤ 200 eventos) de um consumidor.
// Determinístico e exposto para os testes de aceite (sem sleeps).
// Retorna quantos eventos foram aplicados.
func (r *Runner) ProcessOnce(ctx context.Context, name string) (int, error) {
	e := r.entry(name)
	if e == nil {
		return 0, errors.New("runner: consumidor desconhecido: " + name)
	}

	// O lock cobre leitura, aplicação e cursor. Assim o seed exclusivo espera
	// lotes já iniciados e impede que um lote pré-lido atravesse o purge.
	conn, err := r.pools.Worker.Acquire(ctx)
	if err != nil {
		return 0, err
	}
	locked := false
	defer func() {
		unlockCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		// A conexão é dedicada a este lock; unlock_all evita deixar níveis de
		// aquisição compartilhada presos ao conexão retornar ao pool.
		if _, unlockErr := conn.Exec(unlockCtx, "select pg_advisory_unlock_all()"); unlockErr != nil {
			slog.Error("consumer: falha ao liberar advisory lock; fechando conexão", "err", unlockErr)
			_ = conn.Conn().Close(unlockCtx)
		}
		conn.Release()
	}()
	if err := conn.QueryRow(ctx, "select pg_try_advisory_lock_shared($1)", kxdb.DemoSeedAdvisoryLock).Scan(&locked); err != nil {
		return 0, err
	}
	if !locked {
		return 0, nil // seed ativo: pausa sem ler um novo lote
	}

	if err := r.ensureCursor(ctx, e); err != nil {
		return 0, err
	}
	q := dbgen.New(r.pools.Worker)
	rows, err := q.ReadEventsAfter(ctx, e.cursor)
	if err != nil {
		return 0, err
	}
	applied := 0
	lastGood := e.cursor
	for _, ev := range rows {
		isApplied, err := q.IsConsumerApplied(ctx, dbgen.IsConsumerAppliedParams{
			Consumer: e.c.Name(), EventSeq: ev.Seq,
		})
		if err != nil {
			return applied, err
		}
		if isApplied { // crash entre aplicar e avançar o cursor: pula
			lastGood = ev.Seq
			continue
		}
		applyErr := r.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
			tq := dbgen.New(tx)
			if err := e.c.Apply(ctx, tx, tq, ev); err != nil {
				return err
			}
			return tq.MarkConsumerApplied(ctx, dbgen.MarkConsumerAppliedParams{
				Consumer: e.c.Name(), EventSeq: ev.Seq,
			})
		})
		if applyErr != nil {
			e.failures[ev.Seq]++
			if e.failures[ev.Seq] >= maxEventFailures {
				slog.ErrorContext(ctx, "consumer: evento para dead_letters após 5 falhas",
					"consumer", e.c.Name(), "seq", ev.Seq, "type", ev.Type, "err", applyErr)
				dlErr := r.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
					tq := dbgen.New(tx)
					if !e.volatile {
						if _, err := tq.InsertDeadLetter(ctx, dbgen.InsertDeadLetterParams{
							Consumer: e.c.Name(), EventSeq: ev.Seq,
							Error: applyErr.Error(), Attempts: int32(e.failures[ev.Seq]),
						}); err != nil {
							return err
						}
					}
					return tq.MarkConsumerApplied(ctx, dbgen.MarkConsumerAppliedParams{
						Consumer: e.c.Name(), EventSeq: ev.Seq,
					})
				})
				if dlErr != nil {
					return applied, dlErr
				}
				delete(e.failures, ev.Seq)
				lastGood = ev.Seq
				continue // dead-lettered: segue para o próximo
			}
			slog.WarnContext(ctx, "consumer: falha ao aplicar evento (retry no próximo poll)",
				"consumer", e.c.Name(), "seq", ev.Seq, "type", ev.Type,
				"attempt", e.failures[ev.Seq], "err", applyErr)
			break // ordem estrita: o evento falho segura os seguintes
		}
		delete(e.failures, ev.Seq)
		lastGood = ev.Seq
		applied++
	}
	if lastGood > e.cursor {
		if !e.volatile {
			if err := r.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
				return dbgen.New(tx).UpsertEventCursor(ctx, dbgen.UpsertEventCursorParams{
					Consumer: e.c.Name(), LastSeq: lastGood,
				})
			}); err != nil {
				return applied, err
			}
		}
		e.cursor = lastGood
	}
	if applied > 0 {
		if hook, ok := e.c.(BatchHook); ok {
			if err := hook.AfterBatch(ctx); err != nil {
				slog.ErrorContext(ctx, "consumer: after batch", "consumer", e.c.Name(), "err", err)
			}
		}
	}
	return applied, nil
}

// Run consome todos os consumidores em loop até ctx cancelar: drena o
// backlog e então dorme em WaitForNotification (LISTEN kx_events) com
// timeout de 2 s — o timeout é o polling de segurança da Parte 9.
func (r *Runner) Run(ctx context.Context) error {
	conn, err := r.listen(ctx)
	if err != nil {
		return err
	}
	defer conn.Release()

	for {
		if ctx.Err() != nil {
			return nil
		}
		for _, e := range r.consumers {
			for {
				n, err := r.ProcessOnce(ctx, e.c.Name())
				if err != nil {
					if ctx.Err() != nil {
						return nil
					}
					slog.ErrorContext(ctx, "consumer: erro na leva",
						"consumer", e.c.Name(), "err", err)
					break
				}
				if n == 0 {
					break
				}
			}
		}

		waitCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
		_, err := conn.Conn().WaitForNotification(waitCtx)
		cancel()
		if err == nil || errors.Is(err, context.DeadlineExceeded) {
			continue
		}
		if ctx.Err() != nil {
			return nil
		}
		// Conexão do LISTEN caiu: reabre com backoff até o shutdown.
		slog.WarnContext(ctx, "consumer: conexão LISTEN perdida; reconectando", "err", err)
		conn.Release()
		for {
			conn, err = r.listen(ctx)
			if err == nil {
				break
			}
			if ctx.Err() != nil {
				return nil
			}
			slog.WarnContext(ctx, "consumer: reconexão LISTEN falhou; retry em 1s", "err", err)
			select {
			case <-ctx.Done():
				return nil
			case <-time.After(time.Second):
			}
		}
	}
}

// listen adquire uma conexão dedicada do pool worker e faz LISTEN kx_events.
func (r *Runner) listen(ctx context.Context) (*pgxpool.Conn, error) {
	conn, err := r.pools.Worker.Acquire(ctx)
	if err != nil {
		return nil, err
	}
	if _, err := conn.Exec(ctx, "listen kx_events"); err != nil {
		conn.Release()
		return nil, err
	}
	return conn, nil
}
