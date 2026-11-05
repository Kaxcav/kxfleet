package metrics_test

// Runner de consumidores: leitura segura (não pula tx longa aberta),
// dead-letter na 5ª falha com destrave da fila, e /readyz (503 com
// consumidor parado / cursor inexistente, 200 saudável).

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"

	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/metrics"
	kxdb "kxfleet/api/internal/platform/db"
)

// TestConsumerSafeRead — aceite: um evento cuja transação ainda está aberta
// NÃO é lido pelo consumidor (predicado xmin < snapshot); após o commit ele
// é processado. Sem isso, uma tx longa que commite depois teria seu evento
// pulado pelo cursor.
func TestConsumerSafeRead(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	drain(t, env)

	ctx := context.Background()
	tx, err := env.admin.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = tx.Rollback(ctx) }()

	_, err = tx.Exec(ctx,
		`insert into events (tenant_id, type, aggregate_type, aggregate_id, payload)
		 values ($1, 'test.noop', 'vehicle', $2, '{}')`, fx.tenantA, fx.vehicleAID)
	require.NoError(t, err)

	// tx aberta: o consumidor não pode ver o evento
	applied, err := env.runner.ProcessOnce(ctx, "metrics")
	require.NoError(t, err)
	require.Equal(t, 0, applied, "evento de tx aberta não pode ser consumido")

	require.NoError(t, tx.Commit(ctx))

	applied, err = env.runner.ProcessOnce(ctx, "metrics")
	require.NoError(t, err)
	require.Equal(t, 1, applied, "evento commitado deve ser consumido")
}

// TestConsumerPausedByDemoSeedLock prova que o runner não lê nem aplica um
// lote enquanto o seed exclusivo está ativo; após o unlock, o mesmo evento é
// consumido uma única vez. O lock cobre também a atualização do cursor.
func TestConsumerPausedByDemoSeedLock(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	drain(t, env)
	ctx := context.Background()
	var leaked int
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*)::int from pg_locks where locktype = 'advisory' and granted`).Scan(&leaked))
	require.Zero(t, leaked, "ProcessOnce deve liberar todos os advisory locks")

	var locked bool
	require.NoError(t, env.admin.QueryRow(ctx, "select pg_try_advisory_lock($1)", kxdb.DemoSeedAdvisoryLock).Scan(&locked))
	require.True(t, locked)
	defer func() {
		_, _ = env.admin.Exec(context.Background(), "select pg_advisory_unlock($1)", kxdb.DemoSeedAdvisoryLock)
	}()
	_, err := env.admin.Exec(ctx,
		`insert into events (tenant_id, type, aggregate_type, aggregate_id, payload)
		 values ($1, 'test.noop', 'vehicle', $2, '{}') returning seq`, fx.tenantA, fx.vehicleAID)
	require.NoError(t, err)

	applied, err := env.runner.ProcessOnce(ctx, "metrics")
	require.NoError(t, err)
	require.Zero(t, applied, "seed ativo deve pausar antes da leitura do lote")
	_, err = env.admin.Exec(ctx, "select pg_advisory_unlock($1)", kxdb.DemoSeedAdvisoryLock)
	require.NoError(t, err)

	applied, err = env.runner.ProcessOnce(ctx, "metrics")
	require.NoError(t, err)
	require.Equal(t, 1, applied, "evento deve ser aplicado somente depois do seed")
}

// failingConsumer falha sempre (teste de dead letter).
type failingConsumer struct{ name string }

func (f failingConsumer) Name() string          { return f.name }
func (f failingConsumer) StartFromLatest() bool { return false }
func (f failingConsumer) Apply(context.Context, pgx.Tx, *dbgen.Queries, dbgen.Event) error {
	return errors.New("falha proposital")
}

// TestConsumerDeadLetter — aceite: evento que falha 5× vai para dead_letters
// (com o erro e o nº de tentativas) e o consumidor SEGUE para o próximo.
func TestConsumerDeadLetter(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)

	ctx := context.Background()
	// runner próprio com o consumidor falhante (cursor "failing" começa do 0:
	// o primeiro evento pendente será o vehicle.created do seed).
	runner := metrics.NewRunner(env.pools, failingConsumer{name: "failing"})

	var firstSeq int64
	require.NoError(t, env.admin.QueryRow(ctx,
		`select min(seq) from events where tenant_id = $1`, fx.tenantA).Scan(&firstSeq))

	for i := range 5 {
		_, err := runner.ProcessOnce(ctx, "failing")
		require.NoError(t, err, "rodada %d: falha de evento não pode derrubar o runner", i+1)
	}

	var dlCount, dlAttempts int
	var dlErr string
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*)::int, coalesce(max(attempts),0)::int, coalesce(max(error),'')
		 from dead_letters where consumer = 'failing' and event_seq = $1`, firstSeq).
		Scan(&dlCount, &dlAttempts, &dlErr))
	require.Equal(t, 1, dlCount, "evento deve ir para dead_letters na 5ª falha")
	require.Equal(t, 5, dlAttempts)
	require.Contains(t, dlErr, "falha proposital")

	// dead letter conta como aplicado (destrava a fila em ordem estrita)
	var appliedCount int
	require.NoError(t, env.admin.QueryRow(ctx,
		`select count(*)::int from consumer_applied where consumer = 'failing' and event_seq = $1`, firstSeq).
		Scan(&appliedCount))
	require.Equal(t, 1, appliedCount)

	// e o cursor avançou: o próximo ProcessOnce trabalha o evento seguinte
	var cursor int64
	require.NoError(t, env.admin.QueryRow(ctx,
		`select last_seq from event_cursors where consumer = 'failing'`).Scan(&cursor))
	require.GreaterOrEqual(t, cursor, firstSeq)
}

