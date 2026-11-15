package ops_test

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
)

func TestBiAggregateAcceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)

	var partnerID, tenantA, tenantB, unitA, unitB, templateID, templateVersionID uuid.UUID
	now := time.Now().UTC()
	t1 := now.Add(-3 * time.Hour)
	t2 := now.Add(-2 * time.Hour)
	t3 := now.Add(-1 * time.Hour)

	if err := env.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx,
			`insert into partners (slug, name) values ('partner-bi', 'Parceiro BI') returning id`,
		).Scan(&partnerID); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx,
			`insert into tenants (partner_id, slug, name) values ($1, 'tenant-bi-a', 'Tenant BI A') returning id`,
			partnerID,
		).Scan(&tenantA); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx,
			`insert into tenants (partner_id, slug, name) values ($1, 'tenant-bi-b', 'Tenant BI B') returning id`,
			partnerID,
		).Scan(&tenantB); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx,
			`insert into units (tenant_id, code, name) values ($1, 'BETIM', 'Pátio Betim') returning id`,
			tenantA,
		).Scan(&unitA); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx,
			`insert into units (tenant_id, code, name) values ($1, 'SBC', 'Oficina SBC') returning id`,
			tenantA,
		).Scan(&unitB); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx,
			`insert into checklist_templates (tenant_id, name, kind, status, current_version)
			 values ($1, 'Inspeção Cegonha', 'pre_trip', 'active', 1) returning id`,
			tenantA,
		).Scan(&templateID); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx,
			`insert into checklist_template_versions (tenant_id, template_id, version, status, schema)
			 values ($1, $2, 1, 'published', '{"sections":[]}'::jsonb) returning id`,
			tenantA, templateID,
		).Scan(&templateVersionID); err != nil {
			return err
		}

		chk1 := uuid.New()
		chk2 := uuid.New()
		chk3 := uuid.New()

		if _, err := tx.Exec(ctx,
			`insert into checklists (id, tenant_id, unit_id, template_version_id, client_id, result, started_at, completed_at, payload_hash)
			 values ($1, $2, $3, $4, $5, 'approved', $6, $6, '\x01'),
			        ($7, $2, $3, $4, $8, 'rejected', $9, $9, '\x02'),
			        ($10, $2, $11, $4, $12, 'approved_with_restrictions', $13, $13, '\x03')`,
			chk1, tenantA, unitA, templateVersionID, uuid.New(), t1,
			chk2, uuid.New(), t2,
			chk3, unitB, uuid.New(), t3,
		); err != nil {
			return err
		}

		if _, err := tx.Exec(ctx,
			`insert into checklist_items (checklist_id, completed_at, tenant_id, section_code, item_code, answer, value_number, severity)
			 values ($1, $2, $3, 'sec', 'freio', 'ok', null, null),
			        ($1, $2, $3, 'sec', 'twi', 'ok', 6.0, 'low'),
			        ($1, $2, $3, 'sec', 'lacre', 'na', null, null),
			        ($4, $5, $3, 'sec', 'freio', 'nok', null, 'critical'),
			        ($4, $5, $3, 'sec', 'twi', 'ok', 4.0, 'low'),
			        ($6, $7, $3, 'sec', 'freio', 'ok', null, null),
			        ($6, $7, $3, 'sec', 'twi', 'nok', 1.5, 'high'),
			        ($6, $7, $3, 'sec', 'twi', 'ok', 2.5, 'medium')`,
			chk1, t1, tenantA,
			chk2, t2,
			chk3, t3,
		); err != nil {
			return err
		}
		return nil
	}); err != nil {
		require.NoError(t, err)
	}

	scopeA := kxdb.Scope{TenantID: tenantA, UserID: uuid.New(), PartnerID: partnerID}
	scopeB := kxdb.Scope{TenantID: tenantB, UserID: uuid.New(), PartnerID: partnerID}

	// 1. Taxa de reprovação por unidade ('na' excluído):
	// Oficina SBC: 1 nok / 3 (ok+nok) = 33.33% (count=3)
	// Pátio Betim: 1 nok / 4 (ok+nok) = 25.00% (count=4)
	rejResp, err := env.svc.AggregateBi(ctx, scopeA, ops.BiAggregateRequest{
		TemplateVersionID: templateVersionID.String(),
		Metric:            "rejection_rate",
		Dimension:         "unit",
	})
	require.NoError(t, err)
	require.Len(t, rejResp.DataPoints, 2)
	require.Equal(t, "Oficina SBC", rejResp.DataPoints[0].Label)
	require.InDelta(t, 33.33, rejResp.DataPoints[0].Value, 0.001)
	require.Equal(t, 3, rejResp.DataPoints[0].Count)
	require.InDelta(t, 1.0, rejResp.DataPoints[0].ZScore, 0.001)
	require.False(t, rejResp.DataPoints[0].Anomaly)

	require.Equal(t, "Pátio Betim", rejResp.DataPoints[1].Label)
	require.InDelta(t, 25.0, rejResp.DataPoints[1].Value, 0.001)
	require.Equal(t, 4, rejResp.DataPoints[1].Count)
	require.InDelta(t, -1.0, rejResp.DataPoints[1].ZScore, 0.001)
	require.False(t, rejResp.DataPoints[1].Anomaly)

	// 2. Média numérica de 'twi' por unidade:
	// Pátio Betim: (6.0 + 4.0) / 2 = 5.0 (count=2)
	// Oficina SBC: (1.5 + 2.5) / 2 = 2.0 (count=2)
	avgResp, err := env.svc.AggregateBi(ctx, scopeA, ops.BiAggregateRequest{
		TemplateID: templateID.String(),
		ItemCode:   "twi",
		Metric:     "avg_numeric_value",
		Dimension:  "unit",
		From:       now.Add(-24 * time.Hour).Format(time.RFC3339),
		To:         now.Add(1 * time.Hour).Format(time.RFC3339),
	})
	require.NoError(t, err)
	require.Len(t, avgResp.DataPoints, 2)
	require.Equal(t, "Pátio Betim", avgResp.DataPoints[0].Label)
	require.InDelta(t, 5.0, avgResp.DataPoints[0].Value, 0.001)
	require.Equal(t, 2, avgResp.DataPoints[0].Count)
	require.Equal(t, "Oficina SBC", avgResp.DataPoints[1].Label)
	require.InDelta(t, 2.0, avgResp.DataPoints[1].Value, 0.001)
	require.Equal(t, 2, avgResp.DataPoints[1].Count)

	// 3. Dimensão result e severity:
	resResp, err := env.svc.AggregateBi(ctx, scopeA, ops.BiAggregateRequest{
		Metric:    "nok_count",
		Dimension: "result",
	})
	require.NoError(t, err)
	require.Len(t, resResp.DataPoints, 3)

	sevResp, err := env.svc.AggregateBi(ctx, scopeA, ops.BiAggregateRequest{
		Metric:    "total_count",
		Dimension: "severity",
	})
	require.NoError(t, err)
	require.GreaterOrEqual(t, len(sevResp.DataPoints), 4)

	// 4. Cruzamento sem dados devolve slice [] inicializada (serializa como [] e não null).
	emptyResp, err := env.svc.AggregateBi(ctx, scopeA, ops.BiAggregateRequest{
		ItemCode:  "item_que_nao_existe",
		Metric:    "rejection_rate",
		Dimension: "unit",
	})
	require.NoError(t, err)
	require.NotNil(t, emptyResp.DataPoints)
	require.Empty(t, emptyResp.DataPoints)

	raw, err := json.Marshal(emptyResp)
	require.NoError(t, err)
	require.Equal(t, `{"dataPoints":[]}`, string(raw))

	// 5. Isolamento RLS: tenant B não enxerga nada de tenant A.
	rlsResp, err := env.svc.AggregateBi(ctx, scopeB, ops.BiAggregateRequest{
		Metric:    "total_count",
		Dimension: "unit",
	})
	require.NoError(t, err)
	require.NotNil(t, rlsResp.DataPoints)
	require.Empty(t, rlsResp.DataPoints)

	// 6. Validações de entrada retornam ErrValidation.
	_, err = env.svc.AggregateBi(ctx, scopeA, ops.BiAggregateRequest{
		Metric:    "invalid_metric",
		Dimension: "unit",
	})
	require.True(t, errors.Is(err, ops.ErrValidation))
}
