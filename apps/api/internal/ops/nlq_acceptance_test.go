package ops_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
)

func TestAnswerNLQAcceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)

	var partnerID, tenantA, tenantB, unitA, unitB, templateID, versionID uuid.UUID
	now := time.Now().UTC()
	t1 := now.Add(-2 * time.Hour)
	t2 := now.Add(-1 * time.Hour)

	require.NoError(t, env.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `insert into partners (slug, name) values ('partner-nlq', 'Parceiro NLQ') returning id`).Scan(&partnerID); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `insert into tenants (partner_id, slug, name) values ($1, 'tenant-nlq-a', 'Tenant NLQ A') returning id`, partnerID).Scan(&tenantA); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `insert into tenants (partner_id, slug, name) values ($1, 'tenant-nlq-b', 'Tenant NLQ B') returning id`, partnerID).Scan(&tenantB); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `insert into units (tenant_id, code, name) values ($1, 'MTZ', 'Matriz NLQ') returning id`, tenantA).Scan(&unitA); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `insert into units (tenant_id, code, name) values ($1, 'FIL', 'Filial NLQ') returning id`, tenantA).Scan(&unitB); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `insert into checklist_templates (tenant_id, name, kind, status, current_version) values ($1, 'Insp NLQ', 'pre_trip', 'active', 1) returning id`, tenantA).Scan(&templateID); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `insert into checklist_template_versions (tenant_id, template_id, version, status, schema) values ($1, $2, 1, 'published', '{"sections":[]}'::jsonb) returning id`, tenantA, templateID).Scan(&versionID); err != nil {
			return err
		}
		chk1, chk2 := uuid.New(), uuid.New()
		if _, err := tx.Exec(ctx,
			`insert into checklists (id, tenant_id, unit_id, template_version_id, client_id, result, started_at, completed_at, payload_hash)
			 values ($1,$2,$3,$4,$5,'approved',$6,$6,'\x01'),($7,$2,$8,$4,$9,'rejected',$10,$10,'\x02')`,
			chk1, tenantA, unitA, versionID, uuid.New(), t1,
			chk2, unitB, uuid.New(), t2,
		); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx,
			`insert into checklist_items (checklist_id, completed_at, tenant_id, section_code, item_code, answer, value_number, severity)
			 values ($1,$2,$3,'sec','freio','ok',null,null),
			        ($1,$2,$3,'sec','twi','ok',6.0,'low'),
			        ($4,$5,$3,'sec','freio','nok',null,'critical'),
			        ($4,$5,$3,'sec','twi','nok',2.0,'high')`,
			chk1, t1, tenantA, chk2, t2,
		); err != nil {
			return err
		}
		return nil
	}))

	scopeA := kxdb.Scope{TenantID: tenantA, UserID: uuid.New(), PartnerID: partnerID}
	scopeB := kxdb.Scope{TenantID: tenantB, UserID: uuid.New(), PartnerID: partnerID}

	// 1. Taxa de reprovação por unidade — interpretação + dados reais.
	rej, err := env.svc.AnswerNLQ(ctx, scopeA, "Qual a taxa de reprovação por unidade?")
	require.NoError(t, err)
	require.Equal(t, "rejection_rate", rej.Interpretation.Metric)
	require.Equal(t, "unit", rej.Interpretation.Dimension)
	require.Equal(t, 0, rej.Interpretation.WindowDays)
	require.Len(t, rej.DataPoints, 2)
	require.NotEmpty(t, rej.Answer)

	// 2. Valor médio por severidade nos últimos 30 dias — janela temporal + dimensão.
	avg, err := env.svc.AnswerNLQ(ctx, scopeA, "valor médio por severidade nos últimos 30 dias")
	require.NoError(t, err)
	require.Equal(t, "avg_numeric_value", avg.Interpretation.Metric)
	require.Equal(t, "severity", avg.Interpretation.Dimension)
	require.Equal(t, 30, avg.Interpretation.WindowDays)
	require.NotEmpty(t, avg.Interpretation.From)
	require.NotEmpty(t, avg.Interpretation.To)

	// 3. Não conformidades por resultado.
	nc, err := env.svc.AnswerNLQ(ctx, scopeA, "quantas não conformidades por resultado?")
	require.NoError(t, err)
	require.Equal(t, "nok_count", nc.Interpretation.Metric)
	require.Equal(t, "result", nc.Interpretation.Dimension)

	// 4. Default de dimensão (unidade) quando não especificada.
	tot, err := env.svc.AnswerNLQ(ctx, scopeA, "total de itens inspecionados")
	require.NoError(t, err)
	require.Equal(t, "total_count", tot.Interpretation.Metric)
	require.Equal(t, "unit", tot.Interpretation.Dimension)

	// 5. Guarda de segurança: pergunta fora de escopo não vira SQL livre nem chute.
	_, err = env.svc.AnswerNLQ(ctx, scopeA, "me conte uma piada sobre caminhões")
	require.True(t, errors.Is(err, ops.ErrValidation))
	_, err = env.svc.AnswerNLQ(ctx, scopeA, "   ")
	require.True(t, errors.Is(err, ops.ErrValidation))

	// 6. Isolamento RLS: tenant B não enxerga dados de A.
	rlsB, err := env.svc.AnswerNLQ(ctx, scopeB, "taxa de reprovação por unidade")
	require.NoError(t, err)
	require.Empty(t, rlsB.DataPoints)
}
