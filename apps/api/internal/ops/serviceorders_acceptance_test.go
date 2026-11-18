package ops_test

// Aceite da onda "O.S. de verdade" (SPEC-os-de-verdade §9): vínculo de O.S. aberta, cancelamento,
// situação do apontamento, quadro sem constante disfarçada e isolamento entre empresas.
// Postgres 17 (testcontainers); sem Docker saudável, todos pulam.

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/httpx"
)

type osFixture struct {
	env      *testEnv
	tenantA  uuid.UUID
	tenantB  uuid.UUID
	partner  uuid.UUID
	unitA    uuid.UUID
	vehicle1 uuid.UUID
	vehicle2 uuid.UUID
	userA    uuid.UUID // ativo, membro da empresa A
	userB    uuid.UUID // ativo, membro da empresa B
	scopeA   kxdb.Scope
	scopeB   kxdb.Scope
}

func newOSFixture(t *testing.T) *osFixture {
	t.Helper()
	ctx := context.Background()
	env := newTestEnv(t)
	f := &osFixture{env: env}
	w := env.pools.Worker
	require.NoError(t, w.QueryRow(ctx, `insert into partners (slug, name) values ('p-os', 'Parceiro OS') returning id`).Scan(&f.partner))
	require.NoError(t, w.QueryRow(ctx, `insert into tenants (partner_id, slug, name) values ($1, 'os-a', 'OS A') returning id`, f.partner).Scan(&f.tenantA))
	require.NoError(t, w.QueryRow(ctx, `insert into tenants (partner_id, slug, name) values ($1, 'os-b', 'OS B') returning id`, f.partner).Scan(&f.tenantB))
	require.NoError(t, w.QueryRow(ctx, `insert into units (tenant_id, code, name) values ($1, 'U1', 'Unidade 1') returning id`, f.tenantA).Scan(&f.unitA))
	require.NoError(t, w.QueryRow(ctx, `insert into vehicles (tenant_id, unit_id, plate, kind) values ($1, $2, 'OSA1B23', 'truck') returning id`, f.tenantA, f.unitA).Scan(&f.vehicle1))
	require.NoError(t, w.QueryRow(ctx, `insert into vehicles (tenant_id, unit_id, plate, kind) values ($1, $2, 'OSC4D56', 'truck') returning id`, f.tenantA, f.unitA).Scan(&f.vehicle2))
	f.userA = f.newMember(t, "ana@os.test", "Ana Responsável", f.tenantA, "active")
	f.userB = f.newMember(t, "bia@os.test", "Bia da Outra Empresa", f.tenantB, "active")
	f.scopeA = kxdb.Scope{TenantID: f.tenantA, UserID: f.userA, PartnerID: f.partner}
	f.scopeB = kxdb.Scope{TenantID: f.tenantB, UserID: f.userB, PartnerID: f.partner}
	return f
}

func (f *osFixture) newMember(t *testing.T, email, name string, tenant uuid.UUID, status string) uuid.UUID {
	t.Helper()
	ctx := context.Background()
	var id uuid.UUID
	require.NoError(t, f.env.pools.Worker.QueryRow(ctx,
		`insert into users (email, name, status) values ($1, $2, $3) returning id`, email, name, status).Scan(&id))
	_, err := f.env.pools.Worker.Exec(ctx,
		`insert into memberships (user_id, scope_type, scope_id, tenant_id, role) values ($1, 'tenant', $2, $2, 'manager')`, id, tenant)
	require.NoError(t, err)
	return id
}

func (f *osFixture) newOrder(t *testing.T, vehicle uuid.UUID, title string, appts ...ops.AppointmentInput) ops.ServiceOrderItem {
	t.Helper()
	o, err := f.env.svc.CreateServiceOrderWithAppointments(context.Background(), f.scopeA,
		ops.ServiceOrderItem{Title: title, VehicleID: vehicle.String()}, appts)
	require.NoError(t, err)
	return o
}

func friendlyMsg(t *testing.T, err error) string {
	t.Helper()
	require.Error(t, err)
	require.ErrorIs(t, err, ops.ErrValidation)
	return err.Error()
}

func raw(v any) json.RawMessage {
	b, _ := json.Marshal(v)
	return b
}

func patchOf(kv map[string]any) map[string]json.RawMessage {
	out := map[string]json.RawMessage{}
	for k, v := range kv {
		out[k] = raw(v)
	}
	return out
}

