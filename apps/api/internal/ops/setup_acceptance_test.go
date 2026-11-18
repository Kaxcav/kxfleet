package ops_test

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/pressly/goose/v3"
	"github.com/stretchr/testify/require"

	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/httpx"
)

// helpers -----------------------------------------------------------------

func (f *osFixture) newForm(t *testing.T, tenant uuid.UUID, name string, version int) uuid.UUID {
	t.Helper()
	var id uuid.UUID
	require.NoError(t, f.env.pools.Worker.QueryRow(context.Background(),
		`insert into checklist_templates (tenant_id, name, kind, status, current_version) values ($1,$2,'custom','active',$3) returning id`,
		tenant, name, version).Scan(&id))
	return id
}

func (f *osFixture) orderIn(t *testing.T, category string) ops.ServiceOrderItem {
	t.Helper()
	o, err := f.env.svc.CreateServiceOrderWithAppointments(context.Background(), f.scopeA,
		ops.ServiceOrderItem{Title: "O.S. " + category, VehicleID: f.vehicle1.String(), Category: category}, nil)
	require.NoError(t, err)
	return o
}

// clearRule desfaz o que a regra da categoria fez na criação da O.S.
func (f *osFixture) clearRule(t *testing.T, id string) {
	t.Helper()
	ctx := context.Background()
	_, err := f.env.pools.Worker.Exec(ctx, `update service_orders set executor_id = null, responsible_id = null where id = $1::uuid`, id)
	require.NoError(t, err)
	_, err = f.env.pools.Worker.Exec(ctx, `delete from os_auction_candidates where service_order_id = $1::uuid`, id)
	require.NoError(t, err)
}

func (f *osFixture) scopeOf(user uuid.UUID) kxdb.Scope {
	return kxdb.Scope{TenantID: f.tenantA, UserID: user, PartnerID: f.partner}
}

func mustCat(t *testing.T, f *osFixture, name, color string) ops.SetupCategory {
	t.Helper()
	c, err := f.env.svc.CreateSetupCategory(context.Background(), f.scopeA, name, color)
	require.NoError(t, err)
	return c
}

func orderRow(t *testing.T, f *osFixture, id string) (executor, responsible string) {
	t.Helper()
	var e, r *string
	require.NoError(t, f.env.pools.Worker.QueryRow(context.Background(),
		`select executor_id::text, responsible_id::text from service_orders where id = $1::uuid`, id).Scan(&e, &r))
	if e != nil {
		executor = *e
	}
	if r != nil {
		responsible = *r
	}
	return
}

// O.S.: categorias, níveis, formulário, regra, leilão ----------------------

