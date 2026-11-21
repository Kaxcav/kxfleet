package ops_test

import (
	"context"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/ops"
)

// Item 1 das ligações: a regra de categoria (configuração de Ordem de Serviço) é aplicada em
// todos os pontos em que uma O.S. nasce, e a categoria é validada onde uma pessoa a escolhe.

func ruleCat(t *testing.T, f *osFixture, name string, executor, responsible string) {
	t.Helper()
	c := mustCat(t, f, name, "#007bff")
	_, err := f.env.svc.PutCategoryRule(context.Background(), f.scopeA, c.ID, ops.CategoryRuleInput{
		Enabled: true, ExecutorMode: "specific", ExecutorUserIDs: []string{executor}, DetailOwnerType: "responsible", ResponsibleID: responsible})
	require.NoError(t, err)
}

func TestLigacaoCategoriaNaCriacaoDaOS(t *testing.T) {
	ctx := context.Background()
	f := newOSFixture(t)
	svc := f.env.svc
	bruno := f.newMember(t, "bruno@lig.test", "Bruno", f.tenantA, "active")
	carla := f.newMember(t, "carla@lig.test", "Carla", f.tenantA, "active")

	// empresa sem nenhuma categoria cadastrada: igual a hoje (qualquer texto, nenhuma regra)
	o, err := svc.CreateServiceOrderWithAppointments(ctx, f.scopeA,
		ops.ServiceOrderItem{Title: "Sem configuração", VehicleID: f.vehicle1.String()},
		[]ops.AppointmentInput{{Name: "Qualquer", Category: "Texto livre"}})
	require.NoError(t, err)
	ex, rs := orderRow(t, f, o.ID)
	require.Empty(t, ex)
	require.Empty(t, rs)
	_, err = svc.AddServiceOrderAppointment(ctx, f.scopeA, o.ID, ops.AppointmentInput{Name: "Outro", Category: "Outro texto"})
	require.NoError(t, err)

	// com categorias: a regra de Motor define executor e responsável na criação pelo site
	ruleCat(t, f, "Motor", bruno.String(), carla.String())
	mustCat(t, f, "Elétrica", "#dc3545")
	o2, err := svc.CreateServiceOrderWithAppointments(ctx, f.scopeA,
		ops.ServiceOrderItem{Title: "Com regra", VehicleID: f.vehicle2.String()},
		[]ops.AppointmentInput{{Name: "Óleo", Category: "motor"}})
	require.NoError(t, err)
	ex, rs = orderRow(t, f, o2.ID)
	require.Equal(t, bruno.String(), ex)
	require.Equal(t, carla.String(), rs)
	var cat string
	require.NoError(t, f.env.pools.Worker.QueryRow(ctx, `select category from service_orders where id = $1::uuid`, o2.ID).Scan(&cat))
	require.Equal(t, "Motor", cat, "o nome cadastrado, não o digitado")

	// recusas: categoria fora da lista na criação, no apontamento novo e na edição
	_, err = svc.CreateServiceOrderWithAppointments(ctx, f.scopeA,
		ops.ServiceOrderItem{Title: "Inválida", VehicleID: f.vehicle1.String()},
		[]ops.AppointmentInput{{Name: "X", Category: "Inventada"}})
	require.Contains(t, friendlyMsg(t, err), "Categoria inválida")
	ap, err := svc.AddServiceOrderAppointment(ctx, f.scopeA, o2.ID, ops.AppointmentInput{Name: "Bateria", Category: "ELÉTRICA"})
	require.NoError(t, err)
	require.Equal(t, "Elétrica", ap.Category)
	_, err = svc.AddServiceOrderAppointment(ctx, f.scopeA, o2.ID, ops.AppointmentInput{Name: "Y", Category: "Inventada"})
	require.Contains(t, friendlyMsg(t, err), "Categoria inválida")
	_, err = svc.UpdateAppointment(ctx, f.scopeA, ap.ID, patchOf(map[string]any{"category": "Inventada"}))
	require.Contains(t, friendlyMsg(t, err), "Categoria inválida")
	up, err := svc.UpdateAppointment(ctx, f.scopeA, ap.ID, patchOf(map[string]any{"category": "motor"}))
	require.NoError(t, err)
	require.Equal(t, "Motor", up.Category)

	// O.S. sem escolha de categoria (o "Geral" de reserva) nunca é recusada, mesmo com categorias
	o3, err := svc.CreateServiceOrderWithAppointments(ctx, f.scopeA,
		ops.ServiceOrderItem{Title: "Sem categoria", VehicleID: f.vehicle1.String()}, nil)
	require.NoError(t, err)
	require.NotEmpty(t, o3.ID)

	// outra empresa não é afetada pela configuração
	_, err = svc.CreateServiceOrderWithAppointments(ctx, f.scopeB,
		ops.ServiceOrderItem{Title: "B", VehicleID: f.vehicle1.String()}, nil)
	require.Error(t, err, "o ativo é da empresa A")
}