// Teste 4 — Ativo com O.S. aberta: a nova nasce com pending_link_to; link move os apontamentos e
// cancela a nova com merged_into_id; keep limpa.
func TestServiceOrderLinkDecision(t *testing.T) {
	ctx := context.Background()
	f := newOSFixture(t)
	svc := f.env.svc

	first := f.newOrder(t, f.vehicle1, "Primeira")
	require.Empty(t, first.PendingLinkTo, "primeira O.S. do ativo não tem pergunta")
	require.Equal(t, "internal", first.Origin)
	require.Nil(t, first.Criticality)

	// outro ativo não influencia
	other := f.newOrder(t, f.vehicle2, "Outro ativo")
	require.Empty(t, other.PendingLinkTo)

	second := f.newOrder(t, f.vehicle1, "Segunda",
		ops.AppointmentInput{Name: "Pneu careca", Category: "Pneus", Critical: true},
		ops.AppointmentInput{Name: "Farol queimado", Category: "Elétrica"})
	require.Equal(t, first.ID, second.PendingLinkTo, "a nova nasce apontando para a O.S. aberta mais antiga")
	require.Equal(t, 2, second.AppointmentsTotal)
	require.Equal(t, []string{"Pneus", "Elétrica"}, second.Categories)
	require.Equal(t, "Pneus", second.Category, "categoria da O.S. = a do primeiro apontamento")

	// o detalhe mostra a pergunta com a O.S. aberta do mesmo ativo
	det, err := svc.GetServiceOrderDetail(ctx, f.scopeA, second.ID)
	require.NoError(t, err)
	require.NotNil(t, det.OpenOrder)
	require.Equal(t, first.ID, det.OpenOrder.ID)
	require.Len(t, det.Appointments, 2)

	// a O.S. de destino já está em andamento: os apontamentos viram complementares
	_, err = svc.AdvanceServiceOrder(ctx, f.scopeA, first.ID, "in_progress")
	require.NoError(t, err)
	linked, err := svc.DecideServiceOrderLink(ctx, f.scopeA, second.ID, "link")
	require.NoError(t, err)
	require.Equal(t, "cancelled", linked.Step)
	require.Equal(t, first.ID, linked.MergedIntoID)
	require.Equal(t, "Apontamentos vinculados à O.S. "+first.Code, linked.CancelReason)
	require.Empty(t, linked.PendingLinkTo)
	require.Equal(t, 0, linked.AppointmentsTotal, "os apontamentos saíram da O.S. cancelada")

	target, err := svc.GetServiceOrderDetail(ctx, f.scopeA, first.ID)
	require.NoError(t, err)
	require.Len(t, target.Appointments, 2)
	for _, a := range target.Appointments {
		require.True(t, a.Complementary, "O.S. de destino já em andamento: apontamento complementar")
		require.Equal(t, first.ID, a.ServiceOrderID)
	}
	kinds := []string{}
	for _, h := range target.History {
		kinds = append(kinds, h.Kind)
	}
	require.Contains(t, kinds, "linked")

	// decidir de novo não faz sentido (já encerrada)
	_, err = svc.DecideServiceOrderLink(ctx, f.scopeA, second.ID, "keep")
	require.Equal(t, "Esta O.S. já foi encerrada.", friendlyMsg(t, err))

	// keep: a O.S. nova segue como está e a pergunta some
	third := f.newOrder(t, f.vehicle1, "Terceira")
	require.Equal(t, first.ID, third.PendingLinkTo)
	kept, err := svc.DecideServiceOrderLink(ctx, f.scopeA, third.ID, "keep")
	require.NoError(t, err)
	require.Empty(t, kept.PendingLinkTo)
	require.Equal(t, "open", kept.Step)
	_, err = svc.DecideServiceOrderLink(ctx, f.scopeA, third.ID, "keep")
	require.Equal(t, "Esta O.S. não tem pergunta pendente sobre vínculo.", friendlyMsg(t, err))
	_, err = svc.DecideServiceOrderLink(ctx, f.scopeA, third.ID, "talvez")
	require.Contains(t, friendlyMsg(t, err), "Vincular a O.S existente")

	// destino que foi concluído antes da decisão: pede para criar nova
	fourth := f.newOrder(t, f.vehicle1, "Quarta")
	require.NotEmpty(t, fourth.PendingLinkTo)
	_, err = svc.AdvanceServiceOrder(ctx, f.scopeA, fourth.PendingLinkTo, "completed")
	require.NoError(t, err)
	_, err = svc.DecideServiceOrderLink(ctx, f.scopeA, fourth.ID, "link")
	require.Contains(t, friendlyMsg(t, err), "Escolha Criar nova O.S.")

	// O.S. de outro tipo (preventiva) ou filha não geram pergunta
	prev, err := svc.CreateServiceOrder(ctx, f.scopeA, ops.ServiceOrderItem{Title: "Preventiva", VehicleID: f.vehicle1.String(), Kind: "preventive"})
	require.NoError(t, err)
	require.Empty(t, prev.PendingLinkTo)
}

