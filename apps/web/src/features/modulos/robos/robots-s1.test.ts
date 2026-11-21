import { describe, expect, it } from "vitest";
import type { Robot, RobotCatalog, RobotNode } from "../../../lib/ops/robots-api";
import {
  buildNodes, daysFromText, defaultConfig, describeAction, describeTrigger, draftFromRobot, normalizePreventiveStatuses,
  preventiveStatusOptions, robotPermissions, summarizeDraft, validateDraft, withCurrentOption, type DraftNode, type RobotDraft,
} from "./robots-logic";

const catalog: RobotCatalog = {
  forms: [], steps: [{ value: "in_progress", label: "Em andamento" }], users: [], roles: [], custom_fields: [], units: [],
  os_categories: ["Freios"], os_kinds: [], criticalities: [], preventive_plans: [], operators: [], placeholders: [],
  stages: [{ id: "st1", name: "Pintura", step: "in_progress", color: "#fff" }], // color-literal-ok: cor de dado de teste
  labels: [{ id: "lb1", name: "Urgente", color: "#f00" }], // color-literal-ok: cor de dado de teste
  preventive_statuses: [{ value: "prevista", label: "Prevista" }, { value: "perto_de_vencer", label: "Perto de vencer" }, { value: "vencida", label: "Vencida" }],
  limits: { max_actions: 10, max_conditions: 10, runs_per_minute: 60 },
};

function draftWith(action: DraftNode, trigger: RobotDraft["trigger"] = { type: "service_order", config: { event: "created" } }): RobotDraft {
  return { name: "Robô", description: "", trigger, conditions: [], actions: [{ ...action, branch: "yes" }] };
}

function robotWith(trigger: RobotNode): Robot {
  return {
    id: "r1", name: "Antigo", description: "", enabled: true, trigger_type: trigger.type as Robot["trigger_type"], trigger_summary: "",
    runs_count: 0, last_run_at: "", last_status: "", nodes: [trigger],
  };
}
const triggerNode = (type: string, config: Record<string, unknown>): RobotNode => ({
  node_key: "t1", node_kind: "trigger", type, label: type, config, parent_keys: [], children_keys: [],
});

describe("ação Adicionar tarefa", () => {
  it("monta o config só com título quando não há prazo", () => {
    const nodes = buildNodes(draftWith({ type: "add_task", config: { title: "Revisar {placa}", due_days: undefined } }));
    expect(nodes[1]?.config).toEqual({ title: "Revisar {placa}", branch: "yes" });
    expect(JSON.stringify(nodes[1]?.config)).not.toContain("due_days");
  });
  it("manda o prazo quando informado", () => {
    const nodes = buildNodes(draftWith({ type: "add_task", config: { title: "Lavar", due_days: 3 } }));
    expect(nodes[1]?.config).toMatchObject({ title: "Lavar", due_days: 3 });
  });
  it("exige título e limita título e prazo", () => {
    const err = (config: Record<string, unknown>) => validateDraft(draftWith({ type: "add_task", config }), catalog);
    expect(err({ title: "  " })).toEqual(["Ação 1: escreva a tarefa."]);
    expect(err({ title: "a".repeat(201) })).toEqual(["Ação 1: a tarefa pode ter no máximo 200 caracteres."]);
    expect(err({ title: "a".repeat(200) })).toEqual([]);
    expect(err({ title: "x", due_days: 366 })).toHaveLength(1);
    expect(err({ title: "x", due_days: -1 })).toHaveLength(1);
    expect(err({ title: "x", due_days: 1.5 })).toHaveLength(1);
    expect(err({ title: "x", due_days: 0 })).toEqual([]);
    expect(err({ title: "x", due_days: 365 })).toEqual([]);
  });
  it("precisa de O.S.: gatilho sem O.S. recusa só no servidor, mas a tela descreve a ação", () => {
    expect(describeAction({ type: "add_task", config: { title: "Lavar", due_days: 1 } }, catalog)).toBe('adicionar a tarefa "Lavar" ao card (prazo de 1 dia)');
    expect(describeAction({ type: "add_task", config: { title: "Lavar" } }, catalog)).toBe('adicionar a tarefa "Lavar" ao card');
  });
});

describe("ação Marcar etiqueta", () => {
  it("exige a etiqueta e descreve pelo nome", () => {
    expect(validateDraft(draftWith({ type: "set_label", config: defaultConfig("action", "set_label") }), catalog)).toEqual(["Ação 1: escolha a etiqueta."]);
    const ok = draftWith({ type: "set_label", config: { label_id: "lb1" } });
    expect(validateDraft(ok, catalog)).toEqual([]);
    expect(buildNodes(ok)[1]?.config).toEqual({ label_id: "lb1", branch: "yes" });
    expect(summarizeDraft(ok, catalog).yes).toEqual(["marcar a etiqueta Urgente no card"]);
  });
});