func TestSetupOSAcceptance(t *testing.T) {
	ctx := context.Background()
	f := newOSFixture(t)
	svc := f.env.svc

	// vazio: nada nasce preenchido; níveis vêm com os nomes padrão
	setup, err := svc.GetOSSetup(ctx, f.scopeA)
	require.NoError(t, err)
	require.False(t, setup.Configured)
	require.Empty(t, setup.Categories)
	require.Len(t, setup.Criticalities, 4)
	require.Equal(t, "Urgente", setup.Criticalities[3].Name)
	require.Len(t, setup.Complexities, 3)

	// formulário de tratativa: obrigatório, publicado, da empresa
	_, _, err = svc.PutOSSetup(ctx, f.scopeA, ops.OSSetupInput{})
	require.Equal(t, "Selecione um formulário de tratativa para salvar a configuração.", friendlyMsg(t, err))
	draft := f.newForm(t, f.tenantA, "Rascunho", 0)
	_, _, err = svc.PutOSSetup(ctx, f.scopeA, ops.OSSetupInput{TreatmentFormID: draft.String()})
	require.Equal(t, "O formulário escolhido não existe ou não está publicado.", friendlyMsg(t, err))
	formA := f.newForm(t, f.tenantA, "Tratativa A", 1)
	formB := f.newForm(t, f.tenantB, "Tratativa B", 1)
	_, _, err = svc.PutOSSetup(ctx, f.scopeA, ops.OSSetupInput{TreatmentFormID: formB.String()})
	require.Error(t, err, "formulário de outra empresa não vale")
	_, _, err = svc.PutOSSetup(ctx, f.scopeA, ops.OSSetupInput{TreatmentFormID: formA.String(),
		Criticalities: []ops.LevelInput{{Key: "low", Name: "Tranquila", Color: "red"}}})
	require.Contains(t, friendlyMsg(t, err), "Cor inválida")
	_, _, err = svc.PutOSSetup(ctx, f.scopeA, ops.OSSetupInput{TreatmentFormID: formA.String(),
		Criticalities: []ops.LevelInput{{Key: "extreme", Name: "X", Color: "#ffffff"}}})
	require.Error(t, err)

	out, created, err := svc.PutOSSetup(ctx, f.scopeA, ops.OSSetupInput{TreatmentFormID: formA.String(),
		Criticalities: []ops.LevelInput{{Key: "low", Name: "Tranquila", Color: "#AABBCC"}},
		Complexities:  []ops.LevelInput{{Key: "high", Name: "Pesadão", Color: "#112233"}}})
	require.NoError(t, err)
	require.True(t, created)
	require.True(t, out.Configured)
	require.Equal(t, "Tratativa A", out.TreatmentFormName)
	require.Equal(t, "Tranquila", out.Criticalities[0].Name)
	require.Equal(t, "#aabbcc", out.Criticalities[0].Color)
	require.Equal(t, "Média", out.Criticalities[1].Name, "o que não foi alterado segue o padrão")
	require.Equal(t, "Pesadão", out.Complexities[2].Name)
	_, created, err = svc.PutOSSetup(ctx, f.scopeA, ops.OSSetupInput{TreatmentFormID: formA.String()})
	require.NoError(t, err)
	require.False(t, created)
	id, name, err := svc.TreatmentForm(ctx, f.scopeA)
	require.NoError(t, err)
	require.Equal(t, formA.String(), id)
	require.Equal(t, "Tratativa A", name)
	// a outra empresa não vê nada disso
	id, _, err = svc.TreatmentForm(ctx, f.scopeB)
	require.NoError(t, err)
	require.Empty(t, id)
	crit, _, err := svc.ListSetupLevels(ctx, f.scopeB)
	require.NoError(t, err)
	require.Equal(t, "Baixa", crit[0].Name)

	// sem categorias cadastradas: o texto livre segue valendo
	got, err := svc.ValidateCategory(ctx, f.scopeA, "Qualquer coisa")
	require.NoError(t, err)
	require.Equal(t, "Qualquer coisa", got)

	// categorias
	_, err = svc.CreateSetupCategory(ctx, f.scopeA, "Motor", "vermelho")
	require.Contains(t, friendlyMsg(t, err), "Cor inválida")
	_, err = svc.CreateSetupCategory(ctx, f.scopeA, "  ", "#ffffff")
	require.Equal(t, "Preencha todos os campos obrigatórios.", friendlyMsg(t, err))
	motor := mustCat(t, f, "Motor", "#DC3545")
	require.Equal(t, "#dc3545", motor.Color)
	_, err = svc.CreateSetupCategory(ctx, f.scopeA, " motor ", "#ffffff")
	require.Equal(t, "Já existe uma categoria com esse nome.", friendlyMsg(t, err))
	// a empresa B pode ter a mesma
	_, err = svc.CreateSetupCategory(ctx, f.scopeB, "Motor", "#ffffff")
	require.NoError(t, err)

	n, err := svc.SeedCommonCategories(ctx, f.scopeA)
	require.NoError(t, err)
	require.Equal(t, 7, n, "Motor já existia")
	n, err = svc.SeedCommonCategories(ctx, f.scopeA)
	require.NoError(t, err)
	require.Equal(t, 0, n)
	all, err := svc.ListSetupCategories(ctx, f.scopeA, false)
	require.NoError(t, err)
	require.Len(t, all, 8)

	// validação ao criar apontamento quando há categorias
	got, err = svc.ValidateCategory(ctx, f.scopeA, " elétrica ")
	require.NoError(t, err)
	require.Equal(t, "Elétrica", got)
	_, err = svc.ValidateCategory(ctx, f.scopeA, "Freios")
	require.Contains(t, friendlyMsg(t, err), "Categoria inválida")
	_, err = svc.ValidateCategory(ctx, f.scopeB, "Freios")
	require.Error(t, err, "B tem categoria (Motor); Freios não vale")
	_, err = svc.ValidateCategory(ctx, kxdb.Scope{TenantID: f.tenantA, UserID: f.userA, PartnerID: f.partner}, "Baú")
	require.NoError(t, err)

	// em uso: não renomeia nem apaga; desativa
	f.orderIn(t, "Motor")
	_, err = svc.UpdateSetupCategory(ctx, f.scopeA, motor.ID, ops.CategoryPatch{Name: ptr("Motorização")})
	require.Contains(t, friendlyMsg(t, err), "já está em uso")
	err = svc.DeleteSetupCategory(ctx, f.scopeA, motor.ID)
	require.Contains(t, friendlyMsg(t, err), "está em uso")
	c, err := svc.UpdateSetupCategory(ctx, f.scopeA, motor.ID, ops.CategoryPatch{Color: ptr("#000000"), Active: ptrBool(false)})
	require.NoError(t, err)
	require.False(t, c.Active)
	require.Equal(t, 1, c.InUse)
	_, err = svc.ValidateCategory(ctx, f.scopeA, "Motor")
	require.Error(t, err, "categoria desativada deixa de ser aceita em apontamento novo")
	active, err := svc.ListSetupCategories(ctx, f.scopeA, true)
	require.NoError(t, err)
	require.Len(t, active, 7)
	// sem uso: apaga
	var cabine ops.SetupCategory
	for _, x := range all {
		if x.Name == "Cabine" {
			cabine = x
		}
	}
	require.NoError(t, svc.DeleteSetupCategory(ctx, f.scopeA, cabine.ID))
	// outra empresa não enxerga nem altera
	_, err = svc.UpdateSetupCategory(ctx, f.scopeB, cabine.ID, ops.CategoryPatch{Active: ptrBool(false)})
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.UpdateSetupCategory(ctx, f.scopeB, motor.ID, ops.CategoryPatch{Active: ptrBool(true)})
	require.ErrorIs(t, err, ops.ErrNotFound)
	require.ErrorIs(t, svc.DeleteSetupCategory(ctx, f.scopeB, motor.ID), ops.ErrNotFound)
	_, err = svc.PutCategoryRule(ctx, f.scopeB, motor.ID, ops.CategoryRuleInput{Enabled: true, ExecutorMode: "trigger"})
	require.ErrorIs(t, err, ops.ErrNotFound)
	catsB, err := svc.ListSetupCategories(ctx, f.scopeB, false)
	require.NoError(t, err)
	require.Len(t, catsB, 1)
}