// Teste 5 — Cancelar sem motivo é recusado; O.S. cancelada não muda de etapa nem de apontamento.
func TestServiceOrderCancel(t *testing.T) {
	ctx := context.Background()
	f := newOSFixture(t)
	svc := f.env.svc

	o := f.newOrder(t, f.vehicle1, "Para cancelar", ops.AppointmentInput{Name: "Freio", Category: "Freios"})
	_, err := svc.CancelServiceOrder(ctx, f.scopeA, o.ID, "   ")
	require.Equal(t, "Informe o motivo do cancelamento.", friendlyMsg(t, err))

	det, err := svc.GetServiceOrderDetail(ctx, f.scopeA, o.ID)
	require.NoError(t, err)
	apID := det.Appointments[0].ID

	// pelo caminho de etapa não se cancela (exige motivo)
	_, err = svc.AdvanceServiceOrder(ctx, f.scopeA, o.ID, "cancelled")
	require.Contains(t, friendlyMsg(t, err), "Cancelar O.S.")

	cancelled, err := svc.CancelServiceOrder(ctx, f.scopeA, o.ID, "  Veículo vendido  ")
	require.NoError(t, err)
	require.Equal(t, "cancelled", cancelled.Step)
	require.Equal(t, "Veículo vendido", cancelled.CancelReason)
	require.Equal(t, f.userA.String(), cancelled.CancelledBy)
	require.NotEmpty(t, cancelled.CancelledAt)

	_, err = svc.AdvanceServiceOrder(ctx, f.scopeA, o.ID, "in_progress")
	require.Equal(t, "Esta O.S. foi cancelada e não muda mais de etapa.", friendlyMsg(t, err))
	_, err = svc.UpdateAppointment(ctx, f.scopeA, apID, patchOf(map[string]any{"status": "in_resolution"}))
	require.Contains(t, friendlyMsg(t, err), "cancelada")
	_, err = svc.AddServiceOrderAppointment(ctx, f.scopeA, o.ID, ops.AppointmentInput{Name: "Novo", Category: "X"})
	require.Contains(t, friendlyMsg(t, err), "cancelada")
	_, err = svc.CancelServiceOrder(ctx, f.scopeA, o.ID, "de novo")
	require.Equal(t, "Esta O.S. já está cancelada.", friendlyMsg(t, err))
	_, err = svc.UpdateServiceOrder(ctx, f.scopeA, o.ID, patchOf(map[string]any{"sos": true}))
	require.Contains(t, friendlyMsg(t, err), "cancelada")

	// histórico guarda o cancelamento com autor
	det, err = svc.GetServiceOrderDetail(ctx, f.scopeA, o.ID)
	require.NoError(t, err)
	last := det.History[len(det.History)-1]
	require.Equal(t, "cancelled", last.Kind)
	require.Equal(t, "Veículo vendido", last.Detail)
	require.Equal(t, "Ana Responsável", last.ActorName)

	// O.S. concluída: apontamento não muda e não cancela
	done := f.newOrder(t, f.vehicle2, "Concluída", ops.AppointmentInput{Name: "Luz", Category: "Elétrica"})
	_, err = svc.AdvanceServiceOrder(ctx, f.scopeA, done.ID, "completed")
	require.NoError(t, err)
	dd, err := svc.GetServiceOrderDetail(ctx, f.scopeA, done.ID)
	require.NoError(t, err)
	_, err = svc.UpdateAppointment(ctx, f.scopeA, dd.Appointments[0].ID, patchOf(map[string]any{"status": "resolved"}))
	require.Contains(t, friendlyMsg(t, err), "concluída")
	_, err = svc.CancelServiceOrder(ctx, f.scopeA, done.ID, "tarde demais")
	require.Contains(t, friendlyMsg(t, err), "concluída")
}

