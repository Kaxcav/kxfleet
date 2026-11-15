package ops_test

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
)

func TestPreventiveAcceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)

	var partnerID, tenantA, tenantB, unitA uuid.UUID

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into partners (slug, name) values ('partner-prev', 'Parceiro Preventiva') returning id`).Scan(&partnerID))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-prev-a', 'Tenant Prev A') returning id`,
		partnerID).Scan(&tenantA))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-prev-b', 'Tenant Prev B') returning id`,
		partnerID).Scan(&tenantB))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into units (tenant_id, code, name) values ($1, 'UND-PREV-01', 'Garagem Central') returning id`,
		tenantA).Scan(&unitA))

	var v1ID, v2ID uuid.UUID
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into vehicles (tenant_id, unit_id, plate, kind, odometer_km, fleet_number)
		 values ($1, $2, 'ABC1D23', 'tractor', 55000, 'FL-001') returning id`,
		tenantA, unitA).Scan(&v1ID))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into vehicles (tenant_id, unit_id, plate, kind, odometer_km, fleet_number)
		 values ($1, $2, 'XYZ9K88', 'tractor', 82000, 'FL-002') returning id`,
		tenantA, unitA).Scan(&v2ID))

	scopeA := kxdb.Scope{
		TenantID:  tenantA,
		UserID:    uuid.New(),
		PartnerID: partnerID,
	}
	scopeB := kxdb.Scope{
		TenantID:  tenantB,
		UserID:    uuid.New(),
		PartnerID: partnerID,
	}

	planIn := ops.PreventivePlan{
		Name:        "Plano Pesados 10k",
		VehicleKind: "tractor",
		BrandModel:  "Scania / Volvo",
		IntervalKM:  10000,
		WarningKM:   1500,
		SequenceSteps: []ops.PreventiveSequenceStep{
			{Order: 1, Label: "Revisão Nível 1 (10.000 km)", Multiplier: 1, ChecklistTemplateName: "Checklist 10k", ItemsCount: 20},
			{Order: 2, Label: "Revisão Nível 2 (20.000 km)", Multiplier: 2, ChecklistTemplateName: "Checklist 20k", ItemsCount: 35},
		},
	}
	createdPlan, err := env.svc.CreatePreventivePlan(ctx, scopeA, planIn)
	require.NoError(t, err)
	require.NotEmpty(t, createdPlan.ID)
	require.Equal(t, "Plano Pesados 10k", createdPlan.Name)
	require.Equal(t, 2, createdPlan.ActiveVehicles)
	require.True(t, createdPlan.Enabled)

	plans, calculators, ruler, err := env.svc.ListPreventive(ctx, scopeA)
	require.NoError(t, err)
	require.Len(t, plans, 1)
	require.Equal(t, 2, plans[0].ActiveVehicles)

	require.Len(t, calculators, 1)
	require.Equal(t, createdPlan.ID, calculators[0].PlanID)
	require.Equal(t, "Calculadora — Plano Pesados 10k", calculators[0].Name)
	require.Equal(t, 2, calculators[0].EvaluatedVehicles)
	require.Equal(t, 0, calculators[0].TriggeredCount)
	require.Empty(t, calculators[0].LastRunAt)

	require.Len(t, ruler, 2)
	for _, row := range ruler {
		require.Equal(t, "vencida", row.Status)
		require.Less(t, row.RemainingKM, 0)
		require.Equal(t, "Garagem Central", row.UnitName)
		require.Equal(t, "Plano Pesados 10k", row.PlanName)
		require.NotEmpty(t, row.NextStepLabel)
	}

	execRes, err := env.svc.ExecuteCalculator(ctx, scopeA, createdPlan.ID)
	require.NoError(t, err)
	require.True(t, execRes["executed"].(bool))
	generatedOrders, ok := execRes["generated_orders"].(int)
	require.True(t, ok)
	require.Greater(t, generatedOrders, 0)
	require.Equal(t, 2, generatedOrders)

	plansAfter, calcsAfter, _, err := env.svc.ListPreventive(ctx, scopeA)
	require.NoError(t, err)
	require.Len(t, plansAfter, 1)
	require.Len(t, calcsAfter, 1)
	require.Greater(t, calcsAfter[0].TriggeredCount, 0)
	require.NotEmpty(t, calcsAfter[0].LastRunAt)

	var osCount int
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`select count(*) from service_orders where tenant_id = $1 and kind = 'preventive'`,
		tenantA).Scan(&osCount))
	require.Equal(t, 2, osCount)

	plansB, calcsB, rulerB, err := env.svc.ListPreventive(ctx, scopeB)
	require.NoError(t, err)
	require.Empty(t, plansB)
	require.Empty(t, calcsB)
	require.Empty(t, rulerB)
}
