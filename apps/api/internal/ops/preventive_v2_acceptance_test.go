package ops_test

// Aceite da preventiva completa: régua de quatro situações, planos, calculadores (execução e
// horário), registro da última preventiva, preventiva que vira O.S. com os itens do plano,
// conclusão que grava a última feita e isolamento entre empresas. Postgres 17 (testcontainers).

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/pressly/goose/v3"
	"github.com/stretchr/testify/require"

	dbmigrations "kxfleet/api/db"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/httpx"
)

type prevFixture struct {
	env              *testEnv
	partner          uuid.UUID
	tenantA, tenantB uuid.UUID
	userA, userB     uuid.UUID
	scopeA, scopeB   kxdb.Scope
	vehicles         map[string]uuid.UUID // por placa
	partID           string
}

func newPrevFixture(t *testing.T) *prevFixture {
	t.Helper()
	ctx := context.Background()
	f := &prevFixture{env: newTestEnv(t), vehicles: map[string]uuid.UUID{}}
	w := f.env.pools.Worker
	require.NoError(t, w.QueryRow(ctx, `insert into partners (slug, name) values ('p-prev2', 'Parceiro') returning id`).Scan(&f.partner))
	require.NoError(t, w.QueryRow(ctx, `insert into tenants (partner_id, slug, name) values ($1, 'prev2-a', 'A') returning id`, f.partner).Scan(&f.tenantA))
	require.NoError(t, w.QueryRow(ctx, `insert into tenants (partner_id, slug, name) values ($1, 'prev2-b', 'B') returning id`, f.partner).Scan(&f.tenantB))
	member := func(email, name string, tenant uuid.UUID) uuid.UUID {
		var id uuid.UUID
		require.NoError(t, w.QueryRow(ctx, `insert into users (email, name, status) values ($1, $2, 'active') returning id`, email, name).Scan(&id))
		_, err := w.Exec(ctx, `insert into memberships (user_id, scope_type, scope_id, tenant_id, role) values ($1, 'tenant', $2, $2, 'manager')`, id, tenant)
		require.NoError(t, err)
		return id
	}
	f.userA, f.userB = member("ana@prev.test", "Ana Gestora", f.tenantA), member("bia@prev.test", "Bia Outra", f.tenantB)
	f.scopeA = kxdb.Scope{TenantID: f.tenantA, UserID: f.userA, PartnerID: f.partner}
	f.scopeB = kxdb.Scope{TenantID: f.tenantB, UserID: f.userB, PartnerID: f.partner}
	var unit uuid.UUID
	require.NoError(t, w.QueryRow(ctx, `insert into units (tenant_id, code, name) values ($1, 'U1', 'Garagem Central') returning id`, f.tenantA).Scan(&unit))
	veh := func(plate, kind, brand, model string, km int) {
		var id uuid.UUID
		require.NoError(t, w.QueryRow(ctx, `insert into vehicles (tenant_id, unit_id, plate, kind, brand, model, odometer_km, fleet_number)
			values ($1, $2, $3, $4, $5, $6, $7, 'F-' || $3) returning id`, f.tenantA, unit, plate, kind, brand, model, km).Scan(&id))
		f.vehicles[plate] = id
	}
	veh("PRE1A11", "tractor", "Scania", "R450", 55000)  // prevista (restam 5000)
	veh("VEN2B22", "tractor", "Volvo", "FH", 82000)     // vencida
	veh("SEM3C33", "tractor", "Scania", "R450", 120000) // sem histórico
	veh("PER4D44", "tractor", "Scania", "G410", 59000)  // perto de vencer (restam 1000)
	veh("DIA5E55", "tractor", "Scania", "R450", 52000)  // em dia (restam 8000)
	veh("CAR6F66", "trailer", "Randon", "SR", 0)
	part, err := f.env.svc.CreatePartCatalogItem(ctx, f.scopeA, ops.PartCatalogItem{SKU: "OL-15W40", Name: "Óleo 15W40"})
	require.NoError(t, err)
	f.partID = part.ID
	return f
}

func (f *prevFixture) plan(t *testing.T, name string, ivs ...ops.PlanInterval) ops.PlanDetail {
	t.Helper()
	p, err := f.env.svc.CreatePlan(context.Background(), f.scopeA, ops.PlanDetail{
		Name: name, VehicleKind: "tractor", Intervals: ivs, Recurrent: true, Enabled: true, IntervalColor: "#3b82f6",
		Categories: []ops.PlanCategory{
			{Name: "Motor", Items: []ops.PlanItem{
				{Code: "M1", Name: "Trocar óleo", Description: "15W40", Critical: true, Mandatory: true, Parts: []ops.PlanPart{{PartID: f.partID}}},
				{Name: "Filtro de ar"}}},
			{Name: "Freios", Items: []ops.PlanItem{{Code: "F1", Name: "Pastilhas"}}},
		},
	})
	require.NoError(t, err)
	return p
}