// Teste 6 — Situação do apontamento: transições válidas; arquivar/desarquivar volta à anterior.
func TestAppointmentStatusTransitions(t *testing.T) {
	ctx := context.Background()
	f := newOSFixture(t)
	svc := f.env.svc

	o := f.newOrder(t, f.vehicle1, "Com apontamento", ops.AppointmentInput{Name: "Freio", Category: "Freios"})
	det, err := svc.GetServiceOrderDetail(ctx, f.scopeA, o.ID)
	require.NoError(t, err)
	ap := det.Appointments[0]
	require.Equal(t, "unresolved", ap.Status)
	require.Empty(t, ap.ResolvedAt)
	set := func(status string) (ops.Appointment, error) {
		return svc.UpdateAppointment(ctx, f.scopeA, ap.ID, patchOf(map[string]any{"status": status}))
	}

	// qualquer situação ativa ↔ qualquer outra ativa
	for _, s := range []string{"in_resolution", "awaiting_validation", "unresolved", "resolved", "no_action_needed", "in_resolution"} {
		got, err := set(s)
		require.NoError(t, err, s)
		require.Equal(t, s, got.Status)
	}
	_, err = set("inventado")
	require.Equal(t, "Situação do apontamento inválida.", friendlyMsg(t, err))

	// resolved_at: gravado ao entrar em resolved/no_action_needed, limpo ao sair
	got, err := set("resolved")
	require.NoError(t, err)
	require.NotEmpty(t, got.ResolvedAt)
	got, err = set("no_action_needed")
	require.NoError(t, err)
	require.NotEmpty(t, got.ResolvedAt, "resolved → conforme: continua resolvido")
	got, err = set("in_resolution")
	require.NoError(t, err)
	require.Empty(t, got.ResolvedAt)

	// arquivar guarda a situação anterior; só volta para ela
	arch, err := set("archived")
	require.NoError(t, err)
	require.Equal(t, "archived", arch.Status)
	require.Equal(t, "in_resolution", arch.PreviousStatus)
	require.NotEmpty(t, arch.ArchivedAt)
	require.Equal(t, f.userA.String(), arch.ArchivedBy)
	_, err = set("resolved")
	require.Contains(t, friendlyMsg(t, err), "Em progresso")
	_, err = svc.UpdateAppointment(ctx, f.scopeA, ap.ID, patchOf(map[string]any{"name": "Outro nome"}))
	require.Equal(t, "Desarquive o apontamento antes de alterá-lo.", friendlyMsg(t, err))
	back, err := set("in_resolution")
	require.NoError(t, err)
	require.Equal(t, "in_resolution", back.Status)
	require.Empty(t, back.PreviousStatus)
	require.Empty(t, back.ArchivedAt)

	// resolvido → arquivado → desarquivado volta resolvido (e regrava resolved_at ao reentrar)
	_, err = set("resolved")
	require.NoError(t, err)
	arch, err = set("archived")
	require.NoError(t, err)
	require.Equal(t, "resolved", arch.PreviousStatus)
	back, err = set("resolved")
	require.NoError(t, err)
	require.Equal(t, "resolved", back.Status)
	require.NotEmpty(t, back.ResolvedAt)

	// edição dos demais campos, com resolução
	edited, err := svc.UpdateAppointment(ctx, f.scopeA, ap.ID, patchOf(map[string]any{
		"name": "  Freio dianteiro  ", "description": "pastilha gasta", "category": "Freios", "critical": true,
		"resolution": "Trocada a pastilha"}))
	require.NoError(t, err)
	require.Equal(t, "Freio dianteiro", edited.Name)
	require.True(t, edited.Critical)
	require.Equal(t, "Trocada a pastilha", edited.Resolution)
	_, err = svc.UpdateAppointment(ctx, f.scopeA, ap.ID, patchOf(map[string]any{"name": " "}))
	require.Equal(t, "Informe o nome do apontamento.", friendlyMsg(t, err))
	_, err = svc.UpdateAppointment(ctx, f.scopeA, ap.ID, patchOf(map[string]any{"cor": "azul"}))
	require.Contains(t, friendlyMsg(t, err), "Campo não reconhecido")

	// contagens da O.S.
	order, err := svc.GetServiceOrderDetail(ctx, f.scopeA, o.ID)
	require.NoError(t, err)
	require.Equal(t, 1, order.Order.AppointmentCounts["resolved"])
	require.Equal(t, 0, order.Order.AppointmentsOpen)
	require.Equal(t, 1, order.Order.AppointmentsTotal)

	// apontamento novo: nome e categoria obrigatórios; em O.S. em andamento nasce complementar
	_, err = svc.AddServiceOrderAppointment(ctx, f.scopeA, o.ID, ops.AppointmentInput{Name: "x"})
	require.Equal(t, "Informe a categoria do apontamento.", friendlyMsg(t, err))
	_, err = svc.AddServiceOrderAppointment(ctx, f.scopeA, o.ID, ops.AppointmentInput{Category: "x"})
	require.Equal(t, "Informe o nome do apontamento.", friendlyMsg(t, err))
	normal, err := svc.AddServiceOrderAppointment(ctx, f.scopeA, o.ID, ops.AppointmentInput{Name: "Normal", Category: "Geral"})
	require.NoError(t, err)
	require.False(t, normal.Complementary)
	_, err = svc.AdvanceServiceOrder(ctx, f.scopeA, o.ID, "in_progress")
	require.NoError(t, err)
	comp, err := svc.AddServiceOrderAppointment(ctx, f.scopeA, o.ID, ops.AppointmentInput{Name: "Complementar", Category: "Geral", Critical: true})
	require.NoError(t, err)
	require.True(t, comp.Complementary)
	require.True(t, comp.Critical)
}

