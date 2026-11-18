package ops_test

import (
	"context"
	"database/sql"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"github.com/stretchr/testify/require"

	dbmigrations "kxfleet/api/db"
	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
)

// robotFx: duas empresas, cada uma com filial, ativo, gestor, formulário e campo do ativo.
type robotFx struct {
	env                      *testEnv
	partner                  uuid.UUID
	tenantA, tenantB         uuid.UUID
	unitA, unitB             uuid.UUID
	vehA, vehB               uuid.UUID
	userA, userB             uuid.UUID
	tplA, tplB               uuid.UUID
	scopeA, scopeB           kxdb.Scope
}

const robotSchema = `{"sections":[{"code":"s1","label":"Geral","items":[
  {"code":"freio","label":"Freio","type":"single_choice"},
  {"code":"km","label":"Quilometragem","type":"number"}]}]}`

func newRobotFx(t *testing.T) *robotFx {
	t.Helper()
	ctx := context.Background()
	f := &robotFx{env: newTestEnv(t)}
	w := f.env.pools.Worker
	one := func(dst *uuid.UUID, sql string, args ...any) {
		t.Helper()
		require.NoError(t, w.QueryRow(ctx, sql, args...).Scan(dst))
	}
	one(&f.partner, `insert into partners (slug, name) values ('p-rob', 'Parceiro Robôs') returning id`)
	for _, x := range []struct {
		slug              string
		tenant, unit, veh *uuid.UUID
		plate, email      string
		user, tpl         *uuid.UUID
	}{
		{"rob-a", &f.tenantA, &f.unitA, &f.vehA, "ROB1A23", "gestor.a@rob.test", &f.userA, &f.tplA},
		{"rob-b", &f.tenantB, &f.unitB, &f.vehB, "ROB9Z99", "gestor.b@rob.test", &f.userB, &f.tplB},
	} {
		one(x.tenant, `insert into tenants (partner_id, slug, name) values ($1, $2, $2) returning id`, f.partner, x.slug)
		one(x.unit, `insert into units (tenant_id, code, name) values ($1, 'U1', 'Filial '||$2) returning id`, *x.tenant, x.slug)
		one(x.veh, `insert into vehicles (tenant_id, unit_id, plate, kind) values ($1, $2, $3, 'truck') returning id`, *x.tenant, *x.unit, x.plate)
		one(x.user, `insert into users (email, name) values ($1, 'Gestor '||$2) returning id`, x.email, x.slug)
		_, err := w.Exec(ctx, `insert into memberships (user_id, scope_type, scope_id, tenant_id, role) values ($1, 'tenant', $2, $2, 'manager')`, *x.user, *x.tenant)
		require.NoError(t, err)
		one(x.tpl, `insert into checklist_templates (tenant_id, name, kind, status, current_version) values ($1, 'Inspeção '||$2, 'pre_trip', 'active', 1) returning id`, *x.tenant, x.slug)
		_, err = w.Exec(ctx, `insert into checklist_template_versions (tenant_id, template_id, version, status, schema) values ($1, $2, 1, 'published', $3::jsonb)`, *x.tenant, *x.tpl, robotSchema)
		require.NoError(t, err)
		_, err = w.Exec(ctx, `insert into custom_field_defs (tenant_id, code, label, entity, field_type) values ($1, 'obs', 'Observação', 'vehicle', 'TEXT'), ($1, 'km_rev', 'Km da revisão', 'vehicle', 'NUMERIC')`, *x.tenant)
		require.NoError(t, err)
	}
	f.scopeA = kxdb.Scope{TenantID: f.tenantA, UserID: f.userA, PartnerID: f.partner}
	f.scopeB = kxdb.Scope{TenantID: f.tenantB, UserID: f.userB, PartnerID: f.partner}
	return f
}

