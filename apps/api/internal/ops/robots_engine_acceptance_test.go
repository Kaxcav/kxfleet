package ops_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/access"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/metrics"
	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/events"
	"kxfleet/api/internal/platform/httpx"
)

type engineFx struct {
	*robotFx
	t      *testing.T
	ctx    context.Context
	runner *metrics.Runner
}

func newEngineFx(t *testing.T) *engineFx {
	f := newRobotFx(t)
	f.env.svc.SetPolicy(access.NewService(f.env.pools))
	e := &engineFx{robotFx: f, t: t, ctx: context.Background(), runner: metrics.NewRunner(f.env.pools, f.env.svc.RobotConsumer())}
	// o consumidor começa no fim do outbox: a primeira leva só marca o ponto de partida
	_, err := e.runner.ProcessOnce(e.ctx, "robots")
	require.NoError(t, err)
	return e
}

func (e *engineFx) exec(sql string, args ...any) {
	e.t.Helper()
	_, err := e.env.pools.Worker.Exec(e.ctx, sql, args...)
	require.NoError(e.t, err)
}

func (e *engineFx) count(sql string, args ...any) int {
	e.t.Helper()
	var n int
	require.NoError(e.t, e.env.pools.Worker.QueryRow(e.ctx, sql, args...).Scan(&n))
	return n
}

// checklist grava um checklist aceito (como a ingestão faz) e emite o evento checklist.submitted
// pelo outbox; o consumidor do runner enfileira os robôs e RobotTick roda a fila.
func (e *engineFx) checklist(tenant, tpl, unit, vehicle uuid.UUID, answers map[string]string) uuid.UUID {
	e.t.Helper()
	var version uuid.UUID
	require.NoError(e.t, e.env.pools.Worker.QueryRow(e.ctx, `select id from checklist_template_versions where template_id = $1`, tpl).Scan(&version))
	id, now := uuid.New(), time.Now().UTC()
	e.exec(`insert into checklists (id, tenant_id, unit_id, template_version_id, client_id, result, started_at, completed_at, payload_hash)
	        values ($1,$2,$3,$4,$5,'approved',$6,$6,'\x01')`, id, tenant, unit, version, uuid.New(), now)
	e.exec(`insert into checklist_vehicles (checklist_id, completed_at, vehicle_id, tenant_id, role) values ($1,$2,$3,$4,'primary')`, id, now, vehicle, tenant)
	for code, ans := range answers {
		e.exec(`insert into checklist_items (checklist_id, completed_at, tenant_id, section_code, item_code, answer) values ($1,$2,$3,'s1',$4,$5)`, id, now, tenant, code, ans)
	}
	require.NoError(e.t, e.env.pools.WithWorkerTx(e.ctx, func(tx pgx.Tx) error {
		return events.Emit(e.ctx, tx, events.Event{TenantID: tenant, Type: "checklist.submitted", AggregateType: "checklist", AggregateID: id,
			Payload: map[string]any{"unit_id": unit.String(), "vehicle_ids": []string{vehicle.String()}, "result": "approved"}})
	}))
	_, err := e.runner.ProcessOnce(e.ctx, "robots")
	require.NoError(e.t, err)
	return id
}

func (e *engineFx) tick() {
	e.t.Helper()
	_, err := e.env.svc.RobotTick(e.ctx, time.Now(), true)
	require.NoError(e.t, err)
}

func (e *engineFx) activities(scope string, robotID string) []ops.RobotActivity {
	e.t.Helper()
	sc := e.scopeA
	if scope == "B" {
		sc = e.scopeB
	}
	items, _, err := e.env.svc.ListRobotActivities(e.ctx, sc, ops.RobotActivityFilter{RobotID: robotID, Limit: 100})
	require.NoError(e.t, err)
	return items
}

func (e *engineFx) policy(version int, doc string) {
	e.exec(`update access_policy_versions set status='superseded', superseded_at=now() where tenant_id=$1 and status='published'`, e.tenantA)
	e.exec(`insert into access_policy_versions (tenant_id, version, status, document, note, published_at) values ($1,$2,'published',$3::jsonb,'t',now())`, e.tenantA, version, doc)
}