describe("ação Data de entrega", () => {
  it("começa sem número e exige de 0 a 365 dias inteiros", () => {
    expect(defaultConfig("action", "set_delivery")).toEqual({});
    const err = (config: Record<string, unknown>) => validateDraft(draftWith({ type: "set_delivery", config }), catalog);
    expect(err({})).toEqual(["Ação 1: informe em quantos dias o card deve ser entregue."]);
    expect(err({ days: -1 })).toHaveLength(1);
    expect(err({ days: 366 })).toHaveLength(1);
    expect(err({ days: 2.5 })).toHaveLength(1);
    expect(err({ days: 0 })).toEqual([]);
    expect(err({ days: 365 })).toEqual([]);
  });
  it("manda days e descreve", () => {
    const d = draftWith({ type: "set_delivery", config: { days: 5 } });
    expect(buildNodes(d)[1]?.config).toEqual({ days: 5, branch: "yes" });
    expect(summarizeDraft(d, catalog).yes).toEqual(["definir a entrega do card para daqui a 5 dias"]);
  });
  it("lê o texto digitado", () => {
    expect(daysFromText("")).toBeUndefined();
    expect(daysFromText(" ")).toBeUndefined();
    expect(daysFromText("7")).toBe(7);
    expect(daysFromText("2.9")).toBe(2);
    expect(daysFromText("abc")).toBeUndefined();
  });
});

describe("gatilho Ordem de serviço mudou de etapa", () => {
  const trig = (config: Record<string, unknown>) => ({ type: "service_order", config });
  it("escolhe a etapa do quadro por stage_id", () => {
    const d = draftWith({ type: "set_label", config: { label_id: "lb1" } }, trig({ event: "step_changed", step: "", stage_id: "st1" }));
    expect(buildNodes(d)[0]?.config).toEqual({ event: "step_changed", step: "", stage_id: "st1" });
    expect(describeTrigger(d.trigger, catalog)).toBe("uma O.S. mudar para a etapa Pintura do quadro");
  });
  it("não manda stage_id vazio", () => {
    const d = draftWith({ type: "set_label", config: { label_id: "lb1" } }, trig({ event: "step_changed", step: "", stage_id: "" }));
    expect(buildNodes(d)[0]?.config).toEqual({ event: "step_changed", step: "" });
    expect(describeTrigger(d.trigger, catalog)).toBe("uma O.S. mudar de etapa");
  });
  it("robô antigo com step continua abrindo e mostrando a situação", () => {
    const robot = robotWith(triggerNode("service_order", { event: "step_changed", step: "in_progress" }));
    const draft = draftFromRobot(robot);
    expect(draft.trigger.config).toEqual({ event: "step_changed", step: "in_progress" });
    expect(describeTrigger(draft.trigger, catalog)).toBe("uma O.S. mudar para a situação Em andamento");
    expect(buildNodes(draft)[0]?.config).toEqual({ event: "step_changed", step: "in_progress" });
  });
});

describe("gatilho Plano de preventiva", () => {
  it("oferece prevista, perto de vencer e vencida", () => {
    expect(preventiveStatusOptions(catalog).map((o) => o.value)).toEqual(["prevista", "perto_de_vencer", "vencida"]);
    expect(preventiveStatusOptions({ preventive_statuses: [] }).map((o) => o.value)).toEqual(["prevista", "perto_de_vencer", "vencida"]);
  });
  it("lê o código antigo proxima como perto de vencer, sem repetir", () => {
    expect(normalizePreventiveStatuses(["proxima", "vencida"])).toEqual(["perto_de_vencer", "vencida"]);
    expect(normalizePreventiveStatuses(["proxima", "perto_de_vencer"])).toEqual(["perto_de_vencer"]);
    const robot = robotWith(triggerNode("preventive_plan", { statuses: ["proxima"], plan_ids: [] }));
    const draft = draftFromRobot(robot);
    expect(draft.trigger.config.statuses).toEqual(["perto_de_vencer"]);
    expect(describeTrigger(draft.trigger, catalog)).toBe("um plano de preventiva ficar perto de vencer");
  });
  it("pede ao menos uma situação", () => {
    const d = draftWith({ type: "set_label", config: { label_id: "lb1" } }, { type: "preventive_plan", config: { statuses: [], plan_ids: [] } });
    expect(validateDraft(d, catalog)[0]).toContain("prevista, perto de vencer ou vencida");
  });
});

describe("categoria do Adicionar card", () => {
  it("mantém a categoria já gravada mesmo fora da lista atual", () => {
    const options = [{ value: "Freios", label: "Freios" }];
    expect(withCurrentOption(options, "Freios")).toEqual(options);
    expect(withCurrentOption(options, "")).toEqual(options);
    expect(withCurrentOption(options, "Motor")).toEqual([...options, { value: "Motor", label: "Motor" }]);
  });
});

describe("quem vê Excluir robô", () => {
  it("só o administrador", () => {
    expect(robotPermissions({ canOperate: true, isAdmin: true })).toEqual({ canOperate: true, canDelete: true });
    expect(robotPermissions({ canOperate: true, isAdmin: false })).toEqual({ canOperate: true, canDelete: false });
    expect(robotPermissions({ canOperate: false, isAdmin: false })).toEqual({ canOperate: false, canDelete: false });
  });
  it("nada enquanto o perfil carrega", () => {
    expect(robotPermissions({ canOperate: true, isAdmin: true, loading: true })).toEqual({ canOperate: false, canDelete: false });
  });
});
