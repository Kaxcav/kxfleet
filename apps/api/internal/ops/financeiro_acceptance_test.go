package ops_test

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
)

func TestFinanceiroAcceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)

	var partnerID, tenantA, tenantB, unitA, vehicleID uuid.UUID
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into partners (slug, name) values ('partner-fin', 'Parceiro Fin') returning id`).Scan(&partnerID))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-fin-a', 'Tenant Fin A') returning id`, partnerID).Scan(&tenantA))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-fin-b', 'Tenant Fin B') returning id`, partnerID).Scan(&tenantB))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into units (tenant_id, code, name) values ($1, 'UND-FIN', 'Unidade Fin') returning id`, tenantA).Scan(&unitA))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into vehicles (tenant_id, unit_id, plate, kind) values ($1, $2, 'FIN1A23', 'truck') returning id`,
		tenantA, unitA).Scan(&vehicleID))

	scopeA := kxdb.Scope{TenantID: tenantA, UserID: uuid.New(), PartnerID: partnerID}
	scopeB := kxdb.Scope{TenantID: tenantB, UserID: uuid.New(), PartnerID: partnerID}

	createdOS, err := env.svc.CreateServiceOrder(ctx, scopeA, ops.ServiceOrderItem{
		Title:         "Troca de freios",
		VehicleID:     vehicleID.String(),
		EstimatedCost: 2000,
	})
	require.NoError(t, err)
	osCode := createdOS.Code
	osID := createdOS.ID

	_, err = env.svc.AdvanceServiceOrder(ctx, scopeA, osID, "completed")
	require.NoError(t, err)

	_, err = env.pools.Worker.Exec(ctx, "update service_orders set actual_cost = 2000 where id = $1", osID)
	require.NoError(t, err)

	inv1, err := env.svc.CreateFinancialInvoice(ctx, scopeA, ops.FinancialInvoice{
		NFNumber:       "000123",
		NFSeries:       "1",
		AccessKey:      "35231012345678000190550010000001231000001234",
		SupplierName:   "Fornecedor X",
		ServiceOrderID: osID,
		NFAmount:       2000,
	})
	require.NoError(t, err)
	require.NotEmpty(t, inv1.ID)
	require.Equal(t, osCode, inv1.WorkOrderCode)
	require.InDelta(t, 2000.0, inv1.OSAmount, 0.01)
	require.InDelta(t, 0.0, inv1.DivergenceAmount, 0.01)
	require.Equal(t, "matched", inv1.MatchStatus)

	inv2, err := env.svc.CreateFinancialInvoice(ctx, scopeA, ops.FinancialInvoice{
		NFNumber:       "000124",
		NFSeries:       "1",
		AccessKey:      "35231012345678000190550010000001241000001245",
		SupplierName:   "Fornecedor X",
		ServiceOrderID: osID,
		NFAmount:       2300,
	})
	require.NoError(t, err)
	require.NotEmpty(t, inv2.ID)
	require.InDelta(t, 300.0, inv2.DivergenceAmount, 0.01)
	require.Equal(t, "divergent", inv2.MatchStatus)

	_, err = env.svc.CreateFinancialInvoice(ctx, scopeA, ops.FinancialInvoice{
		NFNumber:       "",
		NFSeries:       "1",
		SupplierName:   "Fornecedor X",
		ServiceOrderID: osID,
		NFAmount:       2000,
	})
	require.Error(t, err)

	inv4, err := env.svc.CreateFinancialInvoice(ctx, scopeA, ops.FinancialInvoice{
		NFNumber:     "000125",
		NFSeries:     "1",
		AccessKey:    "35231012345678000190550010000001251000001256",
		SupplierName: "Fornecedor X",
		NFAmount:     500,
	})
	require.NoError(t, err)
	require.NotEmpty(t, inv4.ID)
	require.Equal(t, "pending_nf", inv4.MatchStatus)

	listA, err := env.svc.ListFinancialInvoices(ctx, scopeA)
	require.NoError(t, err)
	require.Len(t, listA, 3)

	reconciled, err := env.svc.ReconcileInvoice(ctx, scopeA, inv2.ID, "approve_match")
	require.NoError(t, err)
	require.Equal(t, "reconciled", reconciled.MatchStatus)

	listB, err := env.svc.ListFinancialInvoices(ctx, scopeB)
	require.NoError(t, err)
	require.Empty(t, listB, "tenant B não deve enxergar as notas fiscais do tenant A")
}