func TestRobotsEngineChecklistEndToEnd(t *testing.T) {
	e := newEngineFx(t)
	svc := e.env.svc
	notifs := func(title string) int {
		return e.count(`select count(*) from notifications where tenant_id = $1 and payload->>'title' = $2`, e.tenantA, title)
	}

	// robô principal: avaria no freio abre O.S. na etapa escolhida, marca o responsável, muda a
	// criticidade, atualiza um campo do ativo e avisa os gestores; sem avaria avisa que está tudo certo
	cmp := e.comparator("Freio")
	cmp.Nodes = append(cmp.Nodes,
		act("assign_member", map[string]any{"responsible_id": e.userA.String(), "executor_id": e.userA.String()}),
		act("set_criticality", map[string]any{"criticality": "high"}),
		act("update_field", map[string]any{"field_code": "obs", "source": "plate"}),
		act("send_notification", map[string]any{"roles": []any{"manager"}, "title": "Freio {placa}", "body": "O.S. {os} em {etapa}"}),
		act("send_notification", map[string]any{"branch": "no", "roles": []any{"manager"}, "title": "Tudo certo {placa}", "body": "sem avaria"}),
	)
	robot, err := svc.CreateRobot(e.ctx, e.scopeA, cmp)
	require.NoError(t, err)

	// 1. avaria: executado
	e.checklist(e.tenantA, e.tplA, e.unitA, e.vehA, map[string]string{"freio": "nok"})
	e.tick()
	acts := e.activities("A", robot.ID)
	require.Len(t, acts, 1)
	require.Equal(t, "executed", acts[0].Status, acts[0].Response)
	require.Equal(t, "Executado", acts[0].StatusLabel)
	det, err := svc.GetRobotActivity(e.ctx, e.scopeA, acts[0].ID)
	require.NoError(t, err)
	require.Len(t, det.Steps, 8)
	require.Equal(t, "Valeu. Resposta: nok.", det.Steps[1].Response)
	require.Equal(t, "skipped", det.Steps[7].Status, "caminho Não não seguido")
	for _, s := range det.Steps[:7] {
		require.Equal(t, "ok", s.Status, s.Response)
	}
	var step, crit, resp string
	var orders int
	require.NoError(t, e.env.pools.Worker.QueryRow(e.ctx, `select count(*), min(step), min(criticality), min(responsible_id::text) from service_orders where tenant_id=$1 and vehicle_id=$2`, e.tenantA, e.vehA).Scan(&orders, &step, &crit, &resp))
	require.Equal(t, 1, orders)
	require.Equal(t, "in_progress", step)
	require.Equal(t, "high", crit)
	require.Equal(t, e.userA.String(), resp)
	require.Equal(t, 1, e.count(`select count(*) from service_order_appointments where tenant_id=$1 and name='Freio com falha' and category='Freios'`, e.tenantA))
	var obs string
	require.NoError(t, e.env.pools.Worker.QueryRow(e.ctx, `select metadata->'custom_fields'->>'obs' from vehicles where id=$1`, e.vehA).Scan(&obs))
	require.Equal(t, "ROB1A23", obs)
	require.Equal(t, 1, notifs("Freio ROB1A23"))
	require.Equal(t, 0, notifs("Tudo certo ROB1A23"))
	var body string
	require.NoError(t, e.env.pools.Worker.QueryRow(e.ctx, `select payload->>'body' from notifications where payload->>'title' = 'Freio ROB1A23'`).Scan(&body))
	require.Contains(t, body, "OS-")
	require.Contains(t, body, "Em andamento")

	// 2. sem avaria: Efetuada (caminho Não)
	e.checklist(e.tenantA, e.tplA, e.unitA, e.vehA, map[string]string{"freio": "ok"})
	e.tick()
	acts = e.activities("A", robot.ID)
	require.Len(t, acts, 2)
	require.Equal(t, "done", acts[0].Status, acts[0].Response)
	require.Equal(t, "Efetuada", acts[0].StatusLabel)
	require.Equal(t, 1, notifs("Tudo certo ROB1A23"))
	require.Equal(t, 1, orders1(e), "nenhuma O.S. nova")

	// 3. Filtrada: condição não valeu e o robô não tem caminho Não
	only, err := svc.CreateRobot(e.ctx, e.scopeA, e.comparator("Só avaria"))
	require.NoError(t, err)
	e.checklist(e.tenantA, e.tplA, e.unitA, e.vehA, map[string]string{"freio": "ok"})
	e.tick()
	fa := e.activities("A", only.ID)
	require.Len(t, fa, 1)
	require.Equal(t, "filtered", fa[0].Status)
	require.Equal(t, "Filtrada", fa[0].StatusLabel)
	filtered, _, err := svc.ListRobotActivities(e.ctx, e.scopeA, ops.RobotActivityFilter{Status: "filtered"})
	require.NoError(t, err)
	require.Len(t, filtered, 1)
	r2, err := svc.GetRobot(e.ctx, e.scopeA, only.ID)
	require.NoError(t, err)
	require.Equal(t, 1, r2.RunsCount)
	require.Equal(t, "filtered", r2.LastStatus)

	// 4. idempotência: o mesmo evento chega de novo (o outbox repete) e não roda o robô outra vez
	var ev dbgen.Event
	var payload []byte
	require.NoError(t, e.env.pools.Worker.QueryRow(e.ctx, `select id, tenant_id, type, aggregate_id, payload from events where type='checklist.submitted' order by seq desc limit 1`).Scan(&ev.ID, &ev.TenantID, &ev.Type, &ev.AggregateID, &payload))
	ev.Payload = payload
	before := e.count(`select count(*) from robot_runs`)
	for i := 0; i < 2; i++ {
		require.NoError(t, e.env.pools.WithWorkerTx(e.ctx, func(tx pgx.Tx) error { return svc.RobotConsumer().Apply(e.ctx, tx, nil, ev) }))
	}
	require.Equal(t, before, e.count(`select count(*) from robot_runs`))

	// 5. gatilho com formulário: checklist de outro formulário não dispara
	var tpl2 uuid.UUID
	require.NoError(t, e.env.pools.Worker.QueryRow(e.ctx, `insert into checklist_templates (tenant_id, name, kind, status, current_version) values ($1,'Outro','pre_trip','active',1) returning id`, e.tenantA).Scan(&tpl2))
	e.exec(`insert into checklist_template_versions (tenant_id, template_id, version, status, schema) values ($1,$2,1,'published',$3::jsonb)`, e.tenantA, tpl2, robotSchema)
	before = e.count(`select count(*) from robot_runs where robot_id = $1`, robot.ID)
	e.checklist(e.tenantA, tpl2, e.unitA, e.vehA, map[string]string{"freio": "nok"})
	e.tick()
	require.Equal(t, before, e.count(`select count(*) from robot_runs where robot_id = $1`, robot.ID))

	// 6. ação que falha registra o erro, não derruba o processo e as demais ações seguem
	failing, err := svc.CreateRobot(e.ctx, e.scopeA, ops.AutomationRobot{Name: "Com falha", Enabled: true, Nodes: nodes(
		trig("checklist_submitted", map[string]any{"template_ids": []any{e.tplA.String()}}),
		act("update_field", map[string]any{"field_code": "km_rev", "source": "fixed", "value": "abc"}),
		act("send_notification", map[string]any{"roles": []any{"manager"}, "title": "Depois da falha", "body": "x"}),
	)})
	require.NoError(t, err)
	e.checklist(e.tenantA, e.tplA, e.unitA, e.vehA, map[string]string{"freio": "ok"})
	e.tick()
	fr := e.activities("A", failing.ID)
	require.Len(t, fr, 1)
	require.Equal(t, "attention", fr[0].Status)
	require.Equal(t, "Atenção", fr[0].StatusLabel)
	require.Contains(t, fr[0].Response, "não é um número")
	det, err = svc.GetRobotActivity(e.ctx, e.scopeA, fr[0].ID)
	require.NoError(t, err)
	require.Equal(t, "failed", det.Steps[1].Status)
	require.Equal(t, "ok", det.Steps[2].Status)
	require.Equal(t, 1, notifs("Depois da falha"))

	// 7. isolamento: o robô da empresa B não dispara com o checklist da empresa A,
	// e uma execução com ativo de outra empresa não age nele
	rb, err := svc.CreateRobot(e.ctx, e.scopeB, ops.AutomationRobot{Name: "Robô B", Enabled: true, Nodes: nodes(
		trig("checklist_submitted", map[string]any{}),
		act("add_card", map[string]any{"step": "open", "category": "X"}),
	)})
	require.NoError(t, err)
	e.checklist(e.tenantA, e.tplA, e.unitA, e.vehA, map[string]string{"freio": "nok"})
	e.tick()
	require.Empty(t, e.activities("B", rb.ID))
	require.Equal(t, 0, e.count(`select count(*) from service_orders where tenant_id = $1`, e.tenantB))
	require.Empty(t, e.activities("A", rb.ID), "a empresa A não vê o histórico do robô de B")
	// contexto forjado: execução do robô A com o ativo da empresa B
	runID := uuid.New()
	e.exec(`insert into robot_runs (id, tenant_id, robot_id, event_key, trigger_type, context, status, steps_total)
	        values ($1,$2,$3,'forjado','checklist_submitted',$4::jsonb,'waiting',3)`, runID, e.tenantA, robot.ID,
		`{"vehicle_id":"`+e.vehB.String()+`","plate":"ROB9Z99","template_id":"`+e.tplA.String()+`","checklist_id":"`+uuid.NewString()+`"}`)
	e.tick()
	forged, err := svc.GetRobotActivity(e.ctx, e.scopeA, runID.String())
	require.NoError(t, err)
	require.NotEqual(t, "executed", forged.Status)
	require.Equal(t, 0, e.count(`select count(*) from service_orders where tenant_id = $1`, e.tenantB))
	_, err = svc.GetRobotActivity(e.ctx, e.scopeB, runID.String())
	require.ErrorIs(t, err, ops.ErrNotFound)

	// 8. Central de controle: auto.robos desligada = nenhum robô roda (evento, agenda e "Executar agora")
	sched, err := svc.CreateRobot(e.ctx, e.scopeA, ops.AutomationRobot{Name: "Agenda", Enabled: true, Nodes: nodes(
		trig("schedule", map[string]any{"time": "00:00", "weekdays": []any{}}),
		act("send_notification", map[string]any{"roles": []any{"manager"}, "title": "Agendado", "body": "x"}),
	)})
	require.NoError(t, err)
	e.policy(1, `{"modules":{"auto.robos":false}}`)
	runsBefore := e.count(`select count(*) from robot_runs where tenant_id = $1`, e.tenantA)
	ordersBefore := orders1(e)
	e.checklist(e.tenantA, e.tplA, e.unitA, e.vehA, map[string]string{"freio": "nok"})
	_, err = svc.RobotTick(e.ctx, time.Now().Add(0), true)
	require.NoError(t, err)
	// a hora da agenda "00:00": simula as 00:05 no fuso da empresa
	loc, _ := time.LoadLocation("America/Sao_Paulo")
	n := time.Now().In(loc)
	at := time.Date(n.Year(), n.Month(), n.Day(), 0, 5, 0, 0, loc)
	_, err = svc.RobotTick(e.ctx, at, true)
	require.NoError(t, err)
	require.Equal(t, runsBefore, e.count(`select count(*) from robot_runs where tenant_id = $1`, e.tenantA), "nada entra na fila")
	require.Equal(t, ordersBefore, orders1(e))
	res, err := svc.ExecuteRobot(e.ctx, e.scopeA, sched.ID)
	require.NoError(t, err)
	require.False(t, res.Executed)
	require.Contains(t, res.Detail, "Central de controle")
	// execução que já estava na fila quando a chave foi desligada: vira Filtrada e não age
	qid := uuid.New()
	e.exec(`insert into robot_runs (id, tenant_id, robot_id, event_key, trigger_type, status) values ($1,$2,$3,'na-fila','schedule','waiting')`, qid, e.tenantA, sched.ID)
	e.tick()
	q, err := svc.GetRobotActivity(e.ctx, e.scopeA, qid.String())
	require.NoError(t, err)
	require.Equal(t, "filtered", q.Status)
	require.Equal(t, 0, notifs("Agendado"))

	// religado: a agenda dispara uma vez por dia (idempotente) e "Executar agora" funciona
	e.policy(2, `{}`)
	_, err = svc.RobotTick(e.ctx, at, true)
	require.NoError(t, err)
	_, err = svc.RobotTick(e.ctx, at.Add(time.Minute), true)
	require.NoError(t, err)
	require.Equal(t, 1, notifs("Agendado"), "a mesma hora marcada não roda duas vezes")
	res, err = svc.ExecuteRobot(e.ctx, e.scopeA, sched.ID)
	require.NoError(t, err)
	require.True(t, res.Executed, res.Detail)
	require.Equal(t, 1, res.Affected)
	require.NotEmpty(t, res.ActivityID)
	require.Equal(t, 2, notifs("Agendado"))
	// fora da janela de 30 min não recupera
	_, err = svc.RobotTick(e.ctx, at.Add(5*time.Hour), true)
	require.NoError(t, err)
	require.Equal(t, 2, notifs("Agendado"))
}