func TestLigacaoCategoriaNoKanbanEnaPreventiva(t *testing.T) {
	ctx := context.Background()
	f := newPrevFixture(t)
	svc := f.env.svc
	// empresa A: duas categorias com regra, "Geral" (O.S. criada pelo Kanban) e "Preventiva"
	mk := func(name string) {
		c, err := svc.CreateSetupCategory(ctx, f.scopeA, name, "#007bff")
		require.NoError(t, err)
		_, err = svc.PutCategoryRule(ctx, f.scopeA, c.ID, ops.CategoryRuleInput{Enabled: true, ExecutorMode: "specific",
			ExecutorUserIDs: []string{f.userA.String()}, DetailOwnerType: "responsible", ResponsibleID: f.userA.String()})
		require.NoError(t, err)
	}
	mk("Geral")
	mk("Preventiva")
	mk("Motor")

	// Kanban: "Adicionar card" põe o ativo no processo; "Detalhar O.S" abre a O.S. (com a regra da categoria)
	assetCard, err := svc.AddBoardCard(ctx, f.scopeA, f.vehicles["PRE1A11"].String())
	require.NoError(t, err)
	require.True(t, strings.HasPrefix(assetCard.ID, "asset:"))
	card, err := svc.DetailBoardCardOS(ctx, f.scopeA, assetCard.ID)
	require.NoError(t, err)
	var ex *string
	require.NoError(t, f.env.pools.Worker.QueryRow(ctx, `select executor_id::text from service_orders where id = $1::uuid`, strings.TrimPrefix(card.ID, "os:")).Scan(&ex))
	require.NotNil(t, ex)
	require.Equal(t, f.userA.String(), *ex)

	// preventiva: a O.S. nasce com a regra da categoria "Preventiva" e os itens do plano na categoria do plano
	plan := f.plan(t, "Revisão 10 mil", ops.PlanInterval{Unit: "km", Value: 10000})
	res, err := svc.CreatePreventiveOrder(ctx, f.scopeA, f.vehicles["DIA5E55"].String(), plan.ID, "")
	require.NoError(t, err)
	require.NoError(t, f.env.pools.Worker.QueryRow(ctx, `select executor_id::text from service_orders where id = $1::uuid`, res.Order.ID).Scan(&ex))
	require.NotNil(t, ex)
	require.Equal(t, f.userA.String(), *ex)
	// categoria de item do plano que não existe no cadastro ("Freios"): a preventiva não falha
	var n int
	require.NoError(t, f.env.pools.Worker.QueryRow(ctx, `select count(*) from service_order_appointments where service_order_id = $1::uuid and category = 'Freios'`, res.Order.ID).Scan(&n))
	require.Equal(t, 1, n)
}

func TestLigacaoCategoriaNoRobo(t *testing.T) {
	e := newEngineFx(t)
	c, err := e.env.svc.CreateSetupCategory(e.ctx, e.scopeA, "Freios", "#007bff")
	require.NoError(t, err)
	_, err = e.env.svc.PutCategoryRule(e.ctx, e.scopeA, c.ID, ops.CategoryRuleInput{Enabled: true, ExecutorMode: "specific",
		ExecutorUserIDs: []string{e.userA.String()}, DetailOwnerType: "responsible", ResponsibleID: e.userA.String()})
	require.NoError(t, err)
	robot, err := e.env.svc.CreateRobot(e.ctx, e.scopeA, e.comparator("Freio"))
	require.NoError(t, err)
	e.checklist(e.tenantA, e.tplA, e.unitA, e.vehA, map[string]string{"freio": "nok"})
	e.tick()
	acts := e.activities("A", robot.ID)
	require.Len(t, acts, 1)
	require.Equal(t, "executed", acts[0].Status, acts[0].Response)
	require.Equal(t, 1, e.count(`select count(*) from service_orders where tenant_id = $1 and executor_id = $2 and responsible_id = $2`, e.tenantA, e.userA))
}