func trig(typ string, cfg map[string]any) ops.RobotNode {
	return ops.RobotNode{NodeKind: "trigger", Type: typ, Config: cfg}
}
func cond(typ string, cfg map[string]any) ops.RobotNode {
	return ops.RobotNode{NodeKind: "condition", Type: typ, Config: cfg}
}
func act(typ string, cfg map[string]any) ops.RobotNode {
	return ops.RobotNode{NodeKind: "action", Type: typ, Config: cfg}
}
func nodes(n ...ops.RobotNode) []ops.RobotNode { return n }

func (f *robotFx) comparator(name string) ops.AutomationRobot {
	return ops.AutomationRobot{Name: name, Enabled: true, Nodes: nodes(
		trig("checklist_submitted", map[string]any{"template_ids": []any{f.tplA.String()}}),
		cond("checklist_answer", map[string]any{"template_id": f.tplA.String(), "question_code": "freio", "op": "eq", "value": "nok"}),
		act("add_card", map[string]any{"step": "in_progress", "category": "Freios", "title": "{placa}: freio", "appointment": "Freio com falha"}),
	)}
}

func TestRobotsCRUDValidationAndIsolation(t *testing.T) {
	ctx := context.Background()
	f := newRobotFx(t)
	svc := f.env.svc

	good, err := svc.CreateRobot(ctx, f.scopeA, f.comparator("Comparador"))
	require.NoError(t, err)
	require.Equal(t, "checklist_submitted", good.TriggerType)
	require.Contains(t, good.TriggerSummary, "Checklist finalizado")
	require.Len(t, good.Nodes, 3)
	require.Equal(t, []string{"t1", "c1", "a1"}, []string{good.Nodes[0].NodeKey, good.Nodes[1].NodeKey, good.Nodes[2].NodeKey})
	require.Equal(t, []string{"c1"}, good.Nodes[0].ChildrenKeys)
	require.Equal(t, []string{"c1"}, good.Nodes[2].ParentKeys)
	require.Equal(t, "yes", good.Nodes[2].Config["branch"])

	// recusas: cada uma com mensagem em português
	bad := func(name string, r ops.AutomationRobot, want string) {
		t.Helper()
		r.Name = name
		_, err := svc.CreateRobot(ctx, f.scopeA, r)
		require.Error(t, err, name)
		require.ErrorIs(t, err, ops.ErrValidation, name)
		require.Contains(t, err.Error(), want, name)
	}
	_, err = svc.CreateRobot(ctx, f.scopeA, ops.AutomationRobot{Name: " ", Nodes: f.comparator("x").Nodes})
	require.Error(t, err)
	bad("sem passos", ops.AutomationRobot{}, "gatilho")
	bad("sem ação", ops.AutomationRobot{Nodes: nodes(trig("schedule", map[string]any{"time": "08:00"}))}, "ao menos uma ação")
	many := []ops.RobotNode{trig("schedule", map[string]any{"time": "08:00"})}
	for i := 0; i < 11; i++ {
		many = append(many, act("stock_replenishment", map[string]any{}))
	}
	bad("ações demais", ops.AutomationRobot{Nodes: many}, "no máximo 10 ações")
	bad("hora ruim", ops.AutomationRobot{Nodes: nodes(trig("schedule", map[string]any{"time": "8h"}), act("stock_replenishment", nil))}, "hora")
	bad("caminho não sem condição", ops.AutomationRobot{Nodes: nodes(trig("schedule", map[string]any{"time": "08:00"}), act("stock_replenishment", map[string]any{"branch": "no"}))}, "caminho Não")
	bad("resposta sem checklist", ops.AutomationRobot{Nodes: nodes(trig("schedule", map[string]any{"time": "08:00"}),
		cond("checklist_answer", map[string]any{"template_id": f.tplA.String(), "question_code": "freio", "op": "eq", "value": "x"}),
		act("stock_replenishment", nil))}, "só vale com o gatilho")
	bad("card sem ativo", ops.AutomationRobot{Nodes: nodes(trig("schedule", map[string]any{"time": "08:00"}),
		act("add_card", map[string]any{"step": "open"}))}, "precisa de um ativo")
	bad("mover sem O.S.", ops.AutomationRobot{Nodes: nodes(trig("nonconformity", map[string]any{}),
		act("move_card", map[string]any{"step": "open"}))}, "precisa de uma O.S.")
	bad("e-mail livre", ops.AutomationRobot{Nodes: nodes(trig("schedule", map[string]any{"time": "08:00"}),
		act("send_email", map[string]any{"emails": []any{"fora@x.com"}, "subject": "a", "body": "b"}))}, "quem recebe")
	bad("operador", ops.AutomationRobot{Nodes: nodes(trig("checklist_submitted", map[string]any{}),
		cond("checklist_answer", map[string]any{"template_id": f.tplA.String(), "question_code": "freio", "op": "parece", "value": "x"}),
		act("stock_replenishment", nil))}, "comparar")

	// referências de outra empresa ou inexistentes
	cross := func(name string, tr ops.RobotNode, c *ops.RobotNode, a ops.RobotNode, want string) {
		t.Helper()
		n := []ops.RobotNode{tr}
		if c != nil {
			n = append(n, *c)
		}
		bad(name, ops.AutomationRobot{Nodes: append(n, a)}, want)
	}
	okAct := act("send_notification", map[string]any{"roles": []any{"manager"}, "title": "t", "body": "b"})
	cross("formulário de outra empresa", trig("checklist_submitted", map[string]any{"template_ids": []any{f.tplB.String()}}), nil, okAct, "Formulário não encontrado")
	cOther := cond("checklist_answer", map[string]any{"template_id": f.tplB.String(), "question_code": "freio", "op": "eq", "value": "nok"})
	cross("condição de formulário de outra empresa", trig("checklist_submitted", map[string]any{}), &cOther, okAct, "Formulário não encontrado")
	cNoQ := cond("checklist_answer", map[string]any{"template_id": f.tplA.String(), "question_code": "inexistente", "op": "eq", "value": "nok"})
	cross("questão inexistente", trig("checklist_submitted", map[string]any{}), &cNoQ, okAct, "questão escolhida não existe")
	cUnit := cond("unit", map[string]any{"unit_ids": []any{f.unitB.String()}})
	cross("filial de outra empresa", trig("checklist_submitted", map[string]any{}), &cUnit, okAct, "Filial não encontrada")
	cross("usuário de outra empresa", trig("service_order", map[string]any{"event": "created"}), nil,
		act("assign_member", map[string]any{"responsible_id": f.userB.String()}), "usuário ativo desta empresa")
	cross("destinatário de outra empresa", trig("schedule", map[string]any{"time": "08:00"}), nil,
		act("send_push", map[string]any{"user_ids": []any{f.userB.String()}, "title": "t", "body": "b"}), "usuário ativo desta empresa")
	cross("campo inexistente", trig("checklist_submitted", map[string]any{}), nil,
		act("update_field", map[string]any{"field_code": "nao_existe", "source": "plate"}), "campo personalizado")

	// editar, renomear, duplicar, ligar/desligar
	newName := "Comparador renomeado"
	upd, err := svc.UpdateRobot(ctx, f.scopeA, good.ID, ops.RobotPatch{Name: &newName})
	require.NoError(t, err)
	require.Equal(t, newName, upd.Name)
	require.Len(t, upd.Nodes, 3, "renomear não mexe nos passos")
	_, err = svc.CreateRobot(ctx, f.scopeA, f.comparator(newName))
	require.ErrorContains(t, err, "Já existe um robô com este nome")
	two := []ops.RobotNode{trig("schedule", map[string]any{"time": "09:30", "weekdays": []any{1, 2, 3}}), act("stock_replenishment", nil)}
	upd, err = svc.UpdateRobot(ctx, f.scopeA, good.ID, ops.RobotPatch{Nodes: &two})
	require.NoError(t, err)
	require.Equal(t, "schedule", upd.TriggerType)
	require.Contains(t, upd.TriggerSummary, "seg, ter, qua às 09:30")
	dup, err := svc.DuplicateRobot(ctx, f.scopeA, good.ID)
	require.NoError(t, err)
	require.Equal(t, newName+" (cópia)", dup.Name)
	require.False(t, dup.Enabled)
	dup2, err := svc.DuplicateRobot(ctx, f.scopeA, good.ID)
	require.NoError(t, err)
	require.NotEqual(t, dup.Name, dup2.Name)
	tg, err := svc.ToggleRobot(ctx, f.scopeA, dup.ID)
	require.NoError(t, err)
	require.True(t, tg.Enabled)

	// outra empresa não lê nem altera
	listB, err := svc.ListRobots(ctx, f.scopeB)
	require.NoError(t, err)
	require.Empty(t, listB)
	_, err = svc.GetRobot(ctx, f.scopeB, good.ID)
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.UpdateRobot(ctx, f.scopeB, good.ID, ops.RobotPatch{Name: &newName})
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.DuplicateRobot(ctx, f.scopeB, good.ID)
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.ToggleRobot(ctx, f.scopeB, good.ID)
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.ExecuteRobot(ctx, f.scopeB, good.ID)
	require.ErrorIs(t, err, ops.ErrNotFound)
	require.ErrorIs(t, svc.DeleteRobot(ctx, f.scopeB, good.ID), ops.ErrNotFound)
	_, err = svc.GetRobot(ctx, f.scopeA, "nao-e-uuid")
	require.ErrorIs(t, err, ops.ErrNotFound)

	// "Executar agora" só para agenda
	cmp, err := svc.CreateRobot(ctx, f.scopeA, f.comparator("Só por evento"))
	require.NoError(t, err)
	_, err = svc.ExecuteRobot(ctx, f.scopeA, cmp.ID)
	require.ErrorContains(t, err, "roda sozinho")

	// catálogo traz só o que é da empresa
	cat, err := svc.RobotCatalog(ctx, f.scopeA)
	require.NoError(t, err)
	require.Len(t, cat.Forms, 1)
	require.Equal(t, "Inspeção rob-a", cat.Forms[0].Name)
	require.Len(t, cat.Forms[0].Questions, 2)
	require.Len(t, cat.Users, 1)
	require.Len(t, cat.Units, 1)
	require.Len(t, cat.CustomFields, 2)
	require.Equal(t, 10, cat.Limits["max_actions"])
	require.Len(t, ops.RobotTemplates(), 1)
	require.Equal(t, "combo:checklist-comparator", ops.RobotTemplates()[0].ID)

	// excluir apaga o robô e o histórico dele
	_, err = f.env.pools.Worker.Exec(ctx, `insert into robot_runs (tenant_id, robot_id, event_key, trigger_type, status) values ($1, $2, 'k', 'schedule', 'executed')`, f.tenantA, dup.ID)
	require.NoError(t, err)
	require.NoError(t, svc.DeleteRobot(ctx, f.scopeA, dup.ID))
	var n int
	require.NoError(t, f.env.pools.Worker.QueryRow(ctx, `select count(*) from robot_runs where robot_id = $1`, dup.ID).Scan(&n))
	require.Zero(t, n)
	_, err = svc.GetRobot(ctx, f.scopeA, dup.ID)
	require.ErrorIs(t, err, ops.ErrNotFound)
}