func (f *prevFixture) record(t *testing.T, plate string, planID string, doneAt string, km *int) {
	t.Helper()
	_, err := f.env.svc.CreatePreventiveRecord(context.Background(), f.scopeA, ops.PreventiveRecordInput{
		VehicleID: f.vehicles[plate].String(), PlanID: planID, DoneAt: doneAt, KM: km})
	require.NoError(t, err)
}

func kmPtr(v int) *int { return &v }

func rowOf(t *testing.T, ov ops.PreventiveOverview, plate, planID string) ops.PreventiveRulerRow {
	t.Helper()
	for _, r := range ov.Ruler {
		if r.VehiclePlate == plate && r.PlanID == planID {
			return r
		}
	}
	t.Fatalf("sem linha para %s", plate)
	return ops.PreventiveRulerRow{}
}

func TestPreventiveV2Acceptance(t *testing.T) {
	ctx := context.Background()
	f := newPrevFixture(t)
	svc := f.env.svc
	// "hoje" no fuso da empresa (o servidor grava a data local; em UTC o dia vira às 21h de Brasília)
	saoPaulo, err := time.LoadLocation("America/Sao_Paulo")
	require.NoError(t, err)
	today := time.Now().In(saoPaulo).Format("2006-01-02")

	var planP ops.PlanDetail
	t.Run("plano: validação, criação com apontamentos e peças", func(t *testing.T) {
		bad := []ops.PlanDetail{
			{Name: "", VehicleKind: "tractor"},
			{Name: "X", VehicleKind: "tractor", Intervals: []ops.PlanInterval{{Unit: "hours", Value: 250}}},
			{Name: "X", VehicleKind: "tractor", Intervals: []ops.PlanInterval{{Unit: "km", Value: 0}}},
			{Name: "X", VehicleKind: "tractor", Intervals: []ops.PlanInterval{{Unit: "km", Value: 10}, {Unit: "km", Value: 20}}},
			{Name: "X", VehicleKind: "tractor", Intervals: []ops.PlanInterval{{Unit: "km", Value: 10}}}, // sem apontamento
			{Name: "X", VehicleKind: "tractor", Intervals: []ops.PlanInterval{{Unit: "km", Value: 10}}, IntervalColor: "azul",
				Categories: []ops.PlanCategory{{Name: "C", Items: []ops.PlanItem{{Name: "a"}}}}},
			{Name: "X", VehicleKind: "tractor", Intervals: []ops.PlanInterval{{Unit: "km", Value: 10}},
				Categories: []ops.PlanCategory{{Name: "C", Items: []ops.PlanItem{{Name: "a", Parts: []ops.PlanPart{{PartID: uuid.NewString()}}}}}}},
		}
		for i, in := range bad {
			_, err := svc.CreatePlan(ctx, f.scopeA, in)
			require.ErrorIs(t, err, ops.ErrValidation, "caso %d", i)
		}
		planP = f.plan(t, "Preventiva 10 mil km", ops.PlanInterval{Unit: "km", Value: 10000})
		require.Equal(t, 3, planP.ItemsCount)
		require.Equal(t, 1, planP.PartsCount)
		require.Equal(t, 5, planP.ActiveVehicles, "cinco cavalos")
		require.False(t, planP.InUse)
		require.Equal(t, "Óleo 15W40", planP.Categories[0].Items[0].Parts[0].Name)
		require.True(t, planP.Categories[0].Items[0].Critical)
		_, err := svc.CreatePlan(ctx, f.scopeA, ops.PlanDetail{Name: "preventiva 10 MIL km", VehicleKind: "tractor",
			Intervals: []ops.PlanInterval{{Unit: "km", Value: 1}}, Categories: []ops.PlanCategory{{Name: "C", Items: []ops.PlanItem{{Name: "a"}}}}})
		require.ErrorIs(t, err, ops.ErrValidation, "nome repetido")
	})

	t.Run("régua: quatro situações e sem histórico fora da régua", func(t *testing.T) {
		f.record(t, "PRE1A11", planP.ID, today, kmPtr(50000))
		f.record(t, "VEN2B22", planP.ID, today, kmPtr(60000))
		f.record(t, "PER4D44", planP.ID, today, kmPtr(50000))
		f.record(t, "DIA5E55", planP.ID, today, kmPtr(50000))
		ov, err := svc.PreventiveOverview(ctx, f.scopeA)
		require.NoError(t, err)
		require.Equal(t, map[string]int{"em_dia": 1, "prevista": 1, "perto_de_vencer": 1, "vencida": 1, "sem_historico": 1}, ov.Counts)
		require.True(t, ov.Settings.IsDefault)
		require.Equal(t, 5000, ov.Settings.KM.Planned)
		require.Equal(t, "vencida", rowOf(t, ov, "VEN2B22", planP.ID).Status)
		require.Equal(t, "perto_de_vencer", rowOf(t, ov, "PER4D44", planP.ID).Status)
		require.Equal(t, "prevista", rowOf(t, ov, "PRE1A11", planP.ID).Status)
		require.Equal(t, "em_dia", rowOf(t, ov, "DIA5E55", planP.ID).Status)
		sem := rowOf(t, ov, "SEM3C33", planP.ID)
		require.Equal(t, "sem_historico", sem.Status)
		require.Nil(t, sem.RemainingKM)
		require.Nil(t, sem.LastDoneDate)
		require.Equal(t, "VEN2B22", ov.Ruler[0].VehiclePlate, "pior situação primeiro")
		require.Equal(t, "SEM3C33", ov.Ruler[4].VehiclePlate, "sem histórico por último")
		require.Equal(t, -12000, *rowOf(t, ov, "VEN2B22", planP.ID).RemainingKM)
		require.Equal(t, 50000, *rowOf(t, ov, "PRE1A11", planP.ID).LastDoneKM)
	})

	t.Run("régua configurável pela empresa", func(t *testing.T) {
		_, err := svc.PutRulerSettings(ctx, f.scopeA, ops.RulerSettings{KM: ops.RulerLimits{Planned: 1000, Near: 1000}, Days: ops.RulerLimits{Planned: 45, Near: 15}})
		require.ErrorIs(t, err, ops.ErrValidation)
		v, err := svc.PutRulerSettings(ctx, f.scopeA, ops.RulerSettings{KM: ops.RulerLimits{Planned: 9000, Near: 4000}, Days: ops.RulerLimits{Planned: 60, Near: 20}})
		require.NoError(t, err)
		require.False(t, v.IsDefault)
		require.Equal(t, "Ana Gestora", v.UpdatedByName)
		ov, err := svc.PreventiveOverview(ctx, f.scopeA)
		require.NoError(t, err)
		require.Equal(t, "prevista", rowOf(t, ov, "DIA5E55", planP.ID).Status, "restam 8000, dentro de 9000")
		require.Equal(t, "prevista", rowOf(t, ov, "PRE1A11", planP.ID).Status)
		require.Equal(t, "perto_de_vencer", rowOf(t, ov, "PER4D44", planP.ID).Status)
		// a régua de uma empresa não vale para a outra
		other, err := svc.GetRulerSettings(ctx, f.scopeB)
		require.NoError(t, err)
		require.True(t, other.IsDefault)
		v, err = svc.ResetRulerSettings(ctx, f.scopeA)
		require.NoError(t, err)
		require.True(t, v.IsDefault)
		require.Equal(t, 1500, v.KM.Near)
	})

	t.Run("planos: editar, duplicar, ativar, excluir (com e sem histórico)", func(t *testing.T) {
		in := planP
		in.Name = "Preventiva 10 mil km (revisada)"
		in.Description = "Revisão base"
		in.Intervals = []ops.PlanInterval{{Unit: "km", Value: 12000}, {Unit: "months", Value: 6}}
		in.Categories = in.Categories[:1]
		in.Categories[0].Items = in.Categories[0].Items[:1]
		upd, err := svc.UpdatePlan(ctx, f.scopeA, planP.ID, in)
		require.NoError(t, err)
		require.Equal(t, "Revisão base", upd.Description)
		require.Len(t, upd.Intervals, 2)
		require.Equal(t, 1, upd.ItemsCount)
		require.True(t, upd.InUse, "tem última preventiva registrada")
		planP = upd

		dup, err := svc.DuplicatePlan(ctx, f.scopeA, planP.ID)
		require.NoError(t, err)
		require.Equal(t, "Preventiva 10 mil km (revisada) (cópia)", dup.Name)
		require.Equal(t, planP.ItemsCount, dup.ItemsCount)
		require.False(t, dup.InUse)
		off, err := svc.SetPlanEnabled(ctx, f.scopeA, dup.ID, false)
		require.NoError(t, err)
		require.False(t, off.Enabled)
		ov, err := svc.PreventiveOverview(ctx, f.scopeA)
		require.NoError(t, err)
		for _, r := range ov.Ruler {
			require.NotEqual(t, dup.ID, r.PlanID, "plano desativado não entra na régua")
		}

		archived, err := svc.DeletePlan(ctx, f.scopeA, dup.ID)
		require.NoError(t, err)
		require.False(t, archived, "sem histórico: some de vez")
		_, err = svc.GetPlan(ctx, f.scopeA, dup.ID)
		require.ErrorIs(t, err, ops.ErrNotFound)

		throwaway := f.plan(t, "Plano temporário", ops.PlanInterval{Unit: "days", Value: 30})
		f.record(t, "VEN2B22", throwaway.ID, today, nil)
		archived, err = svc.DeletePlan(ctx, f.scopeA, throwaway.ID)
		require.NoError(t, err)
		require.True(t, archived, "com histórico: arquivado")
		plans, err := svc.ListPlans(ctx, f.scopeA)
		require.NoError(t, err)
		require.Len(t, plans, 1)
		recs, err := svc.ListPreventiveRecords(ctx, f.scopeA, f.vehicles["VEN2B22"].String())
		require.NoError(t, err)
		require.Len(t, recs, 2, "o histórico do plano arquivado fica")
	})

	t.Run("última preventiva à mão: regras", func(t *testing.T) {
		in := ops.PreventiveRecordInput{VehicleID: f.vehicles["SEM3C33"].String(), PlanID: planP.ID, DoneAt: today}
		_, err := svc.CreatePreventiveRecord(ctx, f.scopeA, in)
		require.ErrorIs(t, err, ops.ErrValidation, "plano com KM exige a KM")
		in.KM = kmPtr(100000)
		in.DoneAt = time.Now().UTC().AddDate(0, 0, 10).Format("2006-01-02")
		_, err = svc.CreatePreventiveRecord(ctx, f.scopeA, in)
		require.ErrorIs(t, err, ops.ErrValidation, "data futura")
		in.DoneAt = "ontem"
		_, err = svc.CreatePreventiveRecord(ctx, f.scopeA, in)
		require.ErrorIs(t, err, ops.ErrValidation)
		in.DoneAt = today
		rec, err := svc.CreatePreventiveRecord(ctx, f.scopeA, in)
		require.NoError(t, err)
		require.Equal(t, "manual", rec.Source)
		require.Equal(t, "Ana Gestora", rec.RecordedByName)
		require.Equal(t, 100000, *rec.KM)
		_, err = svc.CreatePreventiveRecord(ctx, f.scopeA, in)
		require.ErrorIs(t, err, ops.ErrValidation, "já tem registro neste plano")
		in.VehicleID = f.vehicles["CAR6F66"].String()
		_, err = svc.CreatePreventiveRecord(ctx, f.scopeA, in)
		require.ErrorIs(t, err, ops.ErrValidation, "o plano é de cavalo, o ativo é carreta")
		ov, err := svc.PreventiveOverview(ctx, f.scopeA)
		require.NoError(t, err)
		require.Equal(t, "vencida", rowOf(t, ov, "SEM3C33", planP.ID).Status, "agora entra na régua: 120000 > 100000+12000")
	})

	t.Run("preventiva vira O.S. com os itens do plano e a conclusão grava a última feita", func(t *testing.T) {
		vid := f.vehicles["DIA5E55"].String()
		res, err := svc.CreatePreventiveOrder(ctx, f.scopeA, vid, planP.ID, "")
		require.NoError(t, err)
		require.False(t, res.Linked)
		require.Equal(t, 1, res.AppointmentsCreated)
		var name, cat string
		var critical bool
		require.NoError(t, f.env.pools.Worker.QueryRow(ctx, `select name, category, critical from service_order_appointments where service_order_id = $1`, res.Order.ID).Scan(&name, &cat, &critical))
		require.Equal(t, "M1 — Trocar óleo", name)
		require.Equal(t, "Motor", cat)
		require.True(t, critical)

		_, err = svc.CreatePreventiveOrder(ctx, f.scopeA, vid, planP.ID, "")
		require.ErrorIs(t, err, ops.ErrValidation, "já existe O.S. de preventiva aberta")
		require.Contains(t, err.Error(), res.Order.Code)

		other := f.plan(t, "Outro plano de cavalo", ops.PlanInterval{Unit: "km", Value: 20000})
		linked, err := svc.CreatePreventiveOrder(ctx, f.scopeA, vid, other.ID, res.Order.ID)
		require.NoError(t, err)
		require.True(t, linked.Linked)
		require.Equal(t, 3, linked.AppointmentsCreated)
		_, err = svc.CreatePreventiveOrder(ctx, f.scopeA, vid, other.ID, res.Order.ID)
		require.ErrorIs(t, err, ops.ErrValidation, "já vinculada")
		_, err = svc.CreatePreventiveOrder(ctx, f.scopeA, f.vehicles["VEN2B22"].String(), other.ID, res.Order.ID)
		require.ErrorIs(t, err, ops.ErrValidation, "O.S. de outro ativo")

		ov, err := svc.PreventiveOverview(ctx, f.scopeA)
		require.NoError(t, err)
		require.Equal(t, res.Order.Code, *rowOf(t, ov, "DIA5E55", planP.ID).OpenOrderCode)

		_, err = svc.AdvanceServiceOrder(ctx, f.scopeA, res.Order.ID, "completed")
		require.NoError(t, err)
		recs, err := svc.ListPreventiveRecords(ctx, f.scopeA, vid)
		require.NoError(t, err)
		require.Len(t, recs, 3, "o do plano base (à mão) mais um por plano vinculado")
		bySource := map[string]int{}
		for _, r := range recs {
			bySource[r.Source]++
			if r.Source == "service_order" {
				require.Equal(t, res.Order.Code, r.ServiceOrderCode)
				require.Equal(t, today, r.DoneAt)
				require.Equal(t, 52000, *r.KM, "KM do ativo na abertura da O.S.")
			}
		}
		require.Equal(t, 2, bySource["service_order"])
		ov, err = svc.PreventiveOverview(ctx, f.scopeA)
		require.NoError(t, err)
		row := rowOf(t, ov, "DIA5E55", planP.ID)
		require.Equal(t, "em_dia", row.Status)
		require.Equal(t, 52000, *row.LastDoneKM, "a régua usa a última feita")
		require.Nil(t, row.OpenOrderID)
	})

	t.Run("calculador: cadastro, execução, log por ativo e O.S. aberta", func(t *testing.T) {
		_, err := svc.CreateCalculator(ctx, f.scopeA, ops.Calculator{Name: "X", AnalysisType: "km", PlanIDs: nil})
		require.ErrorIs(t, err, ops.ErrValidation, "sem plano")
		_, err = svc.CreateCalculator(ctx, f.scopeA, ops.Calculator{Name: "X", AnalysisType: "horas", PlanIDs: []string{planP.ID}})
		require.ErrorIs(t, err, ops.ErrValidation)
		hora := "25:00"
		_, err = svc.CreateCalculator(ctx, f.scopeA, ops.Calculator{Name: "X", AnalysisType: "km", RunTime: &hora, PlanIDs: []string{planP.ID}})
		require.ErrorIs(t, err, ops.ErrValidation)
		_, err = svc.CreateCalculator(ctx, f.scopeA, ops.Calculator{Name: "X", AnalysisType: "km", PlanIDs: []string{planP.ID},
			Filters: []ops.CalcFilter{{Field: "cor", Op: "eq", Value: "azul"}}})
		require.ErrorIs(t, err, ops.ErrValidation)

		calc, err := svc.CreateCalculator(ctx, f.scopeA, ops.Calculator{Name: "Cavalos por KM", Enabled: true, AnalysisType: "km",
			PlanIDs: []string{planP.ID}, AutoOpenOrders: true})
		require.NoError(t, err)
		require.Nil(t, calc.LastRun)
		require.Len(t, calc.Plans, 1)

		run, err := svc.RunCalculator(ctx, f.scopeA, calc.ID, "manual")
		require.NoError(t, err)
		require.Equal(t, "success", run.Status)
		require.Equal(t, 5, run.Evaluated)
		require.Equal(t, 2, run.OpenedOrders, "vencidas: VEN2B22 e SEM3C33 (registrada à mão aos 100 mil km)")
		require.Equal(t, "Ana Gestora", run.TriggeredBy)

		logs, err := svc.ListCalculatorLogs(ctx, f.scopeA, calc.ID, "", "", 0)
		require.NoError(t, err)
		require.Len(t, logs, 5, "uma linha por ativo avaliado")
		byPlate := map[string]ops.CalcLog{}
		for _, l := range logs {
			byPlate[l.VehiclePlate] = l
			require.Equal(t, "Todos os ativos", l.FilterText)
			require.Equal(t, "12000 km", l.IntervalText)
		}
		require.Equal(t, "REGRA 4 - PREVENTIVA VENCIDA", byPlate["VEN2B22"].Rule)
		require.NotNil(t, byPlate["VEN2B22"].OrderCode)
		require.Equal(t, 72000, *byPlate["VEN2B22"].NextKM)
		require.Equal(t, -10000, *byPlate["VEN2B22"].RemainingKM)
		require.Equal(t, "REGRA 1 - PREVENTIVA EM DIA", byPlate["PRE1A11"].Rule, "restam 7000")
		require.Equal(t, "REGRA 3 - PREVENTIVA PROGRAMADA", byPlate["PER4D44"].Rule, "restam 3000")
		require.Equal(t, "REGRA 1 - PREVENTIVA EM DIA", byPlate["DIA5E55"].Rule)

		run2, err := svc.RunCalculator(ctx, f.scopeA, calc.ID, "manual")
		require.NoError(t, err)
		require.Equal(t, 0, run2.OpenedOrders, "já há O.S. aberta: não duplica")
		logs2, err := svc.ListCalculatorLogs(ctx, f.scopeA, calc.ID, run.ID, "", 0)
		require.NoError(t, err)
		require.Len(t, logs2, 5, "o log de cada execução fica")
		runs, err := svc.ListCalculatorRuns(ctx, f.scopeA, calc.ID)
		require.NoError(t, err)
		require.Len(t, runs, 2)

		// filtro e tipo Tempo
		timePlan := f.plan(t, "Preventiva por tempo", ops.PlanInterval{Unit: "days", Value: 30})
		f.record(t, "VEN2B22", timePlan.ID, time.Now().UTC().AddDate(0, 0, -40).Format("2006-01-02"), nil)
		tc, err := svc.CreateCalculator(ctx, f.scopeA, ops.Calculator{Name: "Volvo por tempo", Enabled: true, AnalysisType: "time",
			PlanIDs: []string{timePlan.ID}, Filters: []ops.CalcFilter{{Field: "brand", Op: "eq", Value: "volvo"}}})
		require.NoError(t, err)
		_, err = svc.RunCalculator(ctx, f.scopeA, tc.ID, "manual")
		require.NoError(t, err)
		tl, err := svc.ListCalculatorLogs(ctx, f.scopeA, tc.ID, "", "success", 0)
		require.NoError(t, err)
		require.Len(t, tl, 1)
		require.Equal(t, "VEN2B22", tl[0].VehiclePlate)
		require.Equal(t, "Marca igual a volvo", tl[0].FilterText)
		require.Equal(t, "30 dias", tl[0].IntervalText)
		require.Equal(t, -10, *tl[0].RemainingDay)
		require.Equal(t, "REGRA 4 - PREVENTIVA VENCIDA", tl[0].Rule)
		require.Nil(t, tl[0].OrderCode, "este calculador não abre O.S.")

		// editar, duplicar, desativar, excluir
		upd := tc
		upd.Name = "Volvo por tempo (editado)"
		upd.Filters = nil
		got, err := svc.UpdateCalculator(ctx, f.scopeA, tc.ID, upd)
		require.NoError(t, err)
		require.Equal(t, "Volvo por tempo (editado)", got.Name)
		require.Empty(t, got.Filters)
		cp, err := svc.DuplicateCalculator(ctx, f.scopeA, tc.ID)
		require.NoError(t, err)
		require.Equal(t, "Volvo por tempo (editado) (cópia)", cp.Name)
		off, err := svc.SetCalculatorEnabled(ctx, f.scopeA, cp.ID, false)
		require.NoError(t, err)
		require.False(t, off.Enabled)
		_, err = svc.RunCalculator(ctx, f.scopeA, cp.ID, "manual")
		require.ErrorIs(t, err, ops.ErrValidation, "desativado não executa")
		require.NoError(t, svc.DeleteCalculator(ctx, f.scopeA, cp.ID))
		_, err = svc.GetCalculator(ctx, f.scopeA, cp.ID)
		require.ErrorIs(t, err, ops.ErrNotFound)
	})

	t.Run("calculador roda sozinho no horário, uma vez por dia", func(t *testing.T) {
		at := func(h string) *string { return &h }
		early, err := svc.CreateCalculator(ctx, f.scopeA, ops.Calculator{Name: "Cedo", Enabled: true, AnalysisType: "km", RunTime: at("06:00"), PlanIDs: []string{planP.ID}})
		require.NoError(t, err)
		late, err := svc.CreateCalculator(ctx, f.scopeA, ops.Calculator{Name: "Tarde", Enabled: true, AnalysisType: "km", RunTime: at("18:00"), PlanIDs: []string{planP.ID}})
		require.NoError(t, err)
		manual, err := svc.CreateCalculator(ctx, f.scopeA, ops.Calculator{Name: "Só manual", Enabled: true, AnalysisType: "km", PlanIDs: []string{planP.ID}})
		require.NoError(t, err)
		// 12:00 em São Paulo = 15:00 UTC
		noon := time.Date(2026, 6, 15, 15, 0, 0, 0, time.UTC)
		n, err := svc.RunDuePreventiveCalculators(ctx, noon)
		require.NoError(t, err)
		require.Equal(t, 1, n, "só o das 06:00 já passou")
		n, err = svc.RunDuePreventiveCalculators(ctx, noon.Add(time.Minute))
		require.NoError(t, err)
		require.Equal(t, 0, n, "não repete no mesmo dia")
		runs, err := svc.ListCalculatorRuns(ctx, f.scopeA, early.ID)
		require.NoError(t, err)
		require.Len(t, runs, 1)
		require.Equal(t, "schedule", runs[0].Trigger)
		require.Equal(t, "success", runs[0].Status)
		require.Equal(t, 5, runs[0].Evaluated)
		lr, _ := svc.ListCalculatorRuns(ctx, f.scopeA, late.ID)
		mr, _ := svc.ListCalculatorRuns(ctx, f.scopeA, manual.ID)
		require.Empty(t, lr)
		require.Empty(t, mr)
		n, err = svc.RunDuePreventiveCalculators(ctx, noon.Add(7*time.Hour)) // 19:00
		require.NoError(t, err)
		require.Equal(t, 1, n, "o das 18:00 dispara depois do horário")
		n, err = svc.RunDuePreventiveCalculators(ctx, noon.Add(24*time.Hour))
		require.NoError(t, err)
		require.Equal(t, 1, n, "no dia seguinte o das 06:00 volta a rodar")
	})

	t.Run("outra empresa não lê nem altera", func(t *testing.T) {
		plansB, err := svc.ListPlans(ctx, f.scopeB)
		require.NoError(t, err)
		require.Empty(t, plansB)
		calcsB, err := svc.ListCalculators(ctx, f.scopeB)
		require.NoError(t, err)
		require.Empty(t, calcsB)
		ovB, err := svc.PreventiveOverview(ctx, f.scopeB)
		require.NoError(t, err)
		require.Empty(t, ovB.Ruler)
		recsB, err := svc.ListPreventiveRecords(ctx, f.scopeB, "")
		require.NoError(t, err)
		require.Empty(t, recsB)

		_, err = svc.GetPlan(ctx, f.scopeB, planP.ID)
		require.ErrorIs(t, err, ops.ErrNotFound)
		_, err = svc.UpdatePlan(ctx, f.scopeB, planP.ID, planP)
		require.ErrorIs(t, err, ops.ErrNotFound)
		_, err = svc.SetPlanEnabled(ctx, f.scopeB, planP.ID, false)
		require.ErrorIs(t, err, ops.ErrNotFound)
		_, err = svc.DuplicatePlan(ctx, f.scopeB, planP.ID)
		require.ErrorIs(t, err, ops.ErrNotFound)
		_, err = svc.DeletePlan(ctx, f.scopeB, planP.ID)
		require.ErrorIs(t, err, ops.ErrNotFound)
		calcs, err := svc.ListCalculators(ctx, f.scopeA)
		require.NoError(t, err)
		require.NotEmpty(t, calcs)
		_, err = svc.GetCalculator(ctx, f.scopeB, calcs[0].ID)
		require.ErrorIs(t, err, ops.ErrNotFound)
		_, err = svc.RunCalculator(ctx, f.scopeB, calcs[0].ID, "manual")
		require.ErrorIs(t, err, ops.ErrNotFound)
		require.ErrorIs(t, svc.DeleteCalculator(ctx, f.scopeB, calcs[0].ID), ops.ErrNotFound)
		_, err = svc.ListCalculatorLogs(ctx, f.scopeB, calcs[0].ID, "", "", 0)
		require.ErrorIs(t, err, ops.ErrNotFound)
		_, err = svc.CreatePreventiveOrder(ctx, f.scopeB, f.vehicles["VEN2B22"].String(), planP.ID, "")
		require.ErrorIs(t, err, ops.ErrNotFound)
		_, err = svc.CreatePreventiveRecord(ctx, f.scopeB, ops.PreventiveRecordInput{VehicleID: f.vehicles["VEN2B22"].String(), PlanID: planP.ID, DoneAt: today, KM: kmPtr(1)})
		require.ErrorIs(t, err, ops.ErrNotFound)
		// a empresa B não usa peça nem plano da A
		_, err = svc.CreatePlan(ctx, f.scopeB, ops.PlanDetail{Name: "B", VehicleKind: "tractor", Intervals: []ops.PlanInterval{{Unit: "km", Value: 1}},
			Categories: []ops.PlanCategory{{Name: "C", Items: []ops.PlanItem{{Name: "a", Parts: []ops.PlanPart{{PartID: f.partID}}}}}}})
		require.ErrorIs(t, err, ops.ErrValidation)
		_, err = svc.CreateCalculator(ctx, f.scopeB, ops.Calculator{Name: "B", AnalysisType: "km", PlanIDs: []string{planP.ID}})
		require.ErrorIs(t, err, ops.ErrValidation)
		// o mesmo nome em outra empresa é permitido
		_, err = svc.CreatePlan(ctx, f.scopeB, ops.PlanDetail{Name: planP.Name, VehicleKind: "tractor", Intervals: []ops.PlanInterval{{Unit: "km", Value: 1}},
			Categories: []ops.PlanCategory{{Name: "C", Items: []ops.PlanItem{{Name: "a"}}}}})
		require.NoError(t, err)
	})

	t.Run("rotas: as novas prevalecem sobre as antigas e o papel é respeitado", func(t *testing.T) {
		handler := ops.NewAPI(svc).Routes()
		do := func(role, method, path string, body any) (int, map[string]any) {
			buf := []byte("")
			if body != nil {
				buf, _ = json.Marshal(body)
			}
			req := httptest.NewRequest(method, path, bytes.NewReader(buf))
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
		code, out := do("viewer", http.MethodGet, "/preventive", nil)
		require.Equal(t, http.StatusOK, code, out)
		require.Contains(t, out, "ruler")
		require.Contains(t, out, "counts")
		code, _ = do("viewer", http.MethodPost, "/preventive/plans", map[string]any{"name": "x"})
		require.Equal(t, http.StatusForbidden, code, "quem só consulta não grava")
		code, out = do("manager", http.MethodPost, "/preventive/plans", map[string]any{"name": "x"})
		require.Equal(t, http.StatusBadRequest, code)
		require.Contains(t, out["error"], "tipo de ativo", "responde a rota nova, não a antiga")
		code, out = do("manager", http.MethodGet, "/preventive/ruler-settings", nil)
		require.Equal(t, http.StatusOK, code)
		require.Equal(t, true, out["is_default"])
		code, out = do("manager", http.MethodPatch, "/preventive/plans/"+planP.ID, map[string]any{"enabled": false})
		require.Equal(t, http.StatusOK, code, out)
		require.Equal(t, false, out["enabled"])
		code, _ = do("manager", http.MethodPatch, "/preventive/plans/"+planP.ID, map[string]any{})
		require.Equal(t, http.StatusBadRequest, code)
		code, _ = do("manager", http.MethodGet, "/preventive/plans/"+uuid.NewString(), nil)
		require.Equal(t, http.StatusNotFound, code)
	})
}

// A migração transforma os calculadores sintéticos e a última O.S. concluída em registros reais.
func TestPreventiveV2MigrationKeepsHistory(t *testing.T) {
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
	one := func(q string, args ...any) string {
		t.Helper()
		var s string
		require.NoError(t, admin.QueryRow(ctx, q, args...).Scan(&s))
		return s
	}
	partner := one(`insert into partners (slug, name) values ('p-pm', 'P') returning id::text`)
	tenant := one(`insert into tenants (partner_id, slug, name) values ($1, 'pm', 'PM') returning id::text`, partner)
	vehicle := one(`insert into vehicles (tenant_id, plate, kind, odometer_km) values ($1, 'MIG1A23', 'tractor', 70000) returning id::text`, tenant)
	plan := one(`insert into preventive_plans (tenant_id, name, vehicle_kind, interval_km, interval_days) values ($1, 'Plano antigo', 'tractor', 10000, 90) returning id::text`, tenant)
	disabled := one(`insert into preventive_plans (tenant_id, name, vehicle_kind, interval_km, enabled) values ($1, 'Plano parado', 'tractor', 5000, false) returning id::text`, tenant)
	_, err = admin.Exec(ctx, `insert into service_orders (tenant_id, vehicle_id, kind, step, title, odometer_km, completed_at)
		values ($1, $2, 'preventive', 'completed', 'Preventiva', 62000, '2026-03-10T12:00:00Z')`, tenant, vehicle)
	require.NoError(t, err)

	require.NoError(t, goose.Up(conn, "migrations"))

	var calcs int
	require.NoError(t, admin.QueryRow(ctx, `select count(*) from preventive_calculators where tenant_id = $1`, tenant).Scan(&calcs))
	require.Equal(t, 2, calcs, "um calculador real por plano de antes")
	require.Equal(t, plan, one(`select p.plan_id::text from preventive_calculator_plans p join preventive_calculators c on c.id = p.calculator_id
		where c.name = 'Calculadora — Plano antigo'`))
	require.Equal(t, "Calculadora — Plano parado", one(`select c.name from preventive_calculators c where not c.enabled`))
	var doneAt time.Time
	var km int
	require.NoError(t, admin.QueryRow(ctx, `select done_at, km from preventive_records where tenant_id = $1 and vehicle_id = $2 and plan_id = $3`, tenant, vehicle, plan).Scan(&doneAt, &km))
	require.Equal(t, "2026-03-10", doneAt.Format("2006-01-02"))
	require.Equal(t, 62000, km)
	var n int
	require.NoError(t, admin.QueryRow(ctx, `select count(*) from preventive_records where plan_id = $1`, disabled).Scan(&n))
	require.Equal(t, 0, n, "o histórico vai para o plano ativo, como a régua antiga fazia")

	// o down desfaz e o up volta
	require.NoError(t, goose.DownTo(conn, "migrations", 43))
	require.NoError(t, goose.Up(conn, "migrations"))
}