func ptr(s string) *string  { return &s }
func ptrBool(b bool) *bool  { return &b }

func TestSetupCategoryRulesAndAuction(t *testing.T) {
	ctx := context.Background()
	f := newOSFixture(t)
	svc := f.env.svc
	bruno := f.newMember(t, "bruno@os.test", "Bruno", f.tenantA, "active")
	carla := f.newMember(t, "carla@os.test", "Carla", f.tenantA, "active")
	inactive := f.newMember(t, "inativo@os.test", "Inativo", f.tenantA, "inactive")

	motor := mustCat(t, f, "Motor", "#dc3545")
	eletrica := mustCat(t, f, "Elétrica", "#007bff")
	freio := mustCat(t, f, "Freio", "#007bff")
	susp := mustCat(t, f, "Suspensão", "#fd7e14")
	sem := mustCat(t, f, "Baú", "#6c757d")
	_ = sem

	// validações da regra
	bad := []ops.CategoryRuleInput{
		{Enabled: true, ExecutorMode: "specific"},                                               // sem executor
		{Enabled: true, ExecutorMode: "specific", ExecutorUserIDs: []string{f.userA.String(), bruno.String()}},
		{Enabled: true, ExecutorMode: "group"},                                                  // sem executores
		{Enabled: true, ExecutorMode: "group", ExecutorUserIDs: []string{inactive.String()}},    // inativo
		{Enabled: true, ExecutorMode: "group", ExecutorUserIDs: []string{f.userB.String()}},     // de outra empresa
		{Enabled: true, ExecutorMode: "nada"},
		{Enabled: true, ExecutorMode: "trigger", PartListType: "van"},
		{Enabled: true, ExecutorMode: "trigger", DetailOwnerType: "ninguem"},
	}
	for i, in := range bad {
		_, err := svc.PutCategoryRule(ctx, f.scopeA, motor.ID, in)
		require.ErrorIs(t, err, ops.ErrValidation, "caso %d", i)
	}

	// Motor: usuário específico + responsável fixo, lista Cavalo
	c, err := svc.PutCategoryRule(ctx, f.scopeA, motor.ID, ops.CategoryRuleInput{Enabled: true, ExecutorMode: "specific",
		ExecutorUserIDs: []string{bruno.String()}, PartListType: "cavalo", DetailOwnerType: "responsible", ResponsibleID: carla.String()})
	require.NoError(t, err)
	require.NotNil(t, c.Rule)
	require.Equal(t, "Bruno", c.Rule.Executors[0].Name)
	require.Equal(t, "Carla", c.Rule.Responsible.Name)
	// Elétrica: grupo com leilão, Carreta
	_, err = svc.PutCategoryRule(ctx, f.scopeA, eletrica.ID, ops.CategoryRuleInput{Enabled: true, ExecutorMode: "group", FirstAccept: true,
		ExecutorUserIDs: []string{bruno.String(), carla.String(), bruno.String()}, PartListType: "carreta", DetailOwnerType: "executor"})
	require.NoError(t, err)
	// Freio: grupo sem leilão
	_, err = svc.PutCategoryRule(ctx, f.scopeA, freio.ID, ops.CategoryRuleInput{Enabled: true, ExecutorMode: "group", ExecutorUserIDs: []string{bruno.String()}})
	require.NoError(t, err)
	// Suspensão: gatilho
	_, err = svc.PutCategoryRule(ctx, f.scopeA, susp.ID, ops.CategoryRuleInput{Enabled: true, ExecutorMode: "trigger", FirstAccept: true, ExecutorUserIDs: []string{bruno.String()}})
	require.NoError(t, err)

	pl, err := svc.CategoryPartListType(ctx, f.scopeA, "motor")
	require.NoError(t, err)
	require.Equal(t, "cavalo", pl)
	pl, _ = svc.CategoryPartListType(ctx, f.scopeA, "Elétrica")
	require.Equal(t, "carreta", pl)
	pl, _ = svc.CategoryPartListType(ctx, f.scopeA, "Baú")
	require.Equal(t, "", pl)
	pl, _ = svc.CategoryPartListType(ctx, f.scopeB, "Motor")
	require.Equal(t, "", pl, "outra empresa não herda")

	// específico → executor e responsável definidos; segunda chamada não muda nada nem duplica
	o := f.orderIn(t, "Motor")
	f.clearRule(t, o.ID) // a criação já aplicou a regra; aqui se testa a chamada explícita
	res, err := svc.ApplyCategoryRule(ctx, f.scopeA, o.ID)
	require.NoError(t, err)
	require.True(t, res.Applied)
	require.Equal(t, bruno.String(), res.ExecutorID)
	require.Equal(t, carla.String(), res.ResponsibleID)
	require.Equal(t, "cavalo", res.PartListType)
	ex, rs := orderRow(t, f, o.ID)
	require.Equal(t, bruno.String(), ex)
	require.Equal(t, carla.String(), rs)
	res, err = svc.ApplyCategoryRule(ctx, f.scopeA, o.ID)
	require.NoError(t, err)
	require.Empty(t, res.ExecutorID, "já tinha executor: nada a fazer")
	owner, err := svc.DetailOwnerOfOrder(ctx, f.scopeA, o.ID)
	require.NoError(t, err)
	require.Equal(t, carla.String(), owner, "regra: o responsável detalha")

	// não sobrescreve executor escolhido à mão
	o2 := f.orderIn(t, "Motor")
	_, err = svc.UpdateServiceOrder(ctx, f.scopeA, o2.ID, patchOf(map[string]any{"executor_id": f.userA.String()}))
	require.NoError(t, err)
	_, err = svc.ApplyCategoryRule(ctx, f.scopeA, o2.ID)
	require.NoError(t, err)
	ex, _ = orderRow(t, f, o2.ID)
	require.Equal(t, f.userA.String(), ex)

	// grupo com leilão → candidatos; ninguém é executor ainda
	l := f.orderIn(t, "Elétrica")
	f.clearRule(t, l.ID)
	res, err = svc.ApplyCategoryRule(ctx, f.scopeA, l.ID)
	require.NoError(t, err)
	require.True(t, res.AuctionOpen)
	require.ElementsMatch(t, []string{bruno.String(), carla.String()}, res.CandidateIDs)
	ex, _ = orderRow(t, f, l.ID)
	require.Empty(t, ex)
	_, err = svc.ApplyCategoryRule(ctx, f.scopeA, l.ID) // repetir não duplica
	require.NoError(t, err)
	a, err := svc.GetAuction(ctx, f.scopeOf(bruno), l.ID)
	require.NoError(t, err)
	require.True(t, a.Open)
	require.True(t, a.CanAccept)
	require.Len(t, a.Candidates, 2)
	a, err = svc.GetAuction(ctx, f.scopeA, l.ID) // ana não é candidata
	require.NoError(t, err)
	require.False(t, a.CanAccept)
	_, err = svc.AcceptAuction(ctx, f.scopeA, l.ID)
	require.Contains(t, friendlyMsg(t, err), "não está entre as pessoas")

	// duas pessoas aceitando ao mesmo tempo: só uma vira executora
	var wg sync.WaitGroup
	results := make([]error, 2)
	start := make(chan struct{})
	for i, u := range []uuid.UUID{bruno, carla} {
		wg.Add(1)
		go func(i int, u uuid.UUID) {
			defer wg.Done()
			<-start
			_, results[i] = svc.AcceptAuction(ctx, f.scopeOf(u), l.ID)
		}(i, u)
	}
	close(start)
	wg.Wait()
	wins := 0
	for _, e := range results {
		if e == nil {
			wins++
		} else {
			require.Equal(t, "Esta O.S. já foi aceita por outra pessoa.", friendlyMsg(t, e))
		}
	}
	require.Equal(t, 1, wins, "exatamente um aceite vale: %v", results)
	ex, _ = orderRow(t, f, l.ID)
	winner := bruno.String()
	if results[1] == nil {
		winner = carla.String()
	}
	require.Equal(t, winner, ex)
	var accepted int
	require.NoError(t, f.env.pools.Worker.QueryRow(ctx, `select count(*) from os_auction_candidates where service_order_id = $1::uuid and accepted_at is not null`, l.ID).Scan(&accepted))
	require.Equal(t, 1, accepted)
	a, err = svc.GetAuction(ctx, f.scopeOf(bruno), l.ID)
	require.NoError(t, err)
	require.False(t, a.Open)
	require.Equal(t, winner, a.AcceptedBy)
	owner, err = svc.DetailOwnerOfOrder(ctx, f.scopeA, l.ID)
	require.NoError(t, err)
	require.Equal(t, winner, owner, "regra: o executor detalha")

	// grupo sem leilão: nada automático; gatilho: nada aqui; categoria sem regra: nada
	fr := f.orderIn(t, "Freio")
	res, err = svc.ApplyCategoryRule(ctx, f.scopeA, fr.ID)
	require.NoError(t, err)
	require.True(t, res.ExecutorByHand)
	require.False(t, res.AuctionOpen)
	ex, _ = orderRow(t, f, fr.ID)
	require.Empty(t, ex)
	su := f.orderIn(t, "Suspensão")
	res, err = svc.ApplyCategoryRule(ctx, f.scopeA, su.ID)
	require.NoError(t, err)
	require.Equal(t, "trigger", res.Mode)
	require.False(t, res.AuctionOpen)
	bau := f.orderIn(t, "Baú")
	res, err = svc.ApplyCategoryRule(ctx, f.scopeA, bau.ID)
	require.NoError(t, err)
	require.False(t, res.Applied)

	// outra empresa não aplica regra nem aceita leilão da A
	_, err = svc.ApplyCategoryRule(ctx, f.scopeB, l.ID)
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.AcceptAuction(ctx, f.scopeB, l.ID)
	require.ErrorIs(t, err, ops.ErrNotFound)
	_, err = svc.GetAuction(ctx, f.scopeB, l.ID)
	require.ErrorIs(t, err, ops.ErrNotFound)

	// desligar a regra limpa tudo
	c, err = svc.PutCategoryRule(ctx, f.scopeA, motor.ID, ops.CategoryRuleInput{Enabled: false, ExecutorMode: "specific", ExecutorUserIDs: []string{bruno.String()}})
	require.NoError(t, err)
	require.Nil(t, c.Rule)
}

