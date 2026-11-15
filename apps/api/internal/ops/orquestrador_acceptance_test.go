package ops_test

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
)

func TestOrchestratorAcceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)

	var partnerID, tenantA, tenantB, unitA, vehicleID, ncCatID, ncID, partID uuid.UUID

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into partners (slug, name) values ('partner-orq', 'Parceiro Orq') returning id`).Scan(&partnerID))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-orq-a', 'Tenant Orq A') returning id`, partnerID).Scan(&tenantA))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-orq-b', 'Tenant Orq B') returning id`, partnerID).Scan(&tenantB))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into units (tenant_id, code, name) values ($1, 'UND-ORQ', 'Unidade Orq') returning id`, tenantA).Scan(&unitA))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into vehicles (tenant_id, unit_id, plate, kind) values ($1, $2, 'ORQ1A23', 'truck') returning id`,
		tenantA, unitA).Scan(&vehicleID))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into nc_categories (tenant_id, code, label) values ($1, 'FREIO', 'Freios') returning id`,
		tenantA).Scan(&ncCatID))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into nonconformities (tenant_id, checklist_id, completed_at, vehicle_id, unit_id, item_code, nc_category_id, severity, status)
		 values ($1, $2, now(), $3, $4, 'freio_servico', $5, 'critical', 'open') returning id`,
		tenantA, uuid.New(), vehicleID, unitA, ncCatID).Scan(&ncID))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into parts_catalog (tenant_id, sku, name, category, brand, unit_cost, sla_hours, supplier_name, abc_curve)
		 values ($1, 'FR-001', 'Kit Freio', 'Freios', 'Knorr', 1200.00, 4, 'Fornecedor', 'A') returning id`,
		tenantA).Scan(&partID))

	_, err := env.pools.Worker.Exec(ctx,
		`insert into stock_items (tenant_id, part_id, unit_id, balance, minimum, reorder_point)
		 values ($1, $2, $3, 2, 5, 10)`,
		tenantA, partID, unitA)
	require.NoError(t, err)

	_, err = env.pools.Worker.Exec(ctx,
		`insert into service_orders (tenant_id, vehicle_id, unit_id, kind, category, title, sla_hours, step, started_at)
		 values ($1, $2, $3, 'corrective', 'Geral', 'OS atrasada', 8, 'open', now() - interval '20 hours')`,
		tenantA, vehicleID, unitA)
	require.NoError(t, err)

	scopeA := kxdb.Scope{TenantID: tenantA, UserID: uuid.New(), PartnerID: partnerID}
	scopeB := kxdb.Scope{TenantID: tenantB, UserID: uuid.New(), PartnerID: partnerID}

	ncRobot, err := env.svc.CreateRobot(ctx, scopeA, ops.AutomationRobot{
		Name:           "Robô NC crítica",
		Description:    "Abre OS para NC crítica",
		Enabled:        true,
		TriggerType:    "nc_critical_to_os",
		TriggerSummary: "NC crítica sem OS",
		Nodes: []ops.RobotNode{{
			NodeKey:      "n1",
			NodeKind:     "trigger",
			Type:         "trigger:nc",
			Label:        "NC crítica",
			Config:       map[string]any{"severity": "critical"},
			ParentKeys:   []string{},
			ChildrenKeys: []string{},
		}},
	})
	require.NoError(t, err)
	require.NotEmpty(t, ncRobot.ID)
	require.Equal(t, 0, ncRobot.RunsCount)
	require.Equal(t, "", ncRobot.LastStatus)
	require.True(t, ncRobot.Enabled)
	require.Equal(t, "nc_critical_to_os", ncRobot.TriggerType)
	require.Len(t, ncRobot.Nodes, 1)
	require.Equal(t, "n1", ncRobot.Nodes[0].NodeKey)
	ncRobotID := ncRobot.ID

	_, err = env.svc.CreateRobot(ctx, scopeA, ops.AutomationRobot{
		Name:        "",
		TriggerType: "nc_critical_to_os",
	})
	require.Error(t, err)

	_, err = env.svc.CreateRobot(ctx, scopeA, ops.AutomationRobot{
		Name:        "Robô Inválido",
		TriggerType: "invalido",
	})
	require.Error(t, err)

	robotsA, err := env.svc.ListRobots(ctx, scopeA)
	require.NoError(t, err)
	require.Len(t, robotsA, 1)

	toggled, err := env.svc.ToggleRobot(ctx, scopeA, ncRobotID)
	require.NoError(t, err)
	require.False(t, toggled.Enabled)

	resDisabled, err := env.svc.ExecuteRobot(ctx, scopeA, ncRobotID)
	require.NoError(t, err)
	require.False(t, resDisabled.Executed)
	require.Equal(t, 0, resDisabled.Affected)
	require.Equal(t, 0, resDisabled.Robot.RunsCount)

	toggledBack, err := env.svc.ToggleRobot(ctx, scopeA, ncRobotID)
	require.NoError(t, err)
	require.True(t, toggledBack.Enabled)

	res1, err := env.svc.ExecuteRobot(ctx, scopeA, ncRobotID)
	require.NoError(t, err)
	require.True(t, res1.Executed)
	require.Equal(t, 1, res1.Affected)
	require.Equal(t, 1, res1.Robot.RunsCount)
	require.Equal(t, "success", res1.Robot.LastStatus)
	require.NotEmpty(t, res1.Robot.LastRunAt)

	var countAutoOS int
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`select count(*) from service_orders where tenant_id = $1 and category = 'Automação'`, tenantA).Scan(&countAutoOS))
	require.Equal(t, 1, countAutoOS)

	// O vínculo NC↔OS do módulo é service_orders.nc_id (nonconformities.work_order_id
	// referencia a tabela legada work_orders e não é tocada pelo robô).
	var linkedOS int
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`select count(*) from service_orders where nc_id = $1 and category = 'Automação'`, ncID).Scan(&linkedOS))
	require.Equal(t, 1, linkedOS)

	var ncStatus string
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`select status from nonconformities where id = $1`, ncID).Scan(&ncStatus))
	require.Equal(t, "in_progress", ncStatus)

	res2, err := env.svc.ExecuteRobot(ctx, scopeA, ncRobotID)
	require.NoError(t, err)
	require.True(t, res2.Executed)
	require.Equal(t, 0, res2.Affected)
	require.Equal(t, "skipped", res2.Robot.LastStatus)
	require.Equal(t, 2, res2.Robot.RunsCount)

	stockRobot, err := env.svc.CreateRobot(ctx, scopeA, ops.AutomationRobot{
		Name:        "Robô ressuprimento",
		Enabled:     true,
		TriggerType: "stock_replenishment",
	})
	require.NoError(t, err)

	resStock, err := env.svc.ExecuteRobot(ctx, scopeA, stockRobot.ID)
	require.NoError(t, err)
	require.True(t, resStock.Executed)
	require.Equal(t, 1, resStock.Affected)
	require.Equal(t, "success", resStock.Robot.LastStatus)

	var acqCount int
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`select count(*) from acquisitions where tenant_id = $1`, tenantA).Scan(&acqCount))
	require.GreaterOrEqual(t, acqCount, 1)

	slaRobot, err := env.svc.CreateRobot(ctx, scopeA, ops.AutomationRobot{
		Name:        "Robô SLA",
		Enabled:     true,
		TriggerType: "overdue_os_alert",
	})
	require.NoError(t, err)

	resSLA, err := env.svc.ExecuteRobot(ctx, scopeA, slaRobot.ID)
	require.NoError(t, err)
	require.True(t, resSLA.Executed)
	require.GreaterOrEqual(t, resSLA.Affected, 1)
	require.Equal(t, "success", resSLA.Robot.LastStatus)

	_, err = env.svc.ExecuteRobot(ctx, scopeA, uuid.New().String())
	require.ErrorIs(t, err, ops.ErrNotFound)

	robotsB, err := env.svc.ListRobots(ctx, scopeB)
	require.NoError(t, err)
	require.Empty(t, robotsB)
}
