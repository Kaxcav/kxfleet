package ops_test

import (
	"context"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
)

func TestAcquisitionsAcceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)

	var (
		partnerID  uuid.UUID
		tenantA    uuid.UUID
		tenantB    uuid.UUID
		unitA      uuid.UUID
		vehicleID  uuid.UUID
		workshopID uuid.UUID
		partID     uuid.UUID
	)

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into partners (slug, name) values ('partner-acq', 'Parceiro Aquisições') returning id`).Scan(&partnerID))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-acq-a', 'Tenant Acq A') returning id`, partnerID).Scan(&tenantA))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-acq-b', 'Tenant Acq B') returning id`, partnerID).Scan(&tenantB))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into units (tenant_id, code, name) values ($1, 'UND-ACQ', 'Unidade Aquisições') returning id`, tenantA).Scan(&unitA))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into vehicles (tenant_id, unit_id, plate, kind) values ($1, $2, 'ACQ1A23', 'truck') returning id`,
		tenantA, unitA).Scan(&vehicleID))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into service_centers (tenant_id, name, cnpj, city, state, capacity_boxes) values ($1, 'Oficina Aquisições', '11222333000144', 'São Paulo', 'SP', 3) returning id`,
		tenantA).Scan(&workshopID))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into parts_catalog (tenant_id, sku, name, category, brand, unit_cost, sla_hours, supplier_name, abc_curve) values ($1, 'PN-001', 'Pneu 295/80', 'Pneus', 'Michelin', 2000.00, 4, 'Fornecedor', 'A') returning id`,
		tenantA).Scan(&partID))

	_, err := env.pools.Worker.Exec(ctx,
		`insert into stock_items (tenant_id, part_id, unit_id, balance, minimum, reorder_point) values ($1, $2, $3, 2, 5, 10)`,
		tenantA, partID, unitA)
	require.NoError(t, err)

	scopeA := kxdb.Scope{TenantID: tenantA, UserID: uuid.New(), PartnerID: partnerID}
	scopeB := kxdb.Scope{TenantID: tenantB, UserID: uuid.New(), PartnerID: partnerID}

	created, err := env.svc.CreateAcquisition(ctx, scopeA, ops.AcquisitionOrder{
		Title:     "Compra de pneus",
		UnitID:    unitA.String(),
		VehicleID: vehicleID.String(),
		Priority:  "urgent",
		Items: []ops.AcquisitionItem{
			{SKU: "PN-001", Name: "Pneu 295/80", Quantity: 4, ReferencePrice: 2000},
		},
	})
	require.NoError(t, err)
	require.NotEmpty(t, created.ID)
	require.True(t, strings.HasPrefix(created.Code, "ACQ-"))
	require.Equal(t, "1_regulation", created.Phase)
	require.Equal(t, "urgent", created.Priority)
	require.Equal(t, "Unidade Aquisições", created.UnitName)
	require.Equal(t, "ACQ1A23", created.VehiclePlate)
	require.Len(t, created.Items, 1)
	require.NotEmpty(t, created.ExternalSupplierToken)

	acqID := created.ID
	itemID := created.Items[0].ID

	_, err = env.svc.CreateAcquisition(ctx, scopeA, ops.AcquisitionOrder{Title: ""})
	require.Error(t, err)

	acqWithItem, err := env.svc.AddAcquisitionItem(ctx, scopeA, acqID, ops.AcquisitionItem{
		Name:           "Câmara de ar",
		Quantity:       2,
		ReferencePrice: 150,
	})
	require.NoError(t, err)
	require.Len(t, acqWithItem.Items, 2)

	_, err = env.svc.AddAcquisitionItem(ctx, scopeA, acqID, ops.AcquisitionItem{
		Name:           "Câmara de ar",
		Quantity:       0,
		ReferencePrice: 150,
	})
	require.Error(t, err)

	acqWithQuote, err := env.svc.SubmitSupplierQuote(ctx, scopeA, acqID, ops.AcquisitionQuoteCell{
		ItemID:       itemID,
		SupplierName: "Diesel Norte",
		UnitPrice:    1800,
		LeadDays:     2,
		BrandOffered: "Michelin",
		InStock:      true,
	})
	require.NoError(t, err)
	require.Len(t, acqWithQuote.Quotes, 1)
	require.Equal(t, "Diesel Norte", acqWithQuote.Quotes[0].SupplierID)

	acqWithQuoteUpdate, err := env.svc.SubmitSupplierQuote(ctx, scopeA, acqID, ops.AcquisitionQuoteCell{
		ItemID:       itemID,
		SupplierName: "Diesel Norte",
		UnitPrice:    1700,
		LeadDays:     2,
		BrandOffered: "Michelin",
		InStock:      true,
	})
	require.NoError(t, err)
	require.Len(t, acqWithQuoteUpdate.Quotes, 1)
	require.InDelta(t, 1700.0, acqWithQuoteUpdate.Quotes[0].UnitPrice, 0.01)

	acqWithSecondQuote, err := env.svc.SubmitSupplierQuote(ctx, scopeA, acqID, ops.AcquisitionQuoteCell{
		ItemID:       itemID,
		SupplierName: "Rodobens",
		UnitPrice:    1900,
		LeadDays:     1,
	})
	require.NoError(t, err)
	require.Len(t, acqWithSecondQuote.Quotes, 2)

	_, err = env.svc.SubmitSupplierQuote(ctx, scopeA, acqID, ops.AcquisitionQuoteCell{
		ItemID:       "",
		SupplierName: "Diesel Norte",
		UnitPrice:    1700,
	})
	require.Error(t, err)

	_, err = env.svc.SubmitSupplierQuote(ctx, scopeA, acqID, ops.AcquisitionQuoteCell{
		ItemID:       itemID,
		SupplierName: "",
		UnitPrice:    1700,
	})
	require.Error(t, err)

	bestMix, err := env.svc.GetBestMix(ctx, scopeA, acqID)
	require.NoError(t, err)
	require.Greater(t, bestMix.ReferenceTotal, 0.0)
	require.GreaterOrEqual(t, len(bestMix.LowestPriceMix.Allocations), 1)

	var lowestAlloc, fastestAlloc *ops.BestMixAllocation
	for i := range bestMix.LowestPriceMix.Allocations {
		if bestMix.LowestPriceMix.Allocations[i].ItemID == itemID {
			lowestAlloc = &bestMix.LowestPriceMix.Allocations[i]
			break
		}
	}
	require.NotNil(t, lowestAlloc)
	require.Equal(t, "Diesel Norte", lowestAlloc.SupplierName)

	for i := range bestMix.FastestDeliveryMix.Allocations {
		if bestMix.FastestDeliveryMix.Allocations[i].ItemID == itemID {
			fastestAlloc = &bestMix.FastestDeliveryMix.Allocations[i]
			break
		}
	}
	require.NotNil(t, fastestAlloc)
	require.Equal(t, "Rodobens", fastestAlloc.SupplierName)

	acqChat, err := env.svc.AddAcquisitionChat(ctx, scopeA, acqID, "supplier", "Comprador", "Consegue manter o preço?")
	require.NoError(t, err)
	require.Len(t, acqChat.Chats, 1)

	_, err = env.svc.AddAcquisitionChat(ctx, scopeA, acqID, "x", "Comprador", "Consegue manter o preço?")
	require.Error(t, err)

	_, err = env.svc.AddAcquisitionChat(ctx, scopeA, acqID, "supplier", "Comprador", "")
	require.Error(t, err)

	// A fase só anda uma por vez: não pula e não volta.
	_, err = env.svc.AdvanceAcquisitionPhase(ctx, scopeA, acqID, "4_purchase_orders")
	require.ErrorIs(t, err, ops.ErrValidation, "pular fase deve ser recusado")
	_, err = env.svc.AdvanceAcquisitionPhase(ctx, scopeA, acqID, "1_regulation")
	require.ErrorIs(t, err, ops.ErrValidation, "repetir a fase atual deve ser recusado")

	advancedAcq, err := env.svc.AdvanceAcquisitionPhase(ctx, scopeA, acqID, "2_quoting")
	require.NoError(t, err)
	require.Equal(t, "2_quoting", advancedAcq.Phase)
	_, err = env.svc.AdvanceAcquisitionPhase(ctx, scopeA, acqID, "1_regulation")
	require.ErrorIs(t, err, ops.ErrValidation, "voltar fase deve ser recusado")
	advancedAcq, err = env.svc.AdvanceAcquisitionPhase(ctx, scopeA, acqID, "3_technical_approval")
	require.NoError(t, err)
	advancedAcq, err = env.svc.AdvanceAcquisitionPhase(ctx, scopeA, acqID, "4_purchase_orders")
	require.NoError(t, err)
	require.Equal(t, "4_purchase_orders", advancedAcq.Phase)
	require.True(t, strings.HasPrefix(advancedAcq.PurchaseOrderCode, "PO-"))
	_, err = env.svc.AdvanceAcquisitionPhase(ctx, scopeA, acqID, "5_completed")
	require.NoError(t, err)
	_, err = env.svc.AdvanceAcquisitionPhase(ctx, scopeA, acqID, "5_completed")
	require.ErrorIs(t, err, ops.ErrValidation, "depois de concluída não avança mais")

	_, err = env.svc.AdvanceAcquisitionPhase(ctx, scopeA, acqID, "9_x")
	require.Error(t, err)

	replenishment, err := env.svc.GenerateReplenishment(ctx, scopeA, "")
	require.NoError(t, err)
	require.Equal(t, "urgent", replenishment.Priority)
	require.True(t, strings.Contains(replenishment.Title, "Ressuprimento"))
	require.Len(t, replenishment.Items, 1)
	require.Equal(t, 18, replenishment.Items[0].Quantity)
	require.InDelta(t, 2000.0, replenishment.Items[0].ReferencePrice, 0.01)

	acqsA, err := env.svc.ListAcquisitions(ctx, scopeA)
	require.NoError(t, err)
	require.Len(t, acqsA, 2)

	budget, err := env.svc.CreateBudget(ctx, scopeA, ops.BudgetApproval{
		TotalParts:  1480,
		TotalLabor:  500,
		Requires2FA: true,
	}, "", vehicleID.String(), workshopID.String())
	require.NoError(t, err)
	require.True(t, strings.HasPrefix(budget.Code, "ORC-"))
	require.InDelta(t, 1980.0, budget.TotalAmount, 0.01)
	require.Equal(t, "pending_approval", budget.Status)
	require.Equal(t, "ACQ1A23", budget.VehiclePlate)
	require.Equal(t, "Oficina Aquisições", budget.WorkshopName)
	require.NotEmpty(t, budget.ExternalToken)
	budgetID := budget.ID

	approvedBudget, err := env.svc.SetBudgetStatus(ctx, scopeA, budgetID, "approved")
	require.NoError(t, err)
	require.Equal(t, "approved", approvedBudget.Status)

	_, err = env.svc.SetBudgetStatus(ctx, scopeA, budgetID, "x")
	require.Error(t, err)

	_, err = env.svc.SetBudgetStatus(ctx, scopeA, uuid.New().String(), "approved")
	require.Error(t, err)

	budgetsA, err := env.svc.ListBudgets(ctx, scopeA)
	require.NoError(t, err)
	require.Len(t, budgetsA, 1)

	acqsB, err := env.svc.ListAcquisitions(ctx, scopeB)
	require.NoError(t, err)
	require.Empty(t, acqsB)

	budgetsB, err := env.svc.ListBudgets(ctx, scopeB)
	require.NoError(t, err)
	require.Empty(t, budgetsB)
}
