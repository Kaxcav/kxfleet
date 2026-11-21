import { describe, expect, it } from "vitest";
import type { Calculator, Plan, PreventiveRow, Run } from "../../../lib/ops/preventive-api";
import { OpsHttpError } from "../../../lib/ops-api";
import { VEHICLE_KIND_LABELS as ASSET_KIND_LABELS } from "../../shared/labels";
import {
  buildCalculatorBody, buildPlanBody, buildRecordBody, buildRulerBody, emptyCalculatorForm, emptyPlanForm, errorText,
  filterPlans, filterRows, formatInterval, formatRemaining, freeUnits, unitOptions, groupByModel, hasLastRecord, liveRecordErrors,
  logOriginLabel, logRuleText, movePlan, PLAN_NEEDS_ITEM_MESSAGE, planVehicleKindLabel, planVehicleKindOptions, recordToForm,
  resolveRowOrderActions, rulesText, rulerToForm, runLabel, runOriginLabel, statusColor, statusLabel, validateCalculatorForm,
  validatePlanForm, validateRecord, validateRuler,
} from "./logic";

const plan = (over: Partial<Plan>): Plan => ({
  id: "p1", name: "Plano 10.000", description: "", vehicle_kind: "tractor", brand_model: "", intervals: [{ unit: "km", value: 10000 }],
  recurrent: true, interval_color: "", enabled: true, categories: [], items_count: 0, parts_count: 0, active_vehicles: 0,
  in_use: false, created_at: "", updated_at: "", ...over,
});
const row = (over: Partial<PreventiveRow>): PreventiveRow => ({
  vehicle_id: "v", vehicle_plate: "ABC1D23", fleet_number: "10", unit_name: "Matriz", plan_id: "p", plan_name: "Plano A", current_km: 0,
  last_done_date: null, last_done_km: null, next_km: null, remaining_km: null, next_date: null, remaining_days: null,
  status: "em_dia", decided_by: "", open_order_id: null, open_order_code: null, ...over,
});

describe("situação", () => {
  it("usa os nomes e cores da régua", () => {
    expect(statusLabel("perto_de_vencer")).toBe("Perto de vencer");
    expect(statusLabel("sem_historico")).toBe("Sem histórico de preventiva");
    expect(statusColor("prevista")).toBe("var(--status-warn)");
    expect(statusColor("perto_de_vencer")).toBe("var(--status-attention)");
    expect(statusColor("vencida")).toBe("var(--status-fail)");
  });
  it("filtra a tabela pela situação e pela busca", () => {
    const rows = [row({ status: "vencida" }), row({ status: "em_dia", vehicle_plate: "XYZ9Z99" })];
    expect(filterRows(rows, "todos")).toHaveLength(2);
    expect(filterRows(rows, "vencida")).toHaveLength(1);
    expect(filterRows(rows, "todos", "xyz")).toHaveLength(1);
  });
});

describe("restante", () => {
  it("mostra KM e dias, e vencido quando negativo", () => {
    expect(formatRemaining({ remaining_km: 1200, remaining_days: 12 })).toBe("1.200 km · 12 dias");
    expect(formatRemaining({ remaining_km: -300, remaining_days: null })).toBe("Vencida há 300 km");
    expect(formatRemaining({ remaining_km: null, remaining_days: -1 })).toBe("Vencida há 1 dia");
    expect(formatRemaining({ remaining_km: null, remaining_days: null })).toBe("—");
  });
  it("formata intervalos", () => {
    expect(formatInterval({ unit: "km", value: 10000 })).toBe("10.000 km");
    expect(formatInterval({ unit: "months", value: 6 })).toBe("6 meses");
  });
});

describe("régua", () => {
  const ok = rulerToForm({ km: { planned_until: 5000, near_until: 1500 }, days: { planned_until: 45, near_until: 15 } });
  it("aceita valores válidos e monta o corpo", () => {
    expect(validateRuler(ok)).toEqual([]);
    expect(buildRulerBody(ok)).toEqual({ km: { planned_until: 5000, near_until: 1500 }, days: { planned_until: 45, near_until: 15 } });
  });
  it("recusa Prevista menor ou igual a Perto de vencer, e não inteiros", () => {
    expect(validateRuler({ ...ok, kmPlanned: "1500" })).toHaveLength(1);
    expect(validateRuler({ ...ok, daysNear: "-1" })).toHaveLength(1);
    expect(validateRuler({ ...ok, daysNear: "1,5" })).toHaveLength(1);
  });
});

