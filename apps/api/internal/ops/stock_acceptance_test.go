package ops_test

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	kxdb "kxfleet/api/internal/platform/db"
)

func TestStockAcceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)

	// 1. Setup: partner, tenant A, tenant B, unit no tenant A, vehicle no tenant A,
	// item no catálogo de peças, saldo em stock_items e movimentação em stock_movements.
	var (
		partnerID uuid.UUID
		tenantA   uuid.UUID
		tenantB   uuid.UUID
		unitA     uuid.UUID
		vehicleID uuid.UUID
		partID    uuid.UUID
		stockID   uuid.UUID
		movID     uuid.UUID
	)

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into partners (slug, name) values ('partner-stock', 'Parceiro Stock') returning id`).Scan(&partnerID))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-stock-a', 'Tenant Stock A') returning id`, partnerID).Scan(&tenantA))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-stock-b', 'Tenant Stock B') returning id`, partnerID).Scan(&tenantB))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into units (tenant_id, code, name) values ($1, 'UND-STK-01', 'Almoxarifado Principal') returning id`, tenantA).Scan(&unitA))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into vehicles (tenant_id, unit_id, plate, kind) values ($1, $2, 'ABC1D23', 'truck') returning id`,
		tenantA, unitA).Scan(&vehicleID))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into parts_catalog
		   (tenant_id, sku, name, category, brand, unit_cost, sla_hours, supplier_name, abc_curve, nc_category_code)
		 values ($1, 'SKU-STK-001', 'Disco de Freio Dianteiro', 'Freios', 'Fras-le', 350.75, 6, 'Distribuidora Central', 'A', 'freios')
		 returning id`, tenantA).Scan(&partID))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into stock_items
		   (tenant_id, part_id, unit_id, aisle, shelf, bin, balance, reserved, minimum, reorder_point, qr_code)
		 values ($1, $2, $3, 'Corredor 2', 'Prateleira B', 'Gaveta 05', 20, 3, 5, 10, 'KX-STK-DF001')
		 returning id`, tenantA, partID, unitA).Scan(&stockID))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into stock_movements
		   (tenant_id, stock_item_id, kind, stage, quantity, vehicle_id, work_order_code, actor_name)
		 values ($1, $2, 'in', 'applied', 15, $3, 'OS-2026-0001', 'Carlos Operador')
		 returning id`, tenantA, stockID, vehicleID).Scan(&movID))

	scopeA := kxdb.Scope{
		TenantID:  tenantA,
		UserID:    uuid.New(),
		PartnerID: partnerID,
	}

	// 2. Valida ListStock no tenant A: item com dados do catálogo e unidade; movimentação com part_name e sku corretos.
	items, movements, err := env.svc.ListStock(ctx, scopeA)
	require.NoError(t, err)
	require.Len(t, items, 1)

	item := items[0]
	require.Equal(t, stockID.String(), item.ID)
	require.Equal(t, partID.String(), item.PartID)
	require.Equal(t, "SKU-STK-001", item.SKU)
	require.Equal(t, "Disco de Freio Dianteiro", item.Name)
	require.Equal(t, 350.75, item.UnitCost)
	require.Equal(t, "A", item.ABCCurve)
	require.Equal(t, unitA.String(), item.UnitID)
	require.Equal(t, "Almoxarifado Principal", item.UnitName)
	require.Equal(t, "Corredor 2", item.Aisle)
	require.Equal(t, "Prateleira B", item.Shelf)
	require.Equal(t, "Gaveta 05", item.Bin)
	require.Equal(t, 20, item.Balance)
	require.Equal(t, 3, item.Reserved)
	require.Equal(t, 5, item.Minimum)
	require.Equal(t, 10, item.ReorderPoint)
	require.Equal(t, "KX-STK-DF001", item.QRCode)
	require.Empty(t, item.LabelPrintedAt)

	require.Len(t, movements, 1)
	mov := movements[0]
	require.Equal(t, movID.String(), mov.ID)
	require.Equal(t, stockID.String(), mov.StockItemID)
	require.Equal(t, "Disco de Freio Dianteiro", mov.PartName)
	require.Equal(t, "SKU-STK-001", mov.SKU)
	require.Equal(t, "Almoxarifado Principal", mov.UnitName)
	require.Equal(t, "in", mov.Kind)
	require.Equal(t, "applied", mov.Stage)
	require.Equal(t, 15, mov.Quantity)
	require.Equal(t, "ABC1D23", mov.VehiclePlate)
	require.Equal(t, "OS-2026-0001", mov.WorkOrderCode)
	require.Equal(t, "Carlos Operador", mov.ActorName)
	require.NotEmpty(t, mov.OccurredAt)

	// 3. PrintStockLabels([item.id], "thermal_zebra") atualiza label_printed_at.
	printRes, err := env.svc.PrintStockLabels(ctx, scopeA, []string{item.ID}, "thermal_zebra")
	require.NoError(t, err)
	require.Equal(t, 1, printRes["printed"])
	require.Equal(t, "thermal_zebra", printRes["format"])
	require.NotEmpty(t, printRes["generated_at"])

	itemsAfterPrint, _, err := env.svc.ListStock(ctx, scopeA)
	require.NoError(t, err)
	require.Len(t, itemsAfterPrint, 1)
	require.NotEmpty(t, itemsAfterPrint[0].LabelPrintedAt)

	// 4. Isolamento multi-tenant: tenant B não enxerga itens nem movimentações de A.
	scopeB := kxdb.Scope{
		TenantID:  tenantB,
		UserID:    uuid.New(),
		PartnerID: partnerID,
	}
	itemsB, movementsB, err := env.svc.ListStock(ctx, scopeB)
	require.NoError(t, err)
	require.Empty(t, itemsB)
	require.Empty(t, movementsB)
}
