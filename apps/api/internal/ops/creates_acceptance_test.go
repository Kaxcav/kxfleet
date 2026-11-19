package ops_test

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
)

func TestCreatesAcceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)

	var partnerID, tenantA uuid.UUID
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into partners (slug, name) values ('partner-creates', 'Parceiro Creates') returning id`).Scan(&partnerID))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-cr-a', 'Tenant CR A') returning id`, partnerID).Scan(&tenantA))

	scopeA := kxdb.Scope{
		TenantID:  tenantA,
		UserID:    uuid.New(),
		PartnerID: partnerID,
	}

	// 1. CreateServiceCenter
	scIn := ops.ServiceCenter{
		Name:          "Oficina Central Campinas",
		CNPJ:          "11222333000181", // CNPJ com dígitos verificadores válidos (o cadastro agora confere)
		City:          "Campinas",
		State:         "SP",
		Lat:           -22.9056,
		Lng:           -47.0608,
		DistanceKM:    12.4,
		Rating:        4.9,
		Segments:      []string{"Mecânica Pesada", "Freios"},
		CapacityBoxes: 6,
		Phone:         "(19) 99888-7766",
		Homologated:   true,
	}
	scOut, err := env.svc.CreateServiceCenter(ctx, scopeA, scIn)
	require.NoError(t, err)
	require.NotEmpty(t, scOut.ID)
	require.Equal(t, "Oficina Central Campinas", scOut.Name)
	require.Equal(t, "11222333000181", scOut.CNPJ)
	require.Equal(t, "Campinas", scOut.City)
	require.Equal(t, "SP", scOut.State)
	require.Equal(t, -22.9056, scOut.Lat)
	require.Equal(t, -47.0608, scOut.Lng)
	require.Equal(t, 12.4, scOut.DistanceKM)
	require.Equal(t, 0.0, scOut.Rating, "a nota da oficina é a média das avaliações reais; a digitada no cadastro é ignorada")
	require.Equal(t, []string{"Mecânica Pesada", "Freios"}, scOut.Segments)
	require.Equal(t, 6, scOut.CapacityBoxes)
	require.Equal(t, "(19) 99888-7766", scOut.Phone)
	require.True(t, scOut.Homologated)
	require.Equal(t, 0, scOut.ActiveOrders)

	_, err = env.svc.CreateServiceCenter(ctx, scopeA, ops.ServiceCenter{Name: ""})
	require.ErrorIs(t, err, ops.ErrValidation)

	// 2. CreatePartCatalogItem
	partIn := ops.PartCatalogItem{
		SKU:            "BRK-5544",
		Name:           "Disco de Freio Ventilado",
		Category:       "Freios",
		Brand:          "Fras-le",
		UnitCost:       320.75,
		SLAHours:       6,
		SupplierName:   "Distribuidora Paulista",
		ABCCurve:       "A",
		NCCategoryCode: "FRE-02",
	}
	partOut, err := env.svc.CreatePartCatalogItem(ctx, scopeA, partIn)
	require.NoError(t, err)
	require.NotEmpty(t, partOut.ID)
	require.Equal(t, "BRK-5544", partOut.SKU)
	require.Equal(t, "Disco de Freio Ventilado", partOut.Name)
	require.Equal(t, "Freios", partOut.Category)
	require.Equal(t, "Fras-le", partOut.Brand)
	require.Equal(t, 320.75, partOut.UnitCost)
	require.Equal(t, 6, partOut.SLAHours)
	require.Equal(t, "Distribuidora Paulista", partOut.SupplierName)
	require.Equal(t, "A", partOut.ABCCurve)
	require.Equal(t, "FRE-02", partOut.NCCategoryCode)

	partDefaultABC, err := env.svc.CreatePartCatalogItem(ctx, scopeA, ops.PartCatalogItem{
		SKU:  "SCR-0001",
		Name: "Parafuso Sextavado M10",
	})
	require.NoError(t, err)
	require.Equal(t, "C", partDefaultABC.ABCCurve)
	require.Equal(t, 8, partDefaultABC.SLAHours)

	_, err = env.svc.CreatePartCatalogItem(ctx, scopeA, ops.PartCatalogItem{Name: "Sem SKU"})
	require.ErrorIs(t, err, ops.ErrValidation)
	_, err = env.svc.CreatePartCatalogItem(ctx, scopeA, ops.PartCatalogItem{SKU: "SEM-NAME"})
	require.ErrorIs(t, err, ops.ErrValidation)

	// 3. CreateStockItem
	var unitA uuid.UUID
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into units (tenant_id, code, name) values ($1, 'UND-STK-01', 'Almoxarifado Principal') returning id`, tenantA).Scan(&unitA))

	stkIn := ops.StockInventoryItem{
		PartID:       partOut.ID,
		UnitID:       unitA.String(),
		Aisle:        "A",
		Shelf:        "02",
		Bin:          "B05",
		Balance:      45,
		Reserved:     3,
		Minimum:      15,
		ReorderPoint: 25,
	}
	stkOut, err := env.svc.CreateStockItem(ctx, scopeA, stkIn)
	require.NoError(t, err)
	require.NotEmpty(t, stkOut.ID)
	require.Equal(t, partOut.ID, stkOut.PartID)
	require.Equal(t, "BRK-5544", stkOut.SKU)
	require.Equal(t, "Disco de Freio Ventilado", stkOut.Name)
	require.Equal(t, unitA.String(), stkOut.UnitID)
	require.Equal(t, "Almoxarifado Principal", stkOut.UnitName)
	require.Equal(t, "A", stkOut.Aisle)
	require.Equal(t, "02", stkOut.Shelf)
	require.Equal(t, "B05", stkOut.Bin)
	require.Equal(t, "A", stkOut.ABCCurve)
	require.Equal(t, 45, stkOut.Balance)
	require.Equal(t, 0, stkOut.Reserved, "reservado só nasce de uma solicitação: o cadastro ignora o valor enviado")
	require.Equal(t, 15, stkOut.Minimum)
	require.Equal(t, 25, stkOut.ReorderPoint)
	require.Equal(t, 320.75, stkOut.UnitCost)
	require.NotEmpty(t, stkOut.QRCode)

	_, err = env.svc.CreateStockItem(ctx, scopeA, ops.StockInventoryItem{PartID: ""})
	require.ErrorIs(t, err, ops.ErrValidation)

	// 4. CreateCustomField
	cfIn := ops.CustomFieldDef{
		Code:                  "tipo_carreta",
		Label:                 "Tipo de Carreta",
		Entity:                "vehicle",
		GroupName:             "Estrutura",
		FieldType:             "SINGLE_CHOICE",
		Required:              true,
		Options:               []string{"Sider", "Baú", "Graneleiro"},
		AutoUpdatedByQuestion: "",
	}
	cfOut, err := env.svc.CreateCustomField(ctx, scopeA, cfIn)
	require.NoError(t, err)
	require.NotEmpty(t, cfOut.ID)
	require.Equal(t, "tipo_carreta", cfOut.Code)
	require.Equal(t, "Tipo de Carreta", cfOut.Label)
	require.Equal(t, "vehicle", cfOut.Entity)
	require.Equal(t, "Estrutura", cfOut.GroupName)
	require.Equal(t, "SINGLE_CHOICE", cfOut.FieldType)
	require.True(t, cfOut.Required)
	require.Equal(t, []string{"Sider", "Baú", "Graneleiro"}, cfOut.Options)

	_, err = env.svc.CreateCustomField(ctx, scopeA, ops.CustomFieldDef{Code: "", Label: "L", Entity: "vehicle", FieldType: "TEXT"})
	require.ErrorIs(t, err, ops.ErrValidation)
	_, err = env.svc.CreateCustomField(ctx, scopeA, ops.CustomFieldDef{Code: "c", Label: "", Entity: "vehicle", FieldType: "TEXT"})
	require.ErrorIs(t, err, ops.ErrValidation)
	_, err = env.svc.CreateCustomField(ctx, scopeA, ops.CustomFieldDef{Code: "c", Label: "L", Entity: "", FieldType: "TEXT"})
	require.ErrorIs(t, err, ops.ErrValidation)
	_, err = env.svc.CreateCustomField(ctx, scopeA, ops.CustomFieldDef{Code: "c", Label: "L", Entity: "vehicle", FieldType: ""})
	require.ErrorIs(t, err, ops.ErrValidation)
	_, err = env.svc.CreateCustomField(ctx, scopeA, ops.CustomFieldDef{Code: "c", Label: "L", Entity: "unknown_entity", FieldType: "TEXT"})
	require.ErrorIs(t, err, ops.ErrValidation)
	_, err = env.svc.CreateCustomField(ctx, scopeA, ops.CustomFieldDef{Code: "c", Label: "L", Entity: "vehicle", FieldType: "UNKNOWN_TYPE"})
	require.ErrorIs(t, err, ops.ErrValidation)

	// 5. Isolamento RLS: tenant B não enxerga dados cadastrados no tenant A
	var tenantB uuid.UUID
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-cr-b', 'Tenant CR B') returning id`, partnerID).Scan(&tenantB))
	scopeB := kxdb.Scope{
		TenantID:  tenantB,
		UserID:    uuid.New(),
		PartnerID: partnerID,
	}

	fieldsB, err := env.svc.ListCustomFields(ctx, scopeB)
	require.NoError(t, err)
	require.Empty(t, fieldsB, "tenant B não deve ver campos customizados do tenant A")
}