describe("última preventiva", () => {
  it("exige data, não aceita futuro, KM quando o plano usa KM", () => {
    expect(validateRecord({ doneAt: "", km: "" }, "2026-05-10", false)).toHaveLength(1);
    expect(validateRecord({ doneAt: "2026-06-01", km: "" }, "2026-05-10", false)).toEqual(["A data não pode ser no futuro."]);
    expect(validateRecord({ doneAt: "2026-05-01", km: "" }, "2026-05-10", true)).toHaveLength(1);
    expect(validateRecord({ doneAt: "2026-05-01", km: "0" }, "2026-05-10", true)).toEqual(["Informe o KM da última preventiva."]);
    expect(validateRecord({ doneAt: "2026-05-01", km: "" }, "2026-05-10", false)).toEqual([]);
  });
  it("recusa KM acima do odômetro atual do ativo com a mensagem exata", () => {
    expect(validateRecord({ doneAt: "2026-10-01", km: "999999" }, "2026-11-18", true, 312000)).toEqual([
      "O KM da última preventiva não pode passar do odômetro atual do ativo (312.000 km).",
    ]);
    expect(validateRecord({ doneAt: "2026-10-01", km: "312000" }, "2026-11-18", true, 312000)).toEqual([]);
    expect(liveRecordErrors({ doneAt: "2026-10-01", km: "999999" }, "2026-11-18", 312000)).toEqual([
      "O KM da última preventiva não pode passar do odômetro atual do ativo (312.000 km).",
    ]);
    expect(liveRecordErrors({ doneAt: "2026-11-19", km: "" }, "2026-11-18", 312000)).toEqual([
      "A data não pode ser no futuro.",
    ]);
    expect(liveRecordErrors({ doneAt: "", km: "" }, "2026-11-18", 312000)).toEqual([]);
  });
  it("preenche o formulário para corrigir quando já há última preventiva", () => {
    expect(hasLastRecord(row({ last_done_date: null, last_done_km: null }))).toBe(false);
    expect(hasLastRecord(row({ last_done_date: "2026-10-01", last_done_km: 312000 }))).toBe(true);
    expect(recordToForm(row({ last_done_date: "2026-10-01", last_done_km: 312000 }))).toEqual({ doneAt: "2026-10-01", km: "312000" });
    expect(recordToForm(row({ last_done_date: null, last_done_km: null }))).toEqual({ doneAt: "", km: "" });
  });
  it("monta o corpo", () => {
    expect(buildRecordBody("v", "p", { doneAt: "2026-05-01", km: "45000" })).toEqual({ vehicle_id: "v", plan_id: "p", done_at: "2026-05-01", km: 45000 });
    expect(buildRecordBody("v", "p", { doneAt: "2026-05-01", km: "" }).km).toBeNull();
  });
});