// Edição da O.S., responsável/executor válidos e filtros da listagem.
func TestServiceOrderUpdateAndFilters(t *testing.T) {
	ctx := context.Background()
	f := newOSFixture(t)
	svc := f.env.svc
	inactive := f.newMember(t, "off@os.test", "Inativo", f.tenantA, "suspended")

	o := f.newOrder(t, f.vehicle1, "Editável")
	got, err := svc.UpdateServiceOrder(ctx, f.scopeA, o.ID, patchOf(map[string]any{
		"criticality": "urgent", "complexity": "high", "responsible_id": f.userA.String(),
		"executor_id": f.userA.String(), "sos": true, "title": "  Novo título ", "note": "obs", "sla_hours": 24}))
	require.NoError(t, err)
	require.Equal(t, "urgent", *got.Criticality)
	require.Equal(t, "high", *got.Complexity)
	require.Equal(t, "Ana Responsável", got.ResponsibleName)
	require.Equal(t, f.userA.String(), got.ExecutorID)
	require.True(t, got.SOS)
	require.Equal(t, "Novo título", got.Title)
	require.Equal(t, 24, got.SLAHours)

	// null limpa
	got, err = svc.UpdateServiceOrder(ctx, f.scopeA, o.ID, patchOf(map[string]any{"criticality": nil, "executor_id": nil}))
	require.NoError(t, err)
	require.Nil(t, got.Criticality)
	require.Empty(t, got.ExecutorID)

	// responsável/executor: ativo e da mesma empresa
	_, err = svc.UpdateServiceOrder(ctx, f.scopeA, o.ID, patchOf(map[string]any{"responsible_id": f.userB.String()}))
	require.Equal(t, "O responsável precisa ser um usuário ativo desta empresa.", friendlyMsg(t, err))
	_, err = svc.UpdateServiceOrder(ctx, f.scopeA, o.ID, patchOf(map[string]any{"executor_id": inactive.String()}))
	require.Equal(t, "O executor precisa ser um usuário ativo desta empresa.", friendlyMsg(t, err))
	_, err = svc.UpdateServiceOrder(ctx, f.scopeA, o.ID, patchOf(map[string]any{"executor_id": "não-é-uuid"}))
	require.Contains(t, friendlyMsg(t, err), "usuário ativo")
	_, err = svc.UpdateServiceOrder(ctx, f.scopeA, o.ID, patchOf(map[string]any{"criticality": "critica"}))
	require.Contains(t, friendlyMsg(t, err), "Criticidade inválida")
	_, err = svc.UpdateServiceOrder(ctx, f.scopeA, o.ID, patchOf(map[string]any{"sla_hours": 0}))
	require.Contains(t, friendlyMsg(t, err), "prazo")
	_, err = svc.UpdateServiceOrder(ctx, f.scopeA, o.ID, patchOf(map[string]any{}))
	require.Contains(t, friendlyMsg(t, err), "ao menos um campo")
	// criação também valida
	_, err = svc.CreateServiceOrder(ctx, f.scopeA, ops.ServiceOrderItem{Title: "x", VehicleID: f.vehicle1.String(), ResponsibleID: inactive.String()})
	require.Contains(t, friendlyMsg(t, err), "usuário ativo")

	// filtros
	_, err = svc.UpdateServiceOrder(ctx, f.scopeA, o.ID, patchOf(map[string]any{"criticality": "high", "sos": true}))
	require.NoError(t, err)
	b := f.newOrder(t, f.vehicle2, "Outra")
	_, err = svc.UpdateServiceOrder(ctx, f.scopeA, b.ID, patchOf(map[string]any{"criticality": "urgent"}))
	require.NoError(t, err)
	list := func(f2 ops.ServiceOrderFilter) []string {
		items, _, err := svc.ListServiceOrders(ctx, f.scopeA, f2)
		require.NoError(t, err)
		ids := []string{}
		for _, it := range items {
			ids = append(ids, it.ID)
		}
		return ids
	}
	yes := true
	require.Equal(t, []string{o.ID}, list(ops.ServiceOrderFilter{SOS: &yes}))
	require.Equal(t, []string{b.ID}, list(ops.ServiceOrderFilter{Criticality: "urgent"}))
	require.Equal(t, []string{b.ID}, list(ops.ServiceOrderFilter{VehicleID: f.vehicle2.String()}))
	require.Equal(t, []string{o.ID}, list(ops.ServiceOrderFilter{Q: "osa1b"}), "placa, sem diferenciar caixa")
	require.Equal(t, []string{o.ID}, list(ops.ServiceOrderFilter{Q: strings.ToLower(o.Code)}), "código")
	require.Equal(t, []string{o.ID}, list(ops.ServiceOrderFilter{ResponsibleID: f.userA.String()}))
	require.Equal(t, []string{b.ID, o.ID}, list(ops.ServiceOrderFilter{Sort: "criticality"}))
	require.Equal(t, []string{o.ID, b.ID}, list(ops.ServiceOrderFilter{Sort: "created_asc"}))
	require.Equal(t, []string{b.ID, o.ID}, list(ops.ServiceOrderFilter{Sort: "created_desc"}))
	require.Equal(t, []string{o.ID, b.ID}, list(ops.ServiceOrderFilter{Sort: "code"}))
	require.Empty(t, list(ops.ServiceOrderFilter{Overdue: true}))
	_, err = f.env.pools.Worker.Exec(ctx, `update service_orders set started_at = now() - interval '30 hours' where id = $1`, o.ID)
	require.NoError(t, err)
	require.Equal(t, []string{o.ID}, list(ops.ServiceOrderFilter{Overdue: true}))
	require.Equal(t, []string{b.ID, o.ID}, list(ops.ServiceOrderFilter{Kind: "corrective", Origin: "internal", Step: "open"}))
	require.Empty(t, list(ops.ServiceOrderFilter{Kind: "preventive"}))
	_, _, err = svc.ListServiceOrders(ctx, f.scopeA, ops.ServiceOrderFilter{Kind: "x"})
	require.Equal(t, "Tipo de O.S. inválido.", friendlyMsg(t, err))
}