// TestReadyz — 503 sem cursor de consumidor; 200 após drenar; 503 com lag
// parado (> 60s sem avançar com eventos pendentes).
func TestReadyz(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()

	// sem nenhum ProcessOnce: cursor "metrics" inexistente → 503
	r := doReq(t, env, http.MethodGet, "/readyz", nil, nil)
	require.Equal(t, http.StatusServiceUnavailable, r.status, string(r.body))
	var body struct {
		Status string `json:"status"`
		Checks map[string]struct {
			Status string `json:"status"`
			Detail string `json:"detail"`
		} `json:"checks"`
	}
	require.NoError(t, json.Unmarshal(r.body, &body))
	require.Equal(t, "fail", body.Status)
	require.Equal(t, "fail", body.Checks["consumer"].Status)
	require.Equal(t, "ok", body.Checks["db"].Status)
	require.Equal(t, "ok", body.Checks["migrations"].Status)
	require.Contains(t, []string{"ok", "disabled"}, body.Checks["redis"].Status)

	// saudável após drenar
	drain(t, env)
	r = doReq(t, env, http.MethodGet, "/readyz", nil, nil)
	require.Equal(t, http.StatusOK, r.status, string(r.body))

	// lag parado: cursor parado há 2 min com evento pendente → 503
	// (o trigger trg_updated_at sobrescreveria o update — desliga e religa)
	_, err := env.admin.Exec(ctx, `alter table event_cursors disable trigger trg_updated_at`)
	require.NoError(t, err)
	_, err = env.admin.Exec(ctx,
		`update event_cursors set updated_at = now() - interval '2 minutes' where consumer = 'metrics'`)
	require.NoError(t, err)
	_, err = env.admin.Exec(ctx, `alter table event_cursors enable trigger trg_updated_at`)
	require.NoError(t, err)
	_, err = env.admin.Exec(ctx,
		`insert into events (tenant_id, type, aggregate_type, aggregate_id, payload)
		 values ($1, 'test.noop', 'vehicle', $2, '{}')`, fx.tenantA, fx.vehicleAID)
	require.NoError(t, err)
	r = doReq(t, env, http.MethodGet, "/readyz", nil, nil)
	require.Equal(t, http.StatusServiceUnavailable, r.status, string(r.body))
}