describe("planos", () => {
  it("agrupa por modelo, com Todos os modelos primeiro e os tipos de ativo", () => {
    const groups = groupByModel([
      plan({ id: "1", brand_model: "Actros" }),
      plan({ id: "2", brand_model: "", vehicle_kind: "light" }),
      plan({ id: "3", brand_model: "Actros", vehicle_kind: "trailer" }),
      plan({ id: "4", brand_model: "Accelo" }),
    ]);
    expect(groups.map((group) => group.label)).toEqual(["Todos os modelos", "Accelo", "Actros"]);
    expect(groups[2]?.plans).toHaveLength(2);
    expect(groups[2]?.kinds).toEqual(["Cavalo", "Carreta"]);
  });
  it("busca por nome ou modelo sem ligar para acento", () => {
    const plans = [plan({ name: "Revisão", brand_model: "Actros" }), plan({ id: "2", name: "Outro" })];
    expect(filterPlans(plans, "revisao")).toHaveLength(1);
    expect(filterPlans(plans, "actros")).toHaveLength(1);
    expect(filterPlans(plans, "")).toHaveLength(2);
  });
  it("não repete unidade", () => {
    expect(freeUnits([{ unit: "km", value: "1" }])).toEqual(["days", "months"]);
    expect(freeUnits([{ unit: "km", value: "1" }, { unit: "days", value: "2" }], 1)).toEqual(["days", "months"]);
    // o campo Unidade não repete a unidade atual (antes aparecia "KM" duas vezes)
    expect(unitOptions([{ unit: "km", value: "1" }], 0)).toEqual(["km", "days", "months"]);
    expect(unitOptions([{ unit: "km", value: "1" }, { unit: "months", value: "6" }], 1)).toEqual(["months", "days"]);
  });
  it("valida o formulário", () => {
    const form = emptyPlanForm();
    expect(validatePlanForm(form)).toEqual(expect.arrayContaining(["Informe o nome do plano.", PLAN_NEEDS_ITEM_MESSAGE]));
    form.name = "Plano";
    form.intervals = [{ unit: "km", value: "10000" }, { unit: "km", value: "0" }];
    expect(validatePlanForm(form)).toEqual(expect.arrayContaining(["Não repita a unidade do intervalo.", "Cada intervalo precisa de um valor maior que zero."]));
    form.intervals = [{ unit: "km", value: "10000" }];
    form.categories = [{ name: "", items: [{ code: "", name: "Trocar óleo", description: "", critical: false, mandatory: false, parts: [] }] }];
    expect(validatePlanForm(form)).toEqual(["Dê um nome a cada categoria que tem apontamentos."]);
    form.categories = [{ ...form.categories[0], name: "Motor", items: form.categories[0]?.items ?? [] }];
    expect(validatePlanForm(form)).toEqual([]);
  });
  it("monta o corpo sem apontamentos vazios e com só o id da peça", () => {
    const form = emptyPlanForm();
    form.name = " Plano ";
    form.intervals = [{ unit: "km", value: "10000" }];
    form.categories = [
      { name: "Motor", items: [
        { code: " A1 ", name: "Trocar óleo", description: "", critical: true, mandatory: false, parts: [{ part_id: "x", name: "Óleo", sku: "O1" }] },
        { code: "", name: "  ", description: "", critical: false, mandatory: false, parts: [] },
      ] },
      { name: "Vazia", items: [{ code: "", name: "", description: "", critical: false, mandatory: false, parts: [] }] },
    ];
    const body = buildPlanBody(form);
    expect(body.name).toBe("Plano");
    expect(body.categories).toHaveLength(1);
    expect(body.categories[0]?.items).toEqual([{ code: "A1", name: "Trocar óleo", description: "", critical: true, mandatory: false, parts: [{ part_id: "x" }] }]);
    expect(body.intervals).toEqual([{ unit: "km", value: 10000 }]);
  });
  it("reaproveita os tipos do cadastro de ativos e mantém planos antigos com tipo Leve legíveis", () => {
    expect(planVehicleKindOptions("tractor")).toEqual(
      Object.entries(ASSET_KIND_LABELS).map(([value, label]) => ({ value, label })),
    );
    expect(planVehicleKindOptions("tractor").map((o) => o.label)).toEqual([
      "Cavalo", "Carreta", "Caminhão", "Van", "Utilitário", "Outro",
    ]);
    expect(planVehicleKindOptions("light")[0]).toEqual({ value: "light", label: "Leve" });
    expect(planVehicleKindLabel("light")).toBe("Leve");
    expect(planVehicleKindLabel("truck")).toBe("Caminhão");
    expect(planVehicleKindLabel("utility")).toBe("Utilitário");
  });
});

