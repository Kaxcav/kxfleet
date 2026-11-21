package identity_test

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/platform/db"
)

// TestAuditLogAppendOnly verifica que a trilha de auditoria (migração 0111) aceita
// inclusão pelos papéis da aplicação, mas recusa UPDATE e DELETE tanto pelos papéis
// kxfleet_api e kxfleet_worker quanto pelo dono da tabela, permitindo limpeza apenas
// das empresas do parceiro de demonstração (hypercloud) via purge_demo_audit_log.
func TestAuditLogAppendOnly(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()

	var entryID uuid.UUID
	scope := db.Scope{UserID: fx.admin.id, TenantID: fx.tenantA}

	// 1. Inclusão pelo papel kxfleet_api funciona normalmente.
	err := env.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
			insert into audit_log (tenant_id, actor_user_id, action, target_type, target_id, diff)
			values ($1, $2, 'auth.login', 'user', $2, '{"client":"web"}'::jsonb)
			returning id`,
			fx.tenantA, fx.admin.id,
		).Scan(&entryID)
	})
	require.NoError(t, err)
	require.NotEqual(t, uuid.Nil, entryID)

	// 2. Inclusão pelo papel kxfleet_worker também funciona.
	var workerEntryID uuid.UUID
	err = env.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
			insert into audit_log (tenant_id, actor_user_id, action, target_type, target_id, diff)
			values ($1, $2, 'metrics.pg_dump_r2', 'postgres', $2, '{"status":"succeeded"}'::jsonb)
			returning id`,
			fx.tenantA, fx.admin.id,
		).Scan(&workerEntryID)
	})
	require.NoError(t, err)
	require.NotEqual(t, uuid.Nil, workerEntryID)

	// 3. Papel kxfleet_api não consegue alterar nem apagar linha da trilha.
	err = env.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		_, execErr := tx.Exec(ctx, `update audit_log set action = 'adulterado' where id = $1`, entryID)
		return execErr
	})
	require.Error(t, err, "kxfleet_api não pode alterar audit_log")

	err = env.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		_, execErr := tx.Exec(ctx, `delete from audit_log where id = $1`, entryID)
		return execErr
	})
	require.Error(t, err, "kxfleet_api não pode apagar audit_log")

	// 4. Papel kxfleet_worker não consegue alterar nem apagar linha da trilha diretamente,
	// mesmo tentando ligar a variável local do gatilho.
	err = env.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		_, execErr := tx.Exec(ctx, `update audit_log set action = 'adulterado' where id = $1`, entryID)
		return execErr
	})
	require.Error(t, err, "kxfleet_worker não pode alterar audit_log")

	err = env.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		_, _ = tx.Exec(ctx, `select set_config('app.audit_log_demo_purge', '1', true)`)
		_, execErr := tx.Exec(ctx, `delete from audit_log where id = $1`, entryID)
		return execErr
	})
	require.Error(t, err, "kxfleet_worker não pode apagar audit_log diretamente")

	// 5. Mesmo o dono da tabela é bloqueado pelo gatilho em UPDATE e DELETE diretos.
	_, err = env.admin.Exec(ctx, `update audit_log set action = 'adulterado' where id = $1`, entryID)
	require.Error(t, err, "gatilho deve recusar UPDATE direto até para o dono")

	_, err = env.admin.Exec(ctx, `delete from audit_log where id = $1`, entryID)
	require.Error(t, err, "gatilho deve recusar DELETE direto até para o dono")

	// 6. purge_demo_audit_log não apaga registros de empresa que não pertence ao parceiro hypercloud.
	err = env.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		_, execErr := tx.Exec(ctx, `select purge_demo_audit_log($1::uuid[])`, []uuid.UUID{fx.tenantA})
		return execErr
	})
	require.NoError(t, err)

	var action string
	require.NoError(t, env.admin.QueryRow(ctx, `select action from audit_log where id = $1`, entryID).Scan(&action))
	require.Equal(t, "auth.login", action, "linha de empresa real deve permanecer intacta")

	// 7. purge_demo_audit_log limpa exclusivamente empresas do parceiro de demonstração hypercloud.
	var demoPartnerID, demoTenantID, demoAuditID uuid.UUID
	require.NoError(t, env.admin.QueryRow(ctx,
		`insert into partners (slug, name) values ('hypercloud', 'Hypercloud Demo') returning id`).Scan(&demoPartnerID))
	require.NoError(t, env.admin.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'transnorte-demo', 'Transnorte Demo') returning id`,
		demoPartnerID).Scan(&demoTenantID))
	require.NoError(t, env.admin.QueryRow(ctx,
		`insert into audit_log (tenant_id, action, target_type) values ($1, 'demo.seed', 'demo') returning id`,
		demoTenantID).Scan(&demoAuditID))

	err = env.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		_, execErr := tx.Exec(ctx, `select purge_demo_audit_log($1::uuid[])`, []uuid.UUID{demoTenantID, fx.tenantA})
		return execErr
	})
	require.NoError(t, err)

	var demoCount, realCount int
	require.NoError(t, env.admin.QueryRow(ctx, `select count(*) from audit_log where id = $1`, demoAuditID).Scan(&demoCount))
	require.Equal(t, 0, demoCount, "registro da empresa de demonstração deve ser removido")
	require.NoError(t, env.admin.QueryRow(ctx, `select count(*) from audit_log where id = $1`, entryID).Scan(&realCount))
	require.Equal(t, 1, realCount, "registro da empresa real não pode ser afetado pela limpeza da demo")
}