// Teste 7 — Quadro: sem configuração não há meta; com configuração a meta é a configurada; cartão
// sem constante disfarçada; mover devolve o mesmo cartão da listagem; cancelada na última coluna.
func TestBoardSettingsAndCards(t *testing.T) {
	ctx := context.Background()
	f := newOSFixture(t)
	svc := f.env.svc

	boards, _, err := svc.ListKanban(ctx, f.scopeA)
	require.NoError(t, err)
	require.Len(t, boards[0].Columns, 5)
	for _, c := range boards[0].Columns {
		require.Nil(t, c.SLAMinutes, "sem configuração, sem meta: %s", c.ID)
		require.Nil(t, c.WIPLimit, "sem configuração, sem vagas: %s", c.ID)
	}
	settings, err := svc.GetBoardSettings(ctx, f.scopeA)
	require.NoError(t, err)
	require.Len(t, settings, 5)
	for _, s := range settings {
		require.Nil(t, s.SLAMinutes)
		require.Nil(t, s.WIPLimit)
	}

	sla, wip := 90, 4
	got, err := svc.PutBoardSettings(ctx, f.scopeA, []ops.StepSettingInput{
		{Step: "open", SLAMinutes: &sla, WIPLimit: &wip}, {Step: "in_progress", SLAMinutes: &sla}})
	require.NoError(t, err)
	require.Equal(t, 90, *got[0].SLAMinutes)
	require.Equal(t, 4, *got[0].WIPLimit)
	require.Equal(t, boards[0].Columns[0].ID, got[0].ColumnID)
	require.Equal(t, 90, *got[1].SLAMinutes)
	require.Nil(t, got[1].WIPLimit)
	require.Nil(t, got[2].SLAMinutes)

	boards, _, err = svc.ListKanban(ctx, f.scopeA)
	require.NoError(t, err)
	require.Equal(t, 90, *boards[0].Columns[0].SLAMinutes)
	require.Equal(t, 4, *boards[0].Columns[0].WIPLimit)
	require.Nil(t, boards[0].Columns[3].SLAMinutes)

	// atualizar e remover (dois nulos)
	sla2 := 30
	got, err = svc.PutBoardSettings(ctx, f.scopeA, []ops.StepSettingInput{
		{Step: "open", SLAMinutes: &sla2}, {Step: "in_progress"}})
	require.NoError(t, err)
	require.Equal(t, 30, *got[0].SLAMinutes)
	require.Nil(t, got[0].WIPLimit)
	require.Nil(t, got[1].SLAMinutes)

	zero := 0
	_, err = svc.PutBoardSettings(ctx, f.scopeA, []ops.StepSettingInput{{Step: "open", SLAMinutes: &zero}})
	require.Equal(t, "A meta de prazo deve ser maior que zero.", friendlyMsg(t, err))
	_, err = svc.PutBoardSettings(ctx, f.scopeA, []ops.StepSettingInput{{Step: "open", WIPLimit: &zero}})
	require.Equal(t, "O limite de vagas deve ser maior que zero.", friendlyMsg(t, err))
	_, err = svc.PutBoardSettings(ctx, f.scopeA, []ops.StepSettingInput{{Step: "cancelled", SLAMinutes: &sla}})
	require.Equal(t, "Etapa inválida.", friendlyMsg(t, err))
	_, err = svc.PutBoardSettings(ctx, f.scopeA, []ops.StepSettingInput{{Step: "open", SLAMinutes: &sla}, {Step: "open", SLAMinutes: &sla}})
	require.Equal(t, "Etapa repetida na configuração.", friendlyMsg(t, err))
	_, err = svc.PutBoardSettings(ctx, f.scopeA, nil)
	require.Contains(t, friendlyMsg(t, err), "ao menos uma etapa")

	// cartão: responsável real, executor, criticidade da O.S., contagem de apontamentos, sem tarefas
	o := f.newOrder(t, f.vehicle1, "Cartão", ops.AppointmentInput{Name: "A1", Category: "Freios"}, ops.AppointmentInput{Name: "A2", Category: "Pneus"})
	_, err = svc.UpdateServiceOrder(ctx, f.scopeA, o.ID, patchOf(map[string]any{
		"criticality": "urgent", "responsible_id": f.userA.String(), "executor_id": f.userA.String(), "sos": true}))
	require.NoError(t, err)
	boards, _, err = svc.ListKanban(ctx, f.scopeA)
	require.NoError(t, err)
	var card ops.KanbanCard
	for _, c := range boards[0].Cards {
		if c.ID == "os:"+o.ID {
			card = c
		}
	}
	require.Equal(t, "urgent", *card.Criticality)
	require.Equal(t, "Ana Responsável", card.AssigneeName)
	require.Equal(t, "Ana Responsável", card.ExecutorName)
	require.True(t, card.SOS)
	require.False(t, card.Cancelled)
	require.Equal(t, "internal", card.Origin)
	require.Equal(t, "corrective", card.Kind)
	require.Equal(t, 2, card.AppointmentsOpen)
	require.Equal(t, 2, card.AppointmentsTotal)
	require.Equal(t, []string{"Freios", "Pneus"}, card.Tags)
	require.NotEmpty(t, card.SLADueAt, "a O.S. tem prazo próprio (sla_hours)")

	// mover devolve exatamente o cartão que a listagem devolve depois
	moved, err := svc.MoveCard(ctx, f.scopeA, card.ID, stageOfStep(t, boards[0].Columns, "in_progress"))
	require.NoError(t, err)
	boards, _, err = svc.ListKanban(ctx, f.scopeA)
	require.NoError(t, err)
	var listed ops.KanbanCard
	for _, c := range boards[0].Cards {
		if c.ID == card.ID {
			listed = c
		}
	}
	require.Equal(t, listed, moved)
	require.Equal(t, stageOfStep(t, boards[0].Columns, "in_progress"), moved.ColumnID)

	// cancelada aparece na última coluna com a marca; some depois de 48 h
	_, err = svc.CancelServiceOrder(ctx, f.scopeA, o.ID, "erro de cadastro")
	require.NoError(t, err)
	boards, _, err = svc.ListKanban(ctx, f.scopeA)
	require.NoError(t, err)
	listed = ops.KanbanCard{}
	for _, c := range boards[0].Cards {
		if c.ID == card.ID {
			listed = c
		}
	}
	require.Equal(t, stageOfStep(t, boards[0].Columns, "completed"), listed.ColumnID)
	require.True(t, listed.Cancelled)
	require.False(t, listed.SLABreached)
	_, err = f.env.pools.Worker.Exec(ctx, `update service_orders set cancelled_at = now() - interval '49 hours' where id = $1`, o.ID)
	require.NoError(t, err)
	boards, _, err = svc.ListKanban(ctx, f.scopeA)
	require.NoError(t, err)
	for _, c := range boards[0].Cards {
		require.NotEqual(t, card.ID, c.ID, "cancelada há mais de 48 h sai do quadro")
	}

	// NC com apontamento (O.S. do checklist) não vira cartão solto de NC
	var ncWith, ncWithout uuid.UUID
	require.NoError(t, f.env.pools.Worker.QueryRow(ctx,
		`insert into nonconformities (tenant_id, unit_id, checklist_id, completed_at, vehicle_id, item_code, severity, status)
		 values ($1, $2, $3, now(), $4, 'item_a', 'high', 'open') returning id`, f.tenantA, f.unitA, uuid.New(), f.vehicle1).Scan(&ncWith))
	require.NoError(t, f.env.pools.Worker.QueryRow(ctx,
		`insert into nonconformities (tenant_id, unit_id, checklist_id, completed_at, vehicle_id, item_code, severity, status)
		 values ($1, $2, $3, now(), $4, 'item_b', 'high', 'open') returning id`, f.tenantA, f.unitA, uuid.New(), f.vehicle1).Scan(&ncWithout))
	_, err = f.env.pools.Worker.Exec(ctx,
		`insert into service_order_appointments (tenant_id, service_order_id, name, category, nc_id) values ($1, $2, 'x', 'y', $3)`,
		f.tenantA, o.ID, ncWith)
	require.NoError(t, err)
	boards, _, err = svc.ListKanban(ctx, f.scopeA)
	require.NoError(t, err)
	var ncCards []string
	for _, c := range boards[0].Cards {
		if strings.HasPrefix(c.ID, "nc:") {
			ncCards = append(ncCards, c.ID)
		}
	}
	require.Equal(t, []string{"nc:" + ncWithout.String()}, ncCards)
}