func orders1(e *engineFx) int {
	return e.count(`select count(*) from service_orders where tenant_id = $1 and vehicle_id = $2`, e.tenantA, e.vehA)
}

func TestRobotsEngineServiceOrderTriggersAndDepth(t *testing.T) {
	e := newEngineFx(t)
	svc := e.env.svc
	notifs := func(title string) int {
		return e.count(`select count(*) from notifications where tenant_id = $1 and payload->>'title' = $2`, e.tenantA, title)
	}
	mk := func(name string, tr map[string]any, a ops.RobotNode, extra ...ops.RobotNode) ops.AutomationRobot {
		r, err := svc.CreateRobot(e.ctx, e.scopeA, ops.AutomationRobot{Name: name, Enabled: true, Nodes: append(nodes(trig("service_order", tr), a), extra...)})
		require.NoError(t, err)
		return r
	}
	note := func(title string) ops.RobotNode {
		return act("send_notification", map[string]any{"roles": []any{"manager"}, "title": title + " {os}", "body": "x"})
	}
	mk("criada", map[string]any{"event": "created"}, note("Criada"))
	mk("etapa", map[string]any{"event": "step_changed"}, note("Etapa"))
	mk("concluida", map[string]any{"event": "completed"}, note("Concluída"))
	mk("cancelada", map[string]any{"event": "cancelled"}, note("Cancelada"))
	// condição sobre a O.S.: só criticidade urgente
	_, err := svc.CreateRobot(e.ctx, e.scopeA, ops.AutomationRobot{Name: "so urgente", Enabled: true, Nodes: nodes(
		trig("service_order", map[string]any{"event": "created"}),
		cond("os_field", map[string]any{"field": "criticality", "values": []any{"urgent"}}),
		note("SoUrgente"))})
	require.NoError(t, err)

	e.tick() // marca o ponto de partida do histórico
	e.exec(`update robot_cursors set last_at = now() - interval '1 hour' where name = 'so_history'`)
	settle := func() {
		e.exec(`update service_order_history set created_at = created_at - interval '5 seconds' where created_at > now() - interval '4 seconds'`)
		e.tick()
	}

	o1, err := svc.CreateServiceOrder(e.ctx, e.scopeA, ops.ServiceOrderItem{Title: "Uma", VehicleID: e.vehA.String()})
	require.NoError(t, err)
	settle()
	require.Equal(t, 1, notifs("Criada "+o1.Code))
	require.Equal(t, 0, notifs("SoUrgente "+o1.Code), "criticidade não é urgente")
	u := "urgent"
	o2, err := svc.CreateServiceOrder(e.ctx, e.scopeA, ops.ServiceOrderItem{Title: "Duas", VehicleID: e.vehA.String(), Criticality: &u})
	require.NoError(t, err)
	settle()
	require.Equal(t, 1, notifs("SoUrgente "+o2.Code))

	_, err = svc.AdvanceServiceOrder(e.ctx, e.scopeA, o1.ID, "in_progress")
	require.NoError(t, err)
	settle()
	require.Equal(t, 1, notifs("Etapa "+o1.Code))
	require.Equal(t, 0, notifs("Concluída "+o1.Code))
	_, err = svc.AdvanceServiceOrder(e.ctx, e.scopeA, o1.ID, "completed")
	require.NoError(t, err)
	settle()
	require.Equal(t, 2, notifs("Etapa "+o1.Code))
	require.Equal(t, 1, notifs("Concluída "+o1.Code))
	_, err = svc.CancelServiceOrder(e.ctx, e.scopeA, o2.ID, "teste")
	require.NoError(t, err)
	settle()
	require.Equal(t, 1, notifs("Cancelada "+o2.Code))
	settle()
	require.Equal(t, 1, notifs("Cancelada "+o2.Code), "o histórico já lido não dispara de novo")

	// laço: um robô move para "aguardando peças" quando muda de etapa; outro move para "em andamento".
	// A cadeia para no limite de profundidade e o último elo aparece como Atenção.
	e.exec(`delete from automation_robots where tenant_id = $1`, e.tenantA)
	mk("vai", map[string]any{"event": "step_changed"}, act("move_card", map[string]any{"step": "waiting_parts"}))
	mk("volta", map[string]any{"event": "step_changed"}, act("move_card", map[string]any{"step": "in_progress"}))
	o3, err := svc.CreateServiceOrder(e.ctx, e.scopeA, ops.ServiceOrderItem{Title: "Laço", VehicleID: e.vehA.String()})
	require.NoError(t, err)
	settle()
	_, err = svc.AdvanceServiceOrder(e.ctx, e.scopeA, o3.ID, "waiting_approval")
	require.NoError(t, err)
	for i := 0; i < 12; i++ {
		settle()
	}
	all, _, err := svc.ListRobotActivities(e.ctx, e.scopeA, ops.RobotActivityFilter{Limit: 200})
	require.NoError(t, err)
	require.Less(t, len(all), 200, "o laço é cortado")
	var limited *ops.RobotActivity
	maxDepth := 0
	for i := range all {
		if all[i].Depth > maxDepth {
			maxDepth = all[i].Depth
		}
		if all[i].Status == "attention" && all[i].Depth > 3 {
			limited = &all[i]
		}
	}
	require.NotNil(t, limited, "execução cortada pelo limite de encadeamento")
	require.Contains(t, limited.Response, "Limite de encadeamento")
	require.Equal(t, 4, maxDepth)
	stable := e.count(`select count(*) from service_order_history where service_order_id = $1`, o3.ID)
	for i := 0; i < 3; i++ {
		settle()
	}
	require.Equal(t, stable, e.count(`select count(*) from service_order_history where service_order_id = $1`, o3.ID), "o laço terminou")
}

