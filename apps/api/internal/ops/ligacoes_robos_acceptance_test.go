package ops_test

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/ops"
)

// Itens 2 e 3 das ligações: ações do Kanban nos robôs, gatilho por etapa do quadro e as
// situações da preventiva.

func ligStage(t *testing.T, e *engineFx, step string) string {
	t.Helper()
	var id string
	require.NoError(t, e.env.pools.Worker.QueryRow(e.ctx, `select id::text from board_stages where tenant_id = $1 and step = $2 order by position limit 1`, e.tenantA, step).Scan(&id))
	return id
}

func TestLigacaoRobosAcoesDoKanbanEGatilhoPorEtapa(t *testing.T) {
	e := newEngineFx(t)
	svc := e.env.svc
	notifs := func(title string) int {
		return e.count(`select count(*) from notifications where tenant_id = $1 and payload->>'title' = $2`, e.tenantA, title)
	}
	label, err := svc.CreateLabel(e.ctx, e.scopeA, "Peça", "#ff8800")
	require.NoError(t, err)
	labelB, err := svc.CreateLabel(e.ctx, e.scopeB, "De B", "#ff8800")
	require.NoError(t, err)

	// as ações são aceitas, validadas ao salvar e aparecem no catálogo
	okNodes := nodes(trig("service_order", map[string]any{"event": "created"}),
		act("add_task", map[string]any{"title": "Pedir peça {placa}", "due_days": 2}),
		act("set_label", map[string]any{"label_id": label.ID}),
		act("set_delivery", map[string]any{"days": 3}))
	robot, err := svc.CreateRobot(e.ctx, e.scopeA, ops.AutomationRobot{Name: "Kanban", Enabled: true, Nodes: okNodes})
	require.NoError(t, err)
	require.Equal(t, "Adicionar tarefa", robot.Nodes[1].Label)
	require.Equal(t, "Marcar etiqueta", robot.Nodes[2].Label)
	require.Equal(t, "Data de entrega", robot.Nodes[3].Label)
	created := map[string]any{"event": "created"}
	mail := act("send_notification", map[string]any{"roles": []any{"manager"}, "title": "x", "body": "x"})
	bad := map[string][]ops.RobotNode{
		"tarefa vazia":               nodes(trig("service_order", created), act("add_task", map[string]any{"title": " "})),
		"prazo da tarefa absurdo":    nodes(trig("service_order", created), act("add_task", map[string]any{"title": "x", "due_days": 4000})),
		"etiqueta sem escolher":      nodes(trig("service_order", created), act("set_label", map[string]any{})),
		"etiqueta de outra empresa":  nodes(trig("service_order", created), act("set_label", map[string]any{"label_id": labelB.ID})),
		"entrega sem dias":           nodes(trig("service_order", created), act("set_delivery", map[string]any{})),
		"entrega com dias negativos": nodes(trig("service_order", created), act("set_delivery", map[string]any{"days": -1})),
		"sem O.S. no evento":         nodes(trig("schedule", map[string]any{"time": "08:00"}), act("add_task", map[string]any{"title": "x"})),
		"etapa inexistente":          nodes(trig("service_order", map[string]any{"event": "step_changed", "stage_id": uuid.NewString()}), mail),
		"etapa sem ser mudou":        nodes(trig("service_order", map[string]any{"event": "created", "stage_id": uuid.NewString()}), mail),
	}
	for name, n := range bad {
		_, err := svc.CreateRobot(e.ctx, e.scopeA, ops.AutomationRobot{Name: "Ruim " + name, Nodes: n})
		require.ErrorIs(t, err, ops.ErrValidation, name)
	}
	cat, err := svc.RobotCatalog(e.ctx, e.scopeA)
	require.NoError(t, err)
	require.Len(t, cat.Labels, 1)
	require.Equal(t, "Peça", cat.Labels[0].Name)
	require.GreaterOrEqual(t, len(cat.Stages), 5, "as etapas da empresa vão no catálogo")
	require.Len(t, cat.PreventiveStatuses, 3)
	catB, err := svc.RobotCatalog(e.ctx, e.scopeB)
	require.NoError(t, err)
	require.Len(t, catB.Labels, 1, "cada empresa vê só as suas etiquetas")
	require.Equal(t, "De B", catB.Labels[0].Name)

	// a etapa que a pessoa vê no Kanban: duas etapas na mesma situação "Em andamento"
	progressStage := ligStage(t, e, "in_progress")
	cols, err := svc.CreateStage(e.ctx, e.scopeA, ops.StageCreateInput{Name: "Revisão final", Step: "in_progress", Side: "right", RelativeTo: progressStage})
	require.NoError(t, err)
	var finalStage string
	for _, c := range cols {
		if c.Title == "Revisão final" {
			finalStage = c.ID
		}
	}
	require.NotEmpty(t, finalStage)
	note := func(title string) ops.RobotNode {
		return act("send_notification", map[string]any{"roles": []any{"manager"}, "title": title + " {os}", "body": "x"})
	}
	mkStep := func(name string, tr map[string]any, title string) {
		_, err := svc.CreateRobot(e.ctx, e.scopeA, ops.AutomationRobot{Name: name, Enabled: true, Nodes: nodes(trig("service_order", tr), note(title))})
		require.NoError(t, err)
	}
	mkStep("na-etapa-final", map[string]any{"event": "step_changed", "stage_id": finalStage}, "NaRevisao")
	mkStep("em-andamento", map[string]any{"event": "step_changed", "step": "in_progress"}, "EmAndamento")
	mkStep("qualquer-etapa", map[string]any{"event": "step_changed"}, "Qualquer")
	mkStep("concluida", map[string]any{"event": "completed"}, "Concluida")

	e.tick() // marca o ponto de partida do histórico
	e.exec(`update robot_cursors set last_at = now() - interval '1 hour' where name = 'so_history'`)
	settle := func() {
		e.exec(`update service_order_history set created_at = created_at - interval '5 seconds' where created_at > now() - interval '4 seconds'`)
		e.tick()
	}

	// a O.S. criada dispara o robô das ações do Kanban: tarefa, etiqueta e data de entrega no cartão
	o, err := svc.CreateServiceOrder(e.ctx, e.scopeA, ops.ServiceOrderItem{Title: "Uma", VehicleID: e.vehA.String()})
	require.NoError(t, err)
	settle()
	acts := e.activities("A", robot.ID)
	require.Len(t, acts, 1)
	require.Equal(t, "executed", acts[0].Status, acts[0].Response)
	var title string
	var due *time.Time
	require.NoError(t, e.env.pools.Worker.QueryRow(e.ctx, `select title, due_at from service_order_tasks where service_order_id = $1::uuid`, o.ID).Scan(&title, &due))
	require.Equal(t, "Pedir peça ROB1A23", title)
	require.NotNil(t, due)
	require.Equal(t, 1, e.count(`select count(*) from service_order_labels where service_order_id = $1::uuid and label_id = $2::uuid`, o.ID, label.ID))
	var delivery *time.Time
	require.NoError(t, e.env.pools.Worker.QueryRow(e.ctx, `select delivery_at from service_orders where id = $1::uuid`, o.ID).Scan(&delivery))
	require.NotNil(t, delivery)
	require.WithinDuration(t, time.Now().Add(72*time.Hour), *delivery, 5*time.Minute)
	// o cartão do Kanban enxerga o que o robô criou
	board, err := svc.ListBoard(e.ctx, e.scopeA, ops.BoardFilter{})
	require.NoError(t, err)
	var card *ops.BoardCard
	for i := range board.Board.Cards {
		if board.Board.Cards[i].ID == "os:"+o.ID {
			card = &board.Board.Cards[i]
		}
	}
	require.NotNil(t, card)
	require.Equal(t, 1, card.TasksTotal)
	require.Len(t, card.Labels, 1)
	require.NotEmpty(t, card.DueAt)

	// situação muda (aberta -> em andamento): dispara o de situação e o de "qualquer", não o da etapa final
	_, err = svc.AdvanceServiceOrder(e.ctx, e.scopeA, o.ID, "in_progress")
	require.NoError(t, err)
	settle()
	require.Equal(t, 1, notifs("EmAndamento "+o.Code))
	require.Equal(t, 1, notifs("Qualquer "+o.Code))
	require.Equal(t, 0, notifs("NaRevisao "+o.Code), "caiu na primeira etapa de Em andamento, não na Revisão final")

	// troca de etapa DENTRO da mesma situação (o Kanban grava os NOMES das etapas no histórico):
	// dispara o da etapa escolhida e o de "qualquer", e NÃO o de situação nem o de concluída
	_, err = svc.MoveBoardCard(e.ctx, e.scopeA, "os:"+o.ID, finalStage)
	require.NoError(t, err)
	settle()
	require.Equal(t, 1, notifs("NaRevisao "+o.Code))
	require.Equal(t, 2, notifs("Qualquer "+o.Code))
	require.Equal(t, 1, notifs("EmAndamento "+o.Code), "mudar de etapa dentro da situação não é mudar de situação")
	require.Equal(t, 0, notifs("Concluida "+o.Code))
	// voltar para a etapa anterior: o robô da Revisão final não dispara
	_, err = svc.MoveBoardCard(e.ctx, e.scopeA, "os:"+o.ID, progressStage)
	require.NoError(t, err)
	settle()
	require.Equal(t, 1, notifs("NaRevisao "+o.Code))
	require.Equal(t, 3, notifs("Qualquer "+o.Code))

	// etapa chamada "completed" não vira "concluída" por engano: o nome de uma etapa nunca é lido
	// como código de situação
	cols, err = svc.CreateStage(e.ctx, e.scopeA, ops.StageCreateInput{Name: "completed", Step: "in_progress", Side: "right", RelativeTo: progressStage})
	require.NoError(t, err)
	fake := ""
	for _, c := range cols {
		if c.Title == "completed" {
			fake = c.ID
		}
	}
	_, err = svc.MoveBoardCard(e.ctx, e.scopeA, "os:"+o.ID, fake)
	require.NoError(t, err)
	settle()
	require.Equal(t, 0, notifs("Concluida "+o.Code))

	// concluir de verdade dispara
	_, err = svc.AdvanceServiceOrder(e.ctx, e.scopeA, o.ID, "completed")
	require.NoError(t, err)
	settle()
	require.Equal(t, 1, notifs("Concluida "+o.Code))
}