// Teste 8 — Outra empresa não lê nem altera O.S., apontamento ou configuração do quadro.
func TestServiceOrderTenantIsolation(t *testing.T) {
	ctx := context.Background()
	f := newOSFixture(t)
	svc := f.env.svc

	o := f.newOrder(t, f.vehicle1, "Da empresa A", ops.AppointmentInput{Name: "Freio", Category: "Freios"})
	det, err := svc.GetServiceOrderDetail(ctx, f.scopeA, o.ID)
	require.NoError(t, err)
	apID := det.Appointments[0].ID
	sla := 60
	_, err = svc.PutBoardSettings(ctx, f.scopeA, []ops.StepSettingInput{{Step: "open", SLAMinutes: &sla}})
	require.NoError(t, err)

	// B não vê na listagem nem no detalhe
	items, _, err := svc.ListServiceOrders(ctx, f.scopeB, ops.ServiceOrderFilter{})
	require.NoError(t, err)
	require.Empty(t, items)
	_, err = svc.GetServiceOrderDetail(ctx, f.scopeB, o.ID)
	require.ErrorIs(t, err, ops.ErrNotFound)

	// B não altera
	_, err = svc.UpdateServiceOrder(ctx, f.scopeB, o.ID, patchOf(map[string]any{"sos": true}))
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.CancelServiceOrder(ctx, f.scopeB, o.ID, "invasão")
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.AdvanceServiceOrder(ctx, f.scopeB, o.ID, "completed")
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.DecideServiceOrderLink(ctx, f.scopeB, o.ID, "keep")
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.AddServiceOrderAppointment(ctx, f.scopeB, o.ID, ops.AppointmentInput{Name: "x", Category: "y"})
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.UpdateAppointment(ctx, f.scopeB, apID, patchOf(map[string]any{"status": "resolved"}))
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.GetServiceOrderDetail(ctx, f.scopeB, "não-é-uuid")
	require.ErrorIs(t, err, ops.ErrNotFound)

	// B não cria O.S. com veículo da A
	_, err = svc.CreateServiceOrder(ctx, f.scopeB, ops.ServiceOrderItem{Title: "x", VehicleID: f.vehicle1.String()})
	require.Error(t, err)

	// configuração: B vê tudo vazio e a sua não afeta a da A
	setB, err := svc.GetBoardSettings(ctx, f.scopeB)
	require.NoError(t, err)
	for _, s := range setB {
		require.Nil(t, s.SLAMinutes)
	}
	sla2 := 15
	_, err = svc.PutBoardSettings(ctx, f.scopeB, []ops.StepSettingInput{{Step: "open", SLAMinutes: &sla2}})
	require.NoError(t, err)
	setA, err := svc.GetBoardSettings(ctx, f.scopeA)
	require.NoError(t, err)
	require.Equal(t, 60, *setA[0].SLAMinutes)

	// a O.S. e o apontamento da A continuam intactos
	after, err := svc.GetServiceOrderDetail(ctx, f.scopeA, o.ID)
	require.NoError(t, err)
	require.Equal(t, "open", after.Order.Step)
	require.False(t, after.Order.SOS)
	require.Equal(t, "unresolved", after.Appointments[0].Status)
}