describe("calculadores", () => {
  it("valida nome, horário, filtros e planos", () => {
    const form = emptyCalculatorForm();
    expect(validateCalculatorForm(form)).toEqual(["Informe o nome do calculador.", "Escolha pelo menos um plano."]);
    form.name = "Noturno";
    form.plan_ids = ["p1"];
    form.run_time = "25:00";
    form.filters = [{ field: "brand", op: "eq", value: " " }];
    expect(validateCalculatorForm(form)).toHaveLength(2);
    form.run_time = "02:30";
    form.filters = [{ field: "brand", op: "contains", value: " Merc " }];
    expect(validateCalculatorForm(form)).toEqual([]);
    expect(buildCalculatorBody(form)).toEqual({
      name: "Noturno", enabled: true, run_time: "02:30", analysis_type: "km",
      filters: [{ field: "brand", op: "contains", value: "Merc" }], plan_ids: ["p1"], auto_open_orders: false,
    });
  });
  it("sem horário manda null (só roda manual)", () => {
    expect(buildCalculatorBody({ ...emptyCalculatorForm(), name: "x", plan_ids: ["a"] }).run_time).toBeNull();
  });
  it("reordena planos", () => {
    expect(movePlan(["a", "b", "c"], 2, -1)).toEqual(["a", "c", "b"]);
    expect(movePlan(["a", "b"], 0, -1)).toEqual(["a", "b"]);
  });
  it("resume regras", () => {
    const calc = { analysis_type: "time", plans: [{ id: "1", name: "A" }, { id: "2", name: "B" }] } as Pick<Calculator, "analysis_type" | "plans">;
    expect(rulesText(calc)).toBe("Tempo: A, B");
  });
  it("mostra a regra ou a observação do log", () => {
    expect(logRuleText({ rule: "REGRA 4 - PREVENTIVA VENCIDA", note: "" })).toBe("REGRA 4 - PREVENTIVA VENCIDA");
    expect(logRuleText({ rule: "", note: "Sem histórico de preventiva" })).toBe("Sem histórico de preventiva");
  });
  it("distingue execução Manual (com quem executou agora) de Agendada", () => {
    const manualByAdmin: Run = {
      id: "r1", calculator_id: "c1", calculator_name: "Calc", trigger: "manual", triggered_by_name: "Ana Gestora",
      started_at: "2026-11-18T21:02:00Z", finished_at: "2026-11-18T21:02:01Z", status: "success", evaluated: 5, opened_orders: 0, error: "",
    };
    const scheduled: Run = { ...manualByAdmin, id: "r2", trigger: "schedule", triggered_by_name: "" };
    expect(runOriginLabel(manualByAdmin)).toBe("Manual (executada agora por Ana Gestora)");
    expect(runOriginLabel({ trigger: "manual", triggered_by_name: "" })).toBe("Manual");
    expect(runOriginLabel(scheduled)).toBe("Agendada");
    expect(runLabel(manualByAdmin)).toContain("Manual (executada agora por Ana Gestora) · Sucesso");
    expect(runLabel(scheduled)).toContain("Agendada · Sucesso");
    expect(logOriginLabel({ run_trigger: "manual", triggered_by_name: "Ana Gestora" }, null)).toBe("Manual (executada agora por Ana Gestora)");
    expect(logOriginLabel({}, scheduled)).toBe("Agendada");
  });
});

describe("mensagens de erro", () => {
  it("usa o texto do servidor quando é de regra", () => {
    expect(errorText(new OpsHttpError("Já existe uma O.S. aberta.", 400), "x")).toBe("Já existe uma O.S. aberta.");
    expect(errorText(new OpsHttpError("HTTP 502", 502), "Falhou.")).toBe("Falhou.");
    expect(errorText(new Error("boom"), "Falhou.")).toBe("Falhou.");
  });
});

describe("ações de O.S. por plano da preventiva (DEF-PRV-001)", () => {
  it("mostra a O.S. aberta apenas no plano que a abriu e mantém Criar nova O.S + Vincular nos demais planos do ativo", () => {
    const p1 = row({ vehicle_id: "v1", plan_id: "p1", plan_name: "Plano 1", status: "vencida", open_order_id: "so-1", open_order_code: "OS-2026-0009" });
    const p2 = row({ vehicle_id: "v1", plan_id: "p2", plan_name: "Plano 2", status: "perto_de_vencer" });
    const p3 = row({ vehicle_id: "v1", plan_id: "p3", plan_name: "Plano 3", status: "prevista" });
    const p4 = row({ vehicle_id: "v1", plan_id: "p4", plan_name: "Plano 4", status: "sem_historico" });
    const all = [p1, p2, p3, p4];
    const vehicleOpen = { v1: { id: "so-1", code: "OS-2026-0009" } };

    expect(resolveRowOrderActions(p1, all, vehicleOpen)).toEqual({
      ownOrderCode: "OS-2026-0009",
      canCreateNewOrder: false,
      linkableOrder: null,
    });
    expect(resolveRowOrderActions(p2, all, vehicleOpen)).toEqual({
      ownOrderCode: null,
      canCreateNewOrder: true,
      linkableOrder: { id: "so-1", code: "OS-2026-0009" },
    });
    expect(resolveRowOrderActions(p3, all)).toEqual({
      ownOrderCode: null,
      canCreateNewOrder: true,
      linkableOrder: { id: "so-1", code: "OS-2026-0009" },
    });
    expect(resolveRowOrderActions(p4, all, vehicleOpen)).toEqual({
      ownOrderCode: null,
      canCreateNewOrder: false,
      linkableOrder: null,
    });
  });

  it("sem O.S. preventiva aberta no ativo, oferece apenas Criar nova O.S", () => {
    const p1 = row({ vehicle_id: "v2", plan_id: "p1", status: "vencida" });
    expect(resolveRowOrderActions(p1, [p1])).toEqual({
      ownOrderCode: null,
      canCreateNewOrder: true,
      linkableOrder: null,
    });
  });
});