// Rotas: papel e formato -----------------------------------------------------

func TestSetupRoutesRoles(t *testing.T) {
	f := newOSFixture(t)
	handler := ops.NewAPI(f.env.svc).Routes()
	call := func(role, method, path string, body any) (int, map[string]any) {
		t.Helper()
		var buf bytes.Buffer
		if body != nil {
			require.NoError(t, json.NewEncoder(&buf).Encode(body))
		}
		req := httptest.NewRequest(method, path, &buf)
		tenant := f.tenantA
		req = req.WithContext(httpx.WithPrincipal(req.Context(), httpx.Principal{
			UserID: f.userA, ActiveTenantID: f.tenantA, Scope: f.scopeA,
			Memberships: []dbgen.Membership{{ScopeType: "tenant", TenantID: &tenant, Role: role}}}))
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		var out map[string]any
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return rec.Code, out
	}

	// gestor e consulta leem; só o administrador grava
	for _, role := range []string{"manager", "viewer", "tenant_admin"} {
		for _, p := range []string{"/setup/service-orders", "/setup/service-orders/categories", "/setup/service-orders/levels",
			"/setup/services", "/setup/payment-terms", "/setup/approval/acquisition", "/setup/approval/external-maintenance",
			"/setup/acquisition/buyers", "/setup/stock/asset-fields", "/setup/service-orders/forms"} {
			code, out := call(role, http.MethodGet, p, nil)
			require.Equal(t, http.StatusOK, code, "%s %s %v", role, p, out)
		}
	}
	writes := []struct {
		method, path string
		body         any
	}{
		{http.MethodPut, "/setup/service-orders", map[string]any{}},
		{http.MethodPost, "/setup/service-orders/categories", map[string]any{"name": "X", "color": "#ffffff"}},
		{http.MethodPost, "/setup/service-orders/categories/defaults", nil},
		{http.MethodPost, "/setup/services", map[string]any{"name": "Troca"}},
		{http.MethodPost, "/setup/payment-terms", map[string]any{"code": "30", "description": "30 dias"}},
		{http.MethodPut, "/setup/approval/acquisition", map[string]any{"levels": []any{}}},
		{http.MethodPut, "/setup/acquisition/buyers", map[string]any{"items": []any{}}},
		{http.MethodPut, "/setup/stock/asset-fields", map[string]any{"fields": []any{}}},
	}
	for _, w := range writes {
		for _, role := range []string{"manager", "viewer"} {
			code, out := call(role, w.method, w.path, w.body)
			require.Equal(t, http.StatusForbidden, code, "%s %s %s %v", role, w.method, w.path, out)
		}
	}
	// administrador grava; mensagens literais
	code, out := call("tenant_admin", http.MethodPut, "/setup/service-orders", map[string]any{})
	require.Equal(t, http.StatusBadRequest, code)
	require.Equal(t, "Selecione um formulário de tratativa para salvar a configuração.", out["error"])
	form := f.newForm(t, f.tenantA, "Tratativa", 1)
	code, out = call("tenant_admin", http.MethodPut, "/setup/service-orders", map[string]any{"treatment_form_id": form.String()})
	require.Equal(t, http.StatusOK, code, out)
	require.Equal(t, "Configuração criada com sucesso!", out["message"])
	code, out = call("tenant_admin", http.MethodPut, "/setup/service-orders", map[string]any{"treatment_form_id": form.String()})
	require.Equal(t, "Configuração atualizada com sucesso!", out["message"])
	code, out = call("tenant_admin", http.MethodPost, "/setup/service-orders/categories", map[string]any{"name": "Motor", "color": "azul"})
	require.Equal(t, http.StatusBadRequest, code)
	code, out = call("tenant_admin", http.MethodPost, "/setup/service-orders/categories/defaults", nil)
	require.Equal(t, http.StatusOK, code)
	require.EqualValues(t, 8, out["created"])
	code, out = call("tenant_admin", http.MethodPost, "/setup/services", map[string]any{"name": "Troca de óleo"})
	require.Equal(t, http.StatusCreated, code, out)

	// aceitar o leilão: o gestor consegue (fora de /setup)
	cat := mustCat(t, f, "Direção X", "#123456")
	_, err := f.env.svc.PutCategoryRule(context.Background(), f.scopeA, cat.ID, ops.CategoryRuleInput{Enabled: true, ExecutorMode: "group", FirstAccept: true, ExecutorUserIDs: []string{f.userA.String()}})
	require.NoError(t, err)
	o := f.orderIn(t, "Direção X")
	_, err = f.env.svc.ApplyCategoryRule(context.Background(), f.scopeA, o.ID)
	require.NoError(t, err)
	code, out = call("viewer", http.MethodPost, "/service-orders/"+o.ID+"/auction/accept", nil)
	require.Equal(t, http.StatusForbidden, code, "quem só consulta não aceita")
	code, out = call("manager", http.MethodPost, "/service-orders/"+o.ID+"/auction/accept", nil)
	require.Equal(t, http.StatusOK, code, out)
	require.Equal(t, f.userA.String(), out["executor_id"])
	code, _ = call("manager", http.MethodPost, "/service-orders/"+o.ID+"/auction/accept", nil)
	require.Equal(t, http.StatusBadRequest, code)
}