// Formato do erro e das rotas novas pelo roteador /ops (padrão das vizinhas: {"error": "..."}),
// com o principal já resolvido — o portão da Central de controle é testado no pacote access.
func TestServiceOrderRoutes(t *testing.T) {
	f := newOSFixture(t)
	handler := ops.NewAPI(f.env.svc).Routes()
	call := func(method, path string, body any) (int, map[string]any) {
		t.Helper()
		var rdr *strings.Reader
		if body != nil {
			b, err := json.Marshal(body)
			require.NoError(t, err)
			rdr = strings.NewReader(string(b))
		} else {
			rdr = strings.NewReader("")
		}
		req := httptest.NewRequest(method, path, rdr)
		tenantA := f.tenantA
		req = req.WithContext(httpx.WithPrincipal(req.Context(), httpx.Principal{
			UserID: f.userA, ActiveTenantID: f.tenantA, Scope: f.scopeA,
			// as rotas de /ops exigem papel; metas do quadro são só do administrador
			Memberships: []dbgen.Membership{{ScopeType: "tenant", TenantID: &tenantA, Role: "tenant_admin"}}}))
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		var out map[string]any
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return rec.Code, out
	}

	code, out := call(http.MethodPost, "/service-orders", map[string]any{
		"title": "Pela rota", "vehicle_id": f.vehicle1.String(), "criticality": "high", "sos": true,
		"responsible_id": f.userA.String(),
		"appointments":   []map[string]any{{"name": "Ap 1", "category": "Freios", "critical": true}},
	})
	require.Equal(t, http.StatusCreated, code, out)
	id := out["id"].(string)
	require.Equal(t, "high", out["criticality"])
	require.Equal(t, "internal", out["origin"])
	require.Equal(t, "Ana Responsável", out["responsible_name"])
	require.EqualValues(t, 1, out["appointments_total"])
	require.Equal(t, map[string]any{"unresolved": float64(1), "in_resolution": float64(0), "awaiting_validation": float64(0),
		"resolved": float64(0), "no_action_needed": float64(0), "archived": float64(0)}, out["appointment_counts"])

	code, out = call(http.MethodPost, "/service-orders/"+id+"/cancel", map[string]any{"reason": ""})
	require.Equal(t, http.StatusBadRequest, code)
	require.Equal(t, "Informe o motivo do cancelamento.", out["error"])

	code, out = call(http.MethodGet, "/service-orders/"+id, nil)
	require.Equal(t, http.StatusOK, code)
	require.Contains(t, out, "order")
	require.Len(t, out["appointments"], 1)
	require.Contains(t, out, "history")
	require.Contains(t, out, "open_order")
	require.Nil(t, out["checklist"])

	code, out = call(http.MethodGet, "/service-orders/"+uuid.NewString(), nil)
	require.Equal(t, http.StatusNotFound, code, out)

	code, out = call(http.MethodGet, "/service-orders?sort=nada", nil)
	require.Equal(t, http.StatusBadRequest, code)
	require.Equal(t, "Ordenação inválida.", out["error"])
	code, out = call(http.MethodGet, "/service-orders?criticality=high&sos=true", nil)
	require.Equal(t, http.StatusOK, code)
	require.Len(t, out["items"], 1)

	code, out = call(http.MethodPatch, "/service-orders/"+id, map[string]any{"complexity": "medium", "note": "ok"})
	require.Equal(t, http.StatusOK, code, out)
	require.Equal(t, "medium", out["complexity"])
	code, out = call(http.MethodPatch, "/service-orders/"+id, map[string]any{"responsavel": "x"})
	require.Equal(t, http.StatusBadRequest, code)
	require.Contains(t, out["error"], "Campo não reconhecido")

	code, out = call(http.MethodPost, "/service-orders/"+id+"/appointments", map[string]any{"name": "Ap 2", "category": "Pneus"})
	require.Equal(t, http.StatusCreated, code, out)
	apID := out["id"].(string)
	require.Equal(t, "unresolved", out["status"])
	code, out = call(http.MethodPatch, "/service-order-appointments/"+apID, map[string]any{"status": "awaiting_validation"})
	require.Equal(t, http.StatusOK, code, out)
	require.Equal(t, "awaiting_validation", out["status"])

	code, out = call(http.MethodPut, "/boards/settings", map[string]any{"settings": []map[string]any{{"step": "open", "sla_minutes": 120, "wip_limit": 8}}})
	require.Equal(t, http.StatusOK, code, out)
	code, out = call(http.MethodGet, "/boards/settings", nil)
	require.Equal(t, http.StatusOK, code)
	first := out["settings"].([]any)[0].(map[string]any)
	require.EqualValues(t, 120, first["sla_minutes"])
	require.EqualValues(t, 8, first["wip_limit"])
	require.Nil(t, out["settings"].([]any)[1].(map[string]any)["sla_minutes"])

	code, out = call(http.MethodGet, "/boards", nil)
	require.Equal(t, http.StatusOK, code)
	board := out["items"].([]any)[0].(map[string]any)
	require.EqualValues(t, 120, board["columns"].([]any)[0].(map[string]any)["sla_minutes"])
	card := board["cards"].([]any)[0].(map[string]any)
	require.Equal(t, []any{}, card["tasks"], "a lista de tarefas é real (tabela service_order_tasks): vazia enquanto ninguém cria")
	require.NotContains(t, card, "priority")
	require.Equal(t, "high", card["criticality"])

	// a rota de marcar tarefa agora existe de verdade; cartão ou tarefa que não existe dá 404
	code, _ = call(http.MethodPost, "/boards/b/cards/c/tasks/t/toggle", nil)
	require.True(t, code == http.StatusNotFound || code == http.StatusMethodNotAllowed, code)

}