func TestRobotsEngineStockPreventiveAndLimits(t *testing.T) {
	e := newEngineFx(t)
	svc := e.env.svc
	notifs := func(title string) int {
		return e.count(`select count(*) from notifications where tenant_id = $1 and payload->>'title' = $2`, e.tenantA, title)
	}
	var part uuid.UUID
	require.NoError(t, e.env.pools.Worker.QueryRow(e.ctx, `insert into parts_catalog (tenant_id, sku, name, category, brand, unit_cost, sla_hours, supplier_name, abc_curve)
	  values ($1,'FR-1','Pastilha','Freios','X',10,4,'F','A') returning id`, e.tenantA).Scan(&part))
	var item uuid.UUID
	require.NoError(t, e.env.pools.Worker.QueryRow(e.ctx, `insert into stock_items (tenant_id, part_id, unit_id, balance, minimum, reorder_point) values ($1,$2,$3,50,5,10) returning id`, e.tenantA, part, e.unitA).Scan(&item))
	_, err := svc.CreateRobot(e.ctx, e.scopeA, ops.AutomationRobot{Name: "Mínimo", Enabled: true, Nodes: nodes(
		trig("stock_movement", map[string]any{"level": "minimum"}),
		act("send_notification", map[string]any{"roles": []any{"manager"}, "title": "Mínimo {item}", "body": "x"}))})
	require.NoError(t, err)
	rep, err := svc.CreateRobot(e.ctx, e.scopeA, ops.AutomationRobot{Name: "Reposição", Enabled: true, Nodes: nodes(
		trig("stock_movement", map[string]any{"level": "reorder_point"}),
		act("stock_replenishment", nil))})
	require.NoError(t, err)

	e.tick()
	require.Equal(t, 0, notifs("Mínimo Pastilha"), "estoque acima do mínimo")
	e.exec(`update stock_items set balance = 4 where id = $1`, item)
	e.tick()
	require.Equal(t, 1, notifs("Mínimo Pastilha"))
	e.tick()
	e.tick()
	require.Equal(t, 1, notifs("Mínimo Pastilha"), "dispara só na entrada")
	require.Equal(t, 1, e.count(`select count(*) from acquisitions where tenant_id = $1`, e.tenantA), "pedido de reposição gerado uma vez")
	ra := e.activities("A", rep.ID)
	require.Len(t, ra, 1)
	require.Equal(t, "executed", ra[0].Status, ra[0].Response)
	e.exec(`update stock_items set balance = 50 where id = $1`, item)
	e.tick()
	e.exec(`update stock_items set balance = 3 where id = $1`, item)
	e.tick()
	require.Equal(t, 2, notifs("Mínimo Pastilha"), "saiu e voltou: dispara de novo")

	// plano de preventiva: ativo vencido pelo tempo dispara na entrada
	plan, err := svc.CreatePlan(e.ctx, e.scopeA, ops.PlanDetail{Name: "Revisão", VehicleKind: "light", Enabled: true,
		Intervals:  []ops.PlanInterval{{Unit: "days", Value: 30}},
		Categories: []ops.PlanCategory{{Name: "Motor", Items: []ops.PlanItem{{Name: "Trocar óleo"}}}}})
	require.NoError(t, err)
	_, err = svc.CreatePreventiveRecord(e.ctx, e.scopeA, ops.PreventiveRecordInput{
		VehicleID: e.vehA.String(), PlanID: plan.ID, DoneAt: time.Now().AddDate(0, 0, -50).Format("2006-01-02")})
	require.NoError(t, err)
	_, err = svc.CreateRobot(e.ctx, e.scopeA, ops.AutomationRobot{Name: "Preventiva", Enabled: true, Nodes: nodes(
		trig("preventive_plan", map[string]any{"statuses": []any{"vencida"}}),
		act("send_notification", map[string]any{"roles": []any{"manager"}, "title": "Vencida {placa} {plano}", "body": "x"}))})
	require.NoError(t, err)
	e.tick()
	e.tick()
	require.Equal(t, 1, notifs("Vencida ROB1A23 Revisão"))

	// limite por minuto: com 60 execuções no último minuto a seguinte espera (Esperando)
	for i := 0; i < 60; i++ {
		e.exec(`insert into robot_runs (tenant_id, robot_id, event_key, trigger_type, status, started_at, finished_at) values ($1,$2,$3,'stock_movement','executed',now(),now())`, e.tenantA, rep.ID, "carga-"+uuid.NewString())
	}
	wid := uuid.New()
	e.exec(`insert into robot_runs (id, tenant_id, robot_id, event_key, trigger_type, status) values ($1,$2,$3,'espera','stock_movement','waiting')`, wid, e.tenantA, rep.ID)
	n, err := svc.DrainRobotRuns(e.ctx, 10)
	require.NoError(t, err)
	require.Zero(t, n)
	w, err := svc.GetRobotActivity(e.ctx, e.scopeA, wid.String())
	require.NoError(t, err)
	require.Equal(t, "waiting", w.Status)
	require.Equal(t, "Esperando", w.StatusLabel)
	e.exec(`update robot_runs set started_at = now() - interval '2 minutes' where started_at is not null and event_key like 'carga-%'`)
	n, err = svc.DrainRobotRuns(e.ctx, 10)
	require.NoError(t, err)
	require.Equal(t, 1, n)

	// o histórico traz o JSON esperado
	items, total, err := svc.ListRobotActivities(e.ctx, e.scopeA, ops.RobotActivityFilter{Limit: 5, Offset: 1})
	require.NoError(t, err)
	require.Len(t, items, 5)
	require.Greater(t, total, 60)
	raw, _ := json.Marshal(items[0])
	require.Contains(t, string(raw), `"status_label"`)
	_, _, err = svc.ListRobotActivities(e.ctx, e.scopeA, ops.RobotActivityFilter{Status: "invalida"})
	require.Error(t, err)
}

