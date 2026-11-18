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

	var v3ID uuid.UUID
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into vehicles (tenant_id, unit_id, plate, kind, odometer_km, fleet_number)
		 values ($1, $2, 'SEM0H11', 'tractor', 120000, 'FL-003') returning id`,
		tenantA, unitA).Scan(&v3ID))

	// v1: preventiva há 10 dias aos 48.000 km (em dia). v2: há 200 dias aos 60.000 km (vencida por KM e por tempo).
	// v3: nunca teve preventiva concluída (sem histórico, mesmo com 120.000 km).
	_, err := env.pools.Worker.Exec(ctx,
		`insert into service_orders (tenant_id, vehicle_id, unit_id, kind, category, step, title, odometer_km, completed_at)
		 values ($1, $2, $3, 'preventive', 'Preventiva', 'completed', 'Preventiva anterior', 48000, now() - interval '10 days'),
		        ($1, $4, $3, 'preventive', 'Preventiva', 'completed', 'Preventiva anterior', 60000, now() - interval '200 days')`,
		tenantA, v1ID, unitA, v2ID)
	require.NoError(t, err)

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
		Name:         "Plano Pesados 10k",
		VehicleKind:  "tractor",
		BrandModel:   "Scania / Volvo",
		IntervalKM:   10000,
		IntervalDays: 90,
		Enabled:      true,
		WarningKM:    1500,
		SequenceSteps: []ops.PreventiveSequenceStep{
			{Order: 1, Label: "Revisão Nível 1 (10.000 km)", Multiplier: 1, ChecklistTemplateName: "Checklist 10k", ItemsCount: 20},
			{Order: 2, Label: "Revisão Nível 2 (20.000 km)", Multiplier: 2, ChecklistTemplateName: "Checklist 20k", ItemsCount: 35},
		},
	}
	createdPlan, err := env.svc.CreatePreventivePlan(ctx, scopeA, planIn)
	require.NoError(t, err)
	require.NotEmpty(t, createdPlan.ID)
	require.Equal(t, "Plano Pesados 10k", createdPlan.Name)
	require.Equal(t, 3, createdPlan.ActiveVehicles)
	require.True(t, createdPlan.Enabled)

	plans, calculators, ruler, err := env.svc.ListPreventive(ctx, scopeA)
	require.NoError(t, err)
	require.Len(t, plans, 1)
	require.Equal(t, 3, plans[0].ActiveVehicles)
	require.Equal(t, 0, plans[0].IntervalHours, "o horímetro não é preenchido por conta do servidor")
	require.Equal(t, 90, plans[0].IntervalDays)

	require.Len(t, calculators, 1)
	require.Equal(t, createdPlan.ID, calculators[0].PlanID)
	require.Equal(t, "Calculadora — Plano Pesados 10k", calculators[0].Name)
	require.Equal(t, 3, calculators[0].EvaluatedVehicles)
	require.Equal(t, "hybrid", calculators[0].TriggerMode)
	require.Equal(t, 0, calculators[0].TriggeredCount)
	require.Empty(t, calculators[0].LastRunAt)

	require.Len(t, ruler, 3)
	byPlate := map[string]ops.PreventiveRulerRow{}
	for _, row := range ruler {
		byPlate[row.VehiclePlate] = row
		require.Equal(t, "Garagem Central", row.UnitName)
		require.Equal(t, "Plano Pesados 10k", row.PlanName)
	}
	require.Equal(t, "vencida", byPlate["XYZ9K88"].Status)
	require.Equal(t, "km_e_tempo", byPlate["XYZ9K88"].DecidedBy)
	require.NotNil(t, byPlate["XYZ9K88"].RemainingKM)
	require.Less(t, *byPlate["XYZ9K88"].RemainingKM, 0)
	require.NotNil(t, byPlate["XYZ9K88"].RemainingDays)
	require.Less(t, *byPlate["XYZ9K88"].RemainingDays, 0)
	require.NotEmpty(t, byPlate["XYZ9K88"].NextStepLabel)
	require.Equal(t, "em_dia", byPlate["ABC1D23"].Status)
	require.Equal(t, "sem_historico", byPlate["SEM0H11"].Status)
	require.Nil(t, byPlate["SEM0H11"].RemainingKM)
	require.Nil(t, byPlate["SEM0H11"].NextServiceDate)
	require.Equal(t, "XYZ9K88", ruler[0].VehiclePlate, "a pior situação vem primeiro")
	require.Equal(t, "SEM0H11", ruler[2].VehiclePlate, "sem histórico vem por último")

	execRes, err := env.svc.ExecuteCalculator(ctx, scopeA, createdPlan.ID)
	require.NoError(t, err)
	require.True(t, execRes["executed"].(bool))
	generatedOrders, ok := execRes["generated_orders"].(int)
	require.True(t, ok)
	require.Greater(t, generatedOrders, 0)
	require.Equal(t, 1, generatedOrders, "só o ativo vencido gera O.S.; sem histórico não")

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
	require.Equal(t, 3, osCount, "2 concluídas + 1 gerada")

	plansB, calcsB, rulerB, err := env.svc.ListPreventive(ctx, scopeB)
	require.NoError(t, err)
	require.Empty(t, plansB)
	require.Empty(t, calcsB)
	require.Empty(t, rulerB)
}

func TestPreventivePlanCreationRules(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)

	var partnerID, tenantID uuid.UUID
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into partners (slug, name) values ('partner-prev-rules', 'Parceiro Regras') returning id`).Scan(&partnerID))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-prev-rules', 'Tenant Regras') returning id`,
		partnerID).Scan(&tenantID))
	scope := kxdb.Scope{TenantID: tenantID, UserID: uuid.New(), PartnerID: partnerID}

	steps := []ops.PreventiveSequenceStep{{Order: 1, Label: "Revisão", Multiplier: 1}}

	// Sem nenhum intervalo o servidor não inventa 10.000 km nem 45 dias.
	_, err := env.svc.CreatePreventivePlan(ctx, scope, ops.PreventivePlan{Name: "Sem intervalo", VehicleKind: "tractor", SequenceSteps: steps, Enabled: true})
	require.ErrorIs(t, err, ops.ErrValidation)

	// Só dias: calcula por tempo, sem KM, sem horímetro e sem aviso forçado.
	plan, err := env.svc.CreatePreventivePlan(ctx, scope, ops.PreventivePlan{Name: "Só tempo", VehicleKind: "trailer", IntervalDays: 120, SequenceSteps: steps, Enabled: true})
	require.NoError(t, err)
	require.Equal(t, 0, plan.IntervalKM)
	require.Equal(t, 120, plan.IntervalDays)
	require.Equal(t, 0, plan.IntervalHours)
	require.Equal(t, 0, plan.WarningKM)

	// Plano criado inativo continua inativo.
	inactive, err := env.svc.CreatePreventivePlan(ctx, scope, ops.PreventivePlan{Name: "Inativo", VehicleKind: "light", IntervalKM: 5000, SequenceSteps: steps, Enabled: false})
	require.NoError(t, err)
	require.False(t, inactive.Enabled)

	var mode string
	require.NoError(t, env.pools.Worker.QueryRow(ctx, `select trigger_mode from preventive_plans where id = $1`, plan.ID).Scan(&mode))
	require.Equal(t, "calendar", mode)
	require.NoError(t, env.pools.Worker.QueryRow(ctx, `select trigger_mode from preventive_plans where id = $1`, inactive.ID).Scan(&mode))
	require.Equal(t, "odometer", mode)
}