// Os três robôs fixos viram robôs comuns no formato novo; o down volta ao que era; o up repete.
func TestRobotsMigrationOfFixedRobots(t *testing.T) {
	ctx := context.Background()
	adminURL := startPostgres(t)
	t.Setenv("KXFLEET_API_DB_PASSWORD", testAPIPassword)
	t.Setenv("KXFLEET_WORKER_DB_PASSWORD", testWorkerPassword)
	t.Setenv("KXFLEET_MIGRATE_DB_PASSWORD", testMigratePassword)
	goose.SetBaseFS(dbmigrations.Migrations)
	require.NoError(t, goose.SetDialect("postgres"))
	conn, err := sql.Open("pgx", adminURL)
	require.NoError(t, err)
	t.Cleanup(func() { _ = conn.Close() })
	require.NoError(t, goose.UpTo(conn, "migrations", 43))

	admin, err := pgx.Connect(ctx, adminURL)
	require.NoError(t, err)
	t.Cleanup(func() { _ = admin.Close(ctx) })
	var tenant string
	require.NoError(t, admin.QueryRow(ctx, `with p as (insert into partners (slug, name) values ('p-mg', 'P') returning id)
	  insert into tenants (partner_id, slug, name) select id, 'mg', 'Mg' from p returning id::text`).Scan(&tenant))
	for _, x := range [][2]string{{"Robô NC", "nc_critical_to_os"}, {"Robô estoque", "stock_replenishment"}, {"Robô SLA", "overdue_os_alert"}} {
		_, err := admin.Exec(ctx, `insert into automation_robots (tenant_id, name, trigger_type, last_status, runs_count) values ($1, $2, $3, 'success', 4)`, tenant, x[0], x[1])
		require.NoError(t, err)
	}
	require.NoError(t, goose.UpTo(conn, "migrations", 67))

	type row struct{ trigger, from, status, kinds string }
	read := func() map[string]row {
		rows, err := admin.Query(ctx, `select name, trigger_type, migrated_from, last_status, (select string_agg(n->>'type', ',' order by ord) from jsonb_array_elements(nodes) with ordinality as e(n, ord)) from automation_robots`)
		require.NoError(t, err)
		defer rows.Close()
		out := map[string]row{}
		for rows.Next() {
			var name string
			var r row
			require.NoError(t, rows.Scan(&name, &r.trigger, &r.from, &r.status, &r.kinds))
			out[name] = r
		}
		return out
	}
	got := read()
	require.Equal(t, row{"nonconformity", "nc_critical_to_os", "executed", "nonconformity,add_card"}, got["Robô NC"])
	require.Equal(t, row{"stock_movement", "stock_replenishment", "executed", "stock_movement,stock_replenishment"}, got["Robô estoque"])
	require.Equal(t, row{"schedule", "overdue_os_alert", "executed", "schedule,overdue_os,send_notification"}, got["Robô SLA"])

	// os robôs migrados passam na validação do motor
	pools, err := kxdb.NewPools(ctx, roleURL(t, adminURL, "kxfleet_api", testAPIPassword), roleURL(t, adminURL, "kxfleet_worker", testWorkerPassword))
	require.NoError(t, err)
	t.Cleanup(pools.Close)
	svc := ops.NewService(pools, make([]byte, 32), "k1", &captureEmail{})
	tid, _ := uuid.Parse(tenant)
	list, err := svc.ListRobots(ctx, kxdb.Scope{TenantID: tid})
	require.NoError(t, err)
	require.Len(t, list, 3)
	for _, r := range list {
		_, err := svc.UpdateRobot(ctx, kxdb.Scope{TenantID: tid}, r.ID, ops.RobotPatch{Nodes: &r.Nodes})
		require.NoError(t, err, r.Name)
	}

	require.NoError(t, goose.DownTo(conn, "migrations", 43))
	back := map[string]string{}
	rows, err := admin.Query(ctx, `select name, trigger_type from automation_robots`)
	require.NoError(t, err)
	for rows.Next() {
		var n, tt string
		require.NoError(t, rows.Scan(&n, &tt))
		back[n] = tt
	}
	rows.Close()
	require.Equal(t, map[string]string{"Robô NC": "nc_critical_to_os", "Robô estoque": "stock_replenishment", "Robô SLA": "overdue_os_alert"}, back)
	require.NoError(t, goose.UpTo(conn, "migrations", 67))
	require.Len(t, read(), 3)
}