// As rotas HTTP: formato do JSON, papéis (consulta só lê) e 404 para robô de outra empresa.
func TestRobotsHTTPRoutes(t *testing.T) {
	ctx := context.Background()
	f := newRobotFx(t)
	routes := ops.NewAPI(f.env.svc).Routes()
	do := func(role string, scope kxdb.Scope, method, path string, body any) *httptest.ResponseRecorder {
		t.Helper()
		var buf bytes.Buffer
		if body != nil {
			require.NoError(t, json.NewEncoder(&buf).Encode(body))
		}
		req := httptest.NewRequest(method, path, &buf)
		tenant := scope.TenantID
		req = req.WithContext(httpx.WithPrincipal(req.Context(), httpx.Principal{Scope: scope, ActiveTenantID: tenant,
			Memberships: []dbgen.Membership{{ScopeType: "tenant", TenantID: &tenant, Role: role}}}))
		rec := httptest.NewRecorder()
		routes.ServeHTTP(rec, req)
		return rec
	}
	create := do("manager", f.scopeA, http.MethodPost, "/robots", f.comparator("Via HTTP"))
	require.Equal(t, http.StatusCreated, create.Code, create.Body.String())
	var robot ops.AutomationRobot
	require.NoError(t, json.Unmarshal(create.Body.Bytes(), &robot))

	require.Equal(t, http.StatusOK, do("viewer", f.scopeA, http.MethodGet, "/robots/"+robot.ID, nil).Code)
	require.Equal(t, http.StatusOK, do("viewer", f.scopeA, http.MethodGet, "/robots/catalog", nil).Code)
	require.Equal(t, http.StatusOK, do("viewer", f.scopeA, http.MethodGet, "/robots/templates", nil).Code)
	require.Equal(t, http.StatusOK, do("viewer", f.scopeA, http.MethodGet, "/robots/activities?status=filtered&limit=10", nil).Code)
	for _, c := range []struct{ m, p string }{{http.MethodPatch, "/robots/" + robot.ID}, {http.MethodDelete, "/robots/" + robot.ID}, {http.MethodPost, "/robots/" + robot.ID + "/duplicate"}} {
		require.Equal(t, http.StatusForbidden, do("viewer", f.scopeA, c.m, c.p, map[string]any{}).Code, c.m+" "+c.p)
	}
	patch := do("manager", f.scopeA, http.MethodPatch, "/robots/"+robot.ID, map[string]any{"name": "Renomeado"})
	require.Equal(t, http.StatusOK, patch.Code, patch.Body.String())
	bad := do("manager", f.scopeA, http.MethodPatch, "/robots/"+robot.ID, map[string]any{"nodes": []any{}})
	require.Equal(t, http.StatusBadRequest, bad.Code)
	require.Contains(t, bad.Body.String(), `"error":"O robô precisa começar por um gatilho."`)
	require.Equal(t, http.StatusNotFound, do("manager", f.scopeB, http.MethodGet, "/robots/"+robot.ID, nil).Code)
	require.Equal(t, http.StatusForbidden, do("manager", f.scopeB, http.MethodDelete, "/robots/"+robot.ID, nil).Code, "excluir robô é só do administrador")
	require.Equal(t, http.StatusNotFound, do("tenant_admin", f.scopeB, http.MethodDelete, "/robots/"+robot.ID, nil).Code)
	require.Equal(t, http.StatusNotFound, do("manager", f.scopeB, http.MethodGet, "/robots/activities/"+uuid.NewString(), nil).Code)
	dup := do("manager", f.scopeA, http.MethodPost, "/robots/"+robot.ID+"/duplicate", nil)
	require.Equal(t, http.StatusCreated, dup.Code)
	list := do("manager", f.scopeA, http.MethodGet, "/robots", nil)
	require.Equal(t, http.StatusOK, list.Code)
	var out struct{ Items []ops.AutomationRobot }
	require.NoError(t, json.Unmarshal(list.Body.Bytes(), &out))
	require.Len(t, out.Items, 2)
	require.Equal(t, http.StatusOK, do("tenant_admin", f.scopeA, http.MethodDelete, "/robots/"+robot.ID, nil).Code)
	_ = ctx
}
