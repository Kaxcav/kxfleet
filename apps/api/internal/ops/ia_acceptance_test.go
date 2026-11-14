package ops_test

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
)

func TestVisualAiAcceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)

	var partnerID, tenantA, tenantB, unitA, vehicleID, catID uuid.UUID

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into partners (slug, name) values ('partner-ia', 'Parceiro IA') returning id`).Scan(&partnerID))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-ia-a', 'Tenant IA A') returning id`, partnerID).Scan(&tenantA))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-ia-b', 'Tenant IA B') returning id`, partnerID).Scan(&tenantB))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into units (tenant_id, code, name) values ($1, 'UND-IA', 'Unidade IA') returning id`, tenantA).Scan(&unitA))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into vehicles (tenant_id, unit_id, plate, kind) values ($1, $2, 'IAX1A23', 'truck') returning id`,
		tenantA, unitA).Scan(&vehicleID))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into nc_categories (tenant_id, code, label) values ($1, 'PNEU', 'Pneus') returning id`,
		tenantA).Scan(&catID))

	chk1 := uuid.New()
	chk2 := uuid.New()

	_, err := env.pools.Worker.Exec(ctx,
		`insert into nonconformities (tenant_id, checklist_id, completed_at, vehicle_id, item_code, nc_category_id, severity, status)
		 values ($1, $2, now(), $3, 'sulco_twi', $4, 'critical', 'open')`,
		tenantA, chk1, vehicleID, catID)
	require.NoError(t, err)

	_, err = env.pools.Worker.Exec(ctx,
		`insert into nonconformities (tenant_id, checklist_id, completed_at, vehicle_id, item_code, nc_category_id, severity, status)
		 values ($1, $2, now(), $3, 'sulco_twi', $4, 'critical', 'open')`,
		tenantA, chk1, vehicleID, catID)
	require.NoError(t, err)

	_, err = env.pools.Worker.Exec(ctx,
		`insert into nonconformities (tenant_id, checklist_id, completed_at, vehicle_id, item_code, nc_category_id, severity, status)
		 values ($1, $2, now(), $3, 'sulco_twi', $4, 'high', 'open')`,
		tenantA, chk2, vehicleID, catID)
	require.NoError(t, err)

	scopeA := kxdb.Scope{TenantID: tenantA, UserID: uuid.New(), PartnerID: partnerID}
	scopeB := kxdb.Scope{TenantID: tenantB, UserID: uuid.New(), PartnerID: partnerID}

	created, err := env.svc.CreateMLModel(ctx, scopeA, ops.VisualAiModel{
		Name:                "Detector Pneus",
		Category:            "Pneus",
		Version:             "v1-onnx",
		Provider:            "ONNX",
		PrecisionPct:        96.5,
		RecallPct:           94,
		NCCategoryID:        catID.String(),
		AutoBlockOnCritical: true,
		Status:              "active",
	})
	require.NoError(t, err)
	require.NotEmpty(t, created.ID)
	require.Equal(t, "Pneus", created.NCCategoryLabel)
	require.InDelta(t, 96.5, created.PrecisionPct, 0.01)
	require.InDelta(t, 94.0, created.RecallPct, 0.01)

	modelsA, err := env.svc.ListMLModels(ctx, scopeA)
	require.NoError(t, err)
	require.Len(t, modelsA, 1)
	require.Equal(t, 3, modelsA[0].AnomaliesDetected)
	require.Equal(t, 2, modelsA[0].InspectionsAnalyzed)
	require.Equal(t, "Pneus", modelsA[0].NCCategoryLabel)
	require.InDelta(t, 96.5, modelsA[0].PrecisionPct, 0.01)
	require.InDelta(t, 94.0, modelsA[0].RecallPct, 0.01)

	cats, err := env.svc.ListNCCategories(ctx, scopeA)
	require.NoError(t, err)
	require.GreaterOrEqual(t, len(cats), 1)
	var foundPneu bool
	for _, c := range cats {
		if c.Code == "PNEU" {
			foundPneu = true
			require.Equal(t, "Pneus", c.Label)
			break
		}
	}
	require.True(t, foundPneu, "esperava encontrar categoria PNEU")

	report, err := env.svc.RunModelAnalysis(ctx, scopeA, created.ID)
	require.NoError(t, err)
	require.Equal(t, 3, report.TotalOpen)
	require.Equal(t, 2, report.Critical)
	require.Equal(t, 1, report.High)
	require.Equal(t, 1, report.AffectedVehicles)
	require.GreaterOrEqual(t, len(report.TopVehicles), 1)
	require.Equal(t, 3, report.TopVehicles[0].Count)
	require.Len(t, report.Criticals, 2)
	require.True(t, report.AutoBlock)
	require.Equal(t, "Pneus", report.CategoryLabel)

	_, err = env.svc.CreateMLModel(ctx, scopeA, ops.VisualAiModel{
		Name: "",
	})
	require.Error(t, err)

	solto, err := env.svc.CreateMLModel(ctx, scopeA, ops.VisualAiModel{
		Name: "Modelo Solto",
	})
	require.NoError(t, err)
	require.NotEmpty(t, solto.ID)
	require.Equal(t, "active", solto.Status)

	_, err = env.svc.RunModelAnalysis(ctx, scopeA, solto.ID)
	require.Error(t, err)

	modelsB, err := env.svc.ListMLModels(ctx, scopeB)
	require.NoError(t, err)
	require.Empty(t, modelsB, "tenant B não deve enxergar modelos do tenant A")
}