// Lista de Serviços e Condições de Pagamento ------------------------------

func TestSetupCatalogsAcceptance(t *testing.T) {
	ctx := context.Background()
	f := newOSFixture(t)
	svc := f.env.svc
	cat := mustCat(t, f, "Motor", "#dc3545")

	_, err := svc.CreateService(ctx, f.scopeA, ops.CatalogServiceInput{Name: "  "})
	require.Equal(t, "Informe o nome do serviço.", friendlyMsg(t, err))
	long := string(bytes.Repeat([]byte("a"), 121))
	_, err = svc.CreateService(ctx, f.scopeA, ops.CatalogServiceInput{Name: long})
	require.Contains(t, friendlyMsg(t, err), "120")
	s1, err := svc.CreateService(ctx, f.scopeA, ops.CatalogServiceInput{Name: "Troca de óleo do motor", Description: "Completa", CategoryID: &cat.ID})
	require.NoError(t, err)
	require.Equal(t, "Motor", s1.CategoryName)
	_, err = svc.CreateService(ctx, f.scopeA, ops.CatalogServiceInput{Name: "troca de óleo do motor"})
	require.Equal(t, "Já existe um serviço com esse nome.", friendlyMsg(t, err))
	_, err = svc.CreateService(ctx, f.scopeA, ops.CatalogServiceInput{Name: "Alinhamento"})
	require.NoError(t, err)
	// categoria de outra empresa não vale
	catB, err := svc.CreateSetupCategory(ctx, f.scopeB, "Motor B", "#ffffff")
	require.NoError(t, err)
	_, err = svc.CreateService(ctx, f.scopeA, ops.CatalogServiceInput{Name: "Com categoria alheia", CategoryID: &catB.ID})
	require.Error(t, err)

	list, err := svc.ListServices(ctx, f.scopeA, "")
	require.NoError(t, err)
	require.Len(t, list, 2)
	require.Equal(t, "Alinhamento", list[0].Name, "ordem alfabética")
	list, err = svc.ListServices(ctx, f.scopeA, "TROCA")
	require.NoError(t, err)
	require.Len(t, list, 1, "busca sem diferenciar maiúsculas")
	list, err = svc.ListServices(ctx, f.scopeA, "óleo")
	require.NoError(t, err)
	require.Len(t, list, 1)
	list, err = svc.ListServices(ctx, f.scopeA, "100%")
	require.NoError(t, err)
	require.Len(t, list, 0, "% da busca não vira curinga")

	upd, err := svc.UpdateService(ctx, f.scopeA, s1.ID, ops.CatalogServiceInput{Name: "Troca de óleo", Description: "", CategoryID: nil})
	require.NoError(t, err)
	require.Equal(t, "Troca de óleo", upd.Name)
	require.Equal(t, "", upd.CategoryName)
	// a categoria usada por serviço não apaga
	_, err = svc.UpdateService(ctx, f.scopeA, s1.ID, ops.CatalogServiceInput{Name: "Troca de óleo", CategoryID: &cat.ID})
	require.NoError(t, err)
	err = svc.DeleteSetupCategory(ctx, f.scopeA, cat.ID)
	require.Contains(t, friendlyMsg(t, err), "está em uso")

	// isolamento
	listB, err := svc.ListServices(ctx, f.scopeB, "")
	require.NoError(t, err)
	require.Empty(t, listB)
	_, err = svc.UpdateService(ctx, f.scopeB, s1.ID, ops.CatalogServiceInput{Name: "Invadido"})
	require.ErrorIs(t, err, ops.ErrNotFound)
	require.ErrorIs(t, svc.DeleteService(ctx, f.scopeB, s1.ID), ops.ErrNotFound)
	require.NoError(t, svc.DeleteService(ctx, f.scopeA, s1.ID))
	require.ErrorIs(t, svc.DeleteService(ctx, f.scopeA, s1.ID), ops.ErrNotFound)
	require.ErrorIs(t, svc.DeleteService(ctx, f.scopeA, "nao-e-uuid"), ops.ErrNotFound)

	// condições de pagamento
	_, err = svc.CreatePaymentTerm(ctx, f.scopeA, ops.PaymentTermInput{Code: "30"})
	require.Equal(t, "Preencha o código e a descrição.", friendlyMsg(t, err))
	t30, err := svc.CreatePaymentTerm(ctx, f.scopeA, ops.PaymentTermInput{Code: " 30D ", Description: "30 dias"})
	require.NoError(t, err)
	require.Equal(t, "30D", t30.Code)
	_, err = svc.CreatePaymentTerm(ctx, f.scopeA, ops.PaymentTermInput{Code: "30d", Description: "outra"})
	require.Equal(t, "Já existe uma condição com esse código.", friendlyMsg(t, err))
	_, err = svc.CreatePaymentTerm(ctx, f.scopeB, ops.PaymentTermInput{Code: "30D", Description: "B"})
	require.NoError(t, err, "outra empresa pode ter o mesmo código")
	_, err = svc.CreatePaymentTerm(ctx, f.scopeA, ops.PaymentTermInput{Code: "AV", Description: "À vista"})
	require.NoError(t, err)
	terms, err := svc.ListPaymentTerms(ctx, f.scopeA)
	require.NoError(t, err)
	require.Len(t, terms, 2)
	require.Equal(t, "30D", terms[0].Code)
	up, err := svc.UpdatePaymentTerm(ctx, f.scopeA, t30.ID, ops.PaymentTermInput{Code: "30D", Description: "Trinta dias"})
	require.NoError(t, err)
	require.Equal(t, "Trinta dias", up.Description)
	_, err = svc.UpdatePaymentTerm(ctx, f.scopeB, t30.ID, ops.PaymentTermInput{Code: "X", Description: "x"})
	require.ErrorIs(t, err, ops.ErrNotFound)
	require.ErrorIs(t, svc.DeletePaymentTerm(ctx, f.scopeB, t30.ID), ops.ErrNotFound)
	require.NoError(t, svc.DeletePaymentTerm(ctx, f.scopeA, t30.ID))
	termsB, err := svc.ListPaymentTerms(ctx, f.scopeB)
	require.NoError(t, err)
	require.Len(t, termsB, 1)
}