func TestLigacaoRobosPreventivaComAsTresSituacoes(t *testing.T) {
	e := newEngineFx(t)
	svc := e.env.svc
	// salvar aceita as três; o código antigo "proxima" vira "perto_de_vencer"; lixo é recusado
	mk := func(name string, statuses []any, enabled bool) (ops.AutomationRobot, error) {
		return svc.CreateRobot(e.ctx, e.scopeA, ops.AutomationRobot{Name: name, Enabled: enabled, Nodes: nodes(
			trig("preventive_plan", map[string]any{"statuses": statuses}),
			act("send_notification", map[string]any{"roles": []any{"manager"}, "title": name + " {placa}", "body": "x"}))})
	}
	_, err := mk("lixo", []any{"em_dia"}, false)
	require.ErrorIs(t, err, ops.ErrValidation)
	_, err = mk("vazio", []any{}, false)
	require.ErrorIs(t, err, ops.ErrValidation)
	all, err := mk("todas", []any{"prevista", "perto_de_vencer", "vencida"}, false)
	require.NoError(t, err)
	require.Equal(t, "Plano de preventiva (prevista, perto de vencer, vencida)", all.TriggerSummary)
	legacy, err := mk("antigo", []any{"proxima"}, false)
	require.NoError(t, err)
	require.Equal(t, []any{"perto_de_vencer"}, legacy.Nodes[0].Config["statuses"])
	require.Equal(t, "Plano de preventiva (perto de vencer)", legacy.TriggerSummary)

	// régua do kxfleet: prevista (restam 40 dias), perto de vencer (restam 10) e vencida, no mesmo plano
	plan, err := svc.CreatePlan(e.ctx, e.scopeA, ops.PlanDetail{Name: "Revisão", VehicleKind: "light", Enabled: true,
		Intervals:  []ops.PlanInterval{{Unit: "days", Value: 60}},
		Categories: []ops.PlanCategory{{Name: "Motor", Items: []ops.PlanItem{{Name: "Óleo"}}}}})
	require.NoError(t, err)
	vehicle := func(plate string, daysAgo int) {
		var id uuid.UUID
		require.NoError(t, e.env.pools.Worker.QueryRow(e.ctx, `insert into vehicles (tenant_id, unit_id, plate, kind) values ($1,$2,$3,'truck') returning id`, e.tenantA, e.unitA, plate).Scan(&id))
		_, err := svc.CreatePreventiveRecord(e.ctx, e.scopeA, ops.PreventiveRecordInput{VehicleID: id.String(), PlanID: plan.ID,
			DoneAt: time.Now().AddDate(0, 0, -daysAgo).Format("2006-01-02")})
		require.NoError(t, err)
	}
	vehicle("PRV1A11", 20) // restam 40: prevista
	vehicle("PRT2B22", 50) // restam 10: perto de vencer
	vehicle("VNC3C33", 80) // vencida
	ov, err := svc.PreventiveOverview(e.ctx, e.scopeA)
	require.NoError(t, err)
	got := map[string]string{}
	for _, r := range ov.Ruler {
		got[r.VehiclePlate] = r.Status
	}
	require.Equal(t, "prevista", got["PRV1A11"])
	require.Equal(t, "perto_de_vencer", got["PRT2B22"])
	require.Equal(t, "vencida", got["VNC3C33"])

	notifs := func(title string) int {
		return e.count(`select count(*) from notifications where tenant_id = $1 and payload->>'title' = $2`, e.tenantA, title)
	}
	for name, sts := range map[string][]any{"so-prevista": {"prevista"}, "so-perto": {"perto_de_vencer"}, "so-vencida": {"vencida"}} {
		_, err := mk(name, sts, true)
		require.NoError(t, err)
	}
	e.tick()
	e.tick()
	require.Equal(t, 1, notifs("so-prevista PRV1A11"))
	require.Equal(t, 0, notifs("so-prevista PRT2B22"))
	require.Equal(t, 1, notifs("so-perto PRT2B22"), "o código novo da régua é entendido pelo motor")
	require.Equal(t, 0, notifs("so-perto VNC3C33"))
	require.Equal(t, 1, notifs("so-vencida VNC3C33"))
	require.Equal(t, 0, notifs("so-vencida PRV1A11"))
}