// Suprimentos: níveis de aprovação, compradores, informações do ativo ----------

func TestApprovalLevelForAmount(t *testing.T) {
	lim := func(v float64) *float64 { return &v }
	lv := []ops.ApprovalLevel{{Level: 2, DirectLimit: lim(5000)}, {Level: 1, DirectLimit: lim(1000)}, {Level: 3}}
	require.Nil(t, ops.ApprovalLevelForAmount(nil, 10))
	require.Equal(t, 1, ops.ApprovalLevelForAmount(lv, 999.99).Level)
	require.Equal(t, 1, ops.ApprovalLevelForAmount(lv, 1000).Level, "até o limite inclusive")
	require.Equal(t, 2, ops.ApprovalLevelForAmount(lv, 1000.01).Level)
	require.Equal(t, 2, ops.ApprovalLevelForAmount(lv, 5000).Level)
	require.Equal(t, 3, ops.ApprovalLevelForAmount(lv, 5000.01).Level, "acima de tudo cai no último")
	// nível intermediário sem limite nunca aprova direto
	require.Equal(t, 2, ops.ApprovalLevelForAmount([]ops.ApprovalLevel{{Level: 1}, {Level: 2}}, 1).Level)
	// só um nível: aprova tudo
	require.Equal(t, 1, ops.ApprovalLevelForAmount([]ops.ApprovalLevel{{Level: 1, DirectLimit: lim(10)}}, 1e6).Level)
}

func TestSetupSupplyAcceptance(t *testing.T) {
	ctx := context.Background()
	f := newOSFixture(t)
	svc := f.env.svc
	lim := func(v float64) *float64 { return &v }
	contact := func(n, e string) ops.ApprovalContact { return ops.ApprovalContact{Name: n, Email: e, Notify: true} }

	levels, err := svc.ApprovalLevels(ctx, f.scopeA, "acquisition")
	require.NoError(t, err)
	require.Empty(t, levels)
	_, err = svc.ApprovalLevels(ctx, f.scopeA, "outro")
	require.Error(t, err)
	_, err = svc.PutApprovalLevels(ctx, f.scopeA, "acquisition", []ops.ApprovalLevel{{}})
	require.Contains(t, friendlyMsg(t, err), "ao menos um contato")
	_, err = svc.PutApprovalLevels(ctx, f.scopeA, "acquisition", []ops.ApprovalLevel{{Contacts: []ops.ApprovalContact{contact("Zé", "ze-sem-arroba")}}})
	require.Contains(t, friendlyMsg(t, err), "e-mail inválido")
	_, err = svc.PutApprovalLevels(ctx, f.scopeA, "acquisition", []ops.ApprovalLevel{{DirectLimit: lim(-1), Contacts: []ops.ApprovalContact{contact("Zé", "ze@x.com")}}, {Contacts: []ops.ApprovalContact{contact("Ana", "ana@x.com")}}})
	require.Contains(t, friendlyMsg(t, err), "maior que zero")
	seven := make([]ops.ApprovalLevel, 7)
	_, err = svc.PutApprovalLevels(ctx, f.scopeA, "acquisition", seven)
	require.Contains(t, friendlyMsg(t, err), "no máximo 6")
	_, err = svc.PutApprovalLevels(ctx, f.scopeA, "acquisition", []ops.ApprovalLevel{{Contacts: []ops.ApprovalContact{{Name: "Sem canal", Notify: true}}}})
	require.Contains(t, friendlyMsg(t, err), "informe o e-mail ou o WhatsApp")

	saved, err := svc.PutApprovalLevels(ctx, f.scopeA, "acquisition", []ops.ApprovalLevel{
		{DirectLimit: lim(1000), Contacts: []ops.ApprovalContact{contact("Zé", "ze@x.com"), {Name: "Lia", WhatsApp: "(11) 99999-0000"}}},
		{DirectLimit: lim(9999), Contacts: []ops.ApprovalContact{contact("Ana", "ana@x.com")}}})
	require.NoError(t, err)
	require.Len(t, saved, 2)
	require.Equal(t, 1, saved[0].Level)
	require.Len(t, saved[0].Contacts, 2)
	require.Nil(t, saved[1].DirectLimit, "o último nível não tem para onde subir")
	lvl, err := svc.RequiredApprovalLevel(ctx, f.scopeA, "acquisition", 1500)
	require.NoError(t, err)
	require.Equal(t, 2, lvl.Level)
	require.Equal(t, "ana@x.com", lvl.Contacts[0].Email)
	// os fluxos são separados e a outra empresa não vê
	other, err := svc.ApprovalLevels(ctx, f.scopeA, "external_maintenance")
	require.NoError(t, err)
	require.Empty(t, other)
	otherTenant, err := svc.ApprovalLevels(ctx, f.scopeB, "acquisition")
	require.NoError(t, err)
	require.Empty(t, otherTenant)
	_, err = svc.PutApprovalLevels(ctx, f.scopeB, "acquisition", nil)
	require.NoError(t, err)
	still, err := svc.ApprovalLevels(ctx, f.scopeA, "acquisition")
	require.NoError(t, err)
	require.Len(t, still, 2, "a gravação da B não apaga a da A")
	// regravar substitui
	saved, err = svc.PutApprovalLevels(ctx, f.scopeA, "acquisition", nil)
	require.NoError(t, err)
	require.Empty(t, saved)

	// compradores
	_, err = svc.PutBuyers(ctx, f.scopeA, []ops.Buyer{{Name: "A", Email: "a@x.com", Code: "c1"}, {Name: "B", Email: "A@x.com"}})
	require.Equal(t, "E-mail ou código já utilizado em outra linha.", friendlyMsg(t, err))
	_, err = svc.PutBuyers(ctx, f.scopeA, []ops.Buyer{{Name: "A", Email: "a@x.com", Code: "c1"}, {Name: "B", Email: "b@x.com", Code: "C1"}})
	require.Equal(t, "E-mail ou código já utilizado em outra linha.", friendlyMsg(t, err))
	buyers, err := svc.PutBuyers(ctx, f.scopeA, []ops.Buyer{{Name: "A", Email: "a@x.com", Code: "c1", Notify: true}, {Name: "B", Email: "b@x.com"}})
	require.NoError(t, err)
	require.Len(t, buyers, 2)
	_, err = svc.PutBuyers(ctx, f.scopeB, []ops.Buyer{{Name: "Mesmo e-mail em outra empresa", Email: "a@x.com", Code: "c1"}})
	require.NoError(t, err)
	buyersA, err := svc.ListBuyers(ctx, f.scopeA)
	require.NoError(t, err)
	require.Len(t, buyersA, 2)

	// informações do ativo (até 2)
	_, err = svc.PutStockAssetFields(ctx, f.scopeA, []string{"plate", "model", "brand"})
	require.Equal(t, "Só é permitido escolher até 2 opções.", friendlyMsg(t, err))
	_, err = svc.PutStockAssetFields(ctx, f.scopeA, []string{"cor"})
	require.Error(t, err)
	_, err = svc.PutStockAssetFields(ctx, f.scopeA, []string{"plate", "plate"})
	require.Error(t, err)
	_, err = f.env.pools.Worker.Exec(ctx, `update vehicles set fleet_number = 'F-12', model = 'FH 460' where id = $1`, f.vehicle1)
	require.NoError(t, err)
	vals, err := svc.ResolveStockAssetInfo(ctx, f.scopeA, f.vehicle1.String())
	require.NoError(t, err)
	require.Empty(t, vals, "sem configuração, nada a mostrar")
	sel, err := svc.PutStockAssetFields(ctx, f.scopeA, []string{"fleet_number", "kind"})
	require.NoError(t, err)
	require.Len(t, sel, 2)
	vals, err = svc.ResolveStockAssetInfo(ctx, f.scopeA, f.vehicle1.String())
	require.NoError(t, err)
	require.Equal(t, []ops.StockAssetValue{{Key: "fleet_number", Label: "Frota", Value: "F-12"}, {Key: "kind", Label: "Tipo", Value: "Caminhão"}}, vals)
	_, err = svc.ResolveStockAssetInfo(ctx, f.scopeB, f.vehicle1.String())
	require.ErrorIs(t, err, ops.ErrNotFound, "veículo de outra empresa")
	selB, err := svc.StockAssetFields(ctx, f.scopeB)
	require.NoError(t, err)
	require.Empty(t, selB)
}

// As migrations 0080–0082 desfazem e refazem sem deixar tabela para trás.
func TestSetupMigrationsReversible(t *testing.T) {
	adminURL := startPostgres(t)
	migrateUp(t, adminURL)
	conn, err := sql.Open("pgx", adminURL)
	require.NoError(t, err)
	t.Cleanup(func() { _ = conn.Close() })
	tables := `select count(*) from information_schema.tables where table_schema = 'public' and table_name in
	  ('os_setup','os_setup_categories','os_setup_levels','os_auction_candidates','service_catalog','payment_terms',
	   'setup_approval_levels','setup_approval_contacts','setup_buyers','setup_stock_asset_fields')`
	var n int
	require.NoError(t, conn.QueryRow(tables).Scan(&n))
	require.Equal(t, 10, n)
	require.NoError(t, goose.DownTo(conn, "migrations", 43))
	require.NoError(t, conn.QueryRow(tables).Scan(&n))
	require.Equal(t, 0, n)
	require.NoError(t, goose.Up(conn, "migrations"))
	require.NoError(t, conn.QueryRow(tables).Scan(&n))
	require.Equal(t, 10, n)
}
