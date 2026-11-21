import { describe, expect, it } from "vitest";
import { activitiesQueryString, type Robot, type RobotCatalog } from "../../../lib/ops/robots-api";
import {
  allowedConditionTypes, answerChoices, appendToken, buildNodes, defaultConfig, draftFromRobot, emptyDraft, filterRobots, formsForTrigger, historyQuery, lastRunText, moveItem, pageInfo, type RobotDraft, statusLabel, stepErrors, summarizeDraft, summaryLines, validateDraft,
} from "./robots-logic";

function at<T>(list: T[], i: number): T {
  return list[i] as T;
}

const catalog: RobotCatalog = {
  forms: [
    { id: "f1", name: "Vistoria diária", questions: [{ code: "q1", label: "Freio ok?", type: "yes_no" }] },
    { id: "f2", name: "Saída", questions: [] },
  ],
  steps: [{ value: "open", label: "Aberta" }, { value: "in_progress", label: "Em andamento" }],
  users: [{ id: "u1", name: "Ana", role: "manager" }],
  roles: [{ value: "manager", label: "Gestor" }],
  custom_fields: [{ code: "cf1", label: "Cor", field_type: "text", options: [] }],
  units: [{ id: "un1", name: "Matriz" }],
  os_categories: ["Freios"],
  os_kinds: [], criticalities: [{ value: "high", label: "Alta" }], preventive_plans: [], operators: [], placeholders: [],
  stages: [{ id: "st1", name: "Pintura", step: "in_progress", color: "#fff" }], // color-literal-ok: cor de dado de teste
  labels: [{ id: "lb1", name: "Urgente", color: "#f00" }], // color-literal-ok: cor de dado de teste
  preventive_statuses: [{ value: "prevista", label: "Prevista" }, { value: "perto_de_vencer", label: "Perto de vencer" }, { value: "vencida", label: "Vencida" }],
  limits: { max_actions: 2, max_conditions: 1, runs_per_minute: 60 },
};

function validDraft(): RobotDraft {
  return {
    name: "Aviso", description: "",
    trigger: { type: "checklist_submitted", config: { template_ids: ["f1"] } },
    conditions: [{ type: "checklist_answer", config: { template_id: "f1", question_code: "q1", op: "eq", value: "Não" } }],
    actions: [
      { type: "send_notification", config: { user_ids: ["u1"], roles: [], title: "Freio", body: "Veja {placa}" }, branch: "yes" },
      { type: "stock_replenishment", config: {}, branch: "no" },
    ],
  };
}

describe("validateDraft", () => {
  it("aceita um robô completo", () => {
    expect(validateDraft(validDraft(), catalog)).toEqual([]);
  });
  it("exige nome, gatilho e ação", () => {
    const errors = validateDraft(emptyDraft(), catalog);
    expect(errors).toContain("Nome: informe o nome do robô.");
    expect(errors).toContain("Gatilho: escolha o gatilho do robô.");
    expect(errors).toContain("Ações: acrescente ao menos uma ação.");
  });
  it("confere o gatilho Repetição", () => {
    const d = validDraft();
    d.conditions = [];
    d.actions = [{ type: "stock_replenishment", config: {}, branch: "yes" }];
    d.trigger = { type: "schedule", config: { time: "25:00", weekdays: [] } };
    expect(validateDraft(d, catalog)[0]).toMatch(/horário/);
    d.trigger.config.time = "08:30";
    expect(validateDraft(d, catalog)).toEqual([]);
  });
  it("recusa condição de resposta com outro gatilho e formulário fora do gatilho", () => {
    const d = validDraft();
    at(d.conditions, 0).config.template_id = "f2";
    expect(validateDraft(d, catalog).join(" ")).toMatch(/um dos escolhidos no gatilho/);
    d.trigger = { type: "nonconformity", config: { severity: "any" } };
    expect(validateDraft(d, catalog).join(" ")).toMatch(/só vale com o gatilho Checklist finalizado/);
  });
  it("recusa O.S. fora do prazo sem Repetição", () => {
    const d = validDraft();
    d.conditions = [{ type: "overdue_os", config: { min_count: 1 } }];
    expect(validateDraft(d, catalog).join(" ")).toMatch(/só vale com o gatilho Repetição/);
  });
  it("não exige valor para Está vazio", () => {
    const d = validDraft();
    at(d.conditions, 0).config = { template_id: "f1", question_code: "q1", op: "empty", value: "" };
    expect(validateDraft(d, catalog)).toEqual([]);
  });
  it("respeita os limites do catálogo", () => {
    const d = validDraft();
    d.conditions.push({ type: "unit", config: { unit_ids: ["un1"] } });
    d.actions.push({ type: "stock_replenishment", config: {}, branch: "yes" });
    const joined = validateDraft(d, catalog).join(" ");
    expect(joined).toContain("Condições: use no máximo 1.");
    expect(joined).toContain("Ações: use no máximo 2.");
  });
  it("exige destinatário, título e mensagem nos avisos", () => {
    const d = validDraft();
    d.actions = [{ type: "send_email", config: { user_ids: [], roles: [], subject: "", body: "" }, branch: "yes" }];
    const joined = validateDraft(d, catalog).join(" ");
    expect(joined).toMatch(/usuário ou papel/);
    expect(joined).toMatch(/assunto/);
    expect(joined).toMatch(/mensagem/);
  });
  it("recusa caminho Não sem condição", () => {
    const d = validDraft();
    d.conditions = [];
    d.trigger = { type: "checklist_submitted", config: { template_ids: [] } };
    expect(validateDraft(d, catalog).join(" ")).toMatch(/caminho Não só existe/);
  });
  it("separa os erros por etapa", () => {
    const d = validDraft();
    d.name = "";
    at(d.actions, 0).config.title = "";
    expect(stepErrors(d, 1, catalog)).toHaveLength(1);
    expect(stepErrors(d, 2, catalog)).toHaveLength(0);
    expect(stepErrors(d, 3, catalog)).toHaveLength(1);
  });
});

describe("buildNodes e draftFromRobot", () => {
  it("numera t1, c1.., a1.. e põe config.branch", () => {
    const nodes = buildNodes(validDraft());
    expect(nodes.map((n) => n.node_key)).toEqual(["t1", "c1", "a1", "a2"]);
    expect(nodes.map((n) => n.node_kind)).toEqual(["trigger", "condition", "action", "action"]);
    expect(at(nodes, 2).config.branch).toBe("yes");
    expect(at(nodes, 3).config.branch).toBe("no");
    expect(at(nodes, 0).label).toBe("Checklist finalizado");
  });
  it("sem condições, toda ação vai para Sim", () => {
    const d = validDraft();
    d.conditions = [];
    expect(buildNodes(d).filter((n) => n.node_kind === "action").every((n) => n.config.branch === "yes")).toBe(true);
  });
  it("ida e volta preserva o robô", () => {
    const nodes = buildNodes(validDraft());
    const robot = { name: "Aviso", description: "", nodes } as Robot;
    const back = draftFromRobot(robot);
    expect(at(back.actions, 1).branch).toBe("no");
    expect(at(back.actions, 1).config).toEqual({});
    expect(buildNodes(back)).toEqual(nodes);
  });
});

describe("resumo", () => {
  it("monta Quando... se... então... senão", () => {
    const lines = summaryLines(summarizeDraft(validDraft(), catalog));
    expect(lines[0]).toBe("Quando um checklist de Vistoria diária for finalizado");
    expect(lines[1]).toContain('a resposta de "Freio ok?" (Vistoria diária) for igual a "Não"');
    expect(lines[2]).toBe('então enviar notificação "Freio" para Ana');
    expect(lines[3]).toBe("senão gerar pedido de reposição");
  });
  it("Repetição mostra dias", () => {
    const d = validDraft();
    d.trigger = { type: "schedule", config: { time: "08:00", weekdays: [1, 3] } };
    expect(summarizeDraft(d, catalog).when).toBe("chegar o horário 08:00 (segunda-feira e quarta-feira)");
  });
});

describe("regras de gatilho e utilitários", () => {
  it("condições permitidas por gatilho", () => {
    expect(allowedConditionTypes("checklist_submitted")).toContain("checklist_answer");
    expect(allowedConditionTypes("checklist_submitted")).not.toContain("overdue_os");
    expect(allowedConditionTypes("schedule")).toContain("overdue_os");
    expect(allowedConditionTypes("schedule")).not.toContain("checklist_answer");
  });
  it("formulários do gatilho", () => {
    expect(formsForTrigger({ type: "checklist_submitted", config: { template_ids: ["f2"] } }, catalog).map((f) => f.id)).toEqual(["f2"]);
    expect(formsForTrigger({ type: "checklist_submitted", config: { template_ids: [] } }, catalog)).toHaveLength(2);
  });
  it("padrões, mover e marcador", () => {
    expect(defaultConfig("condition", "overdue_os")).toEqual({ min_count: 1 });
    expect(moveItem([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
    expect(moveItem([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
    expect(appendToken("Olá", "{placa}")).toBe("Olá {placa}");
    expect(appendToken("", "{os}")).toBe("{os}");
  });
});

describe("lista e histórico", () => {
  const base = { id: "1", name: "A", description: "", enabled: true, trigger_type: "schedule", trigger_summary: "", runs_count: 0, last_run_at: "", last_status: "", nodes: [] } as Robot;
  const robots = [base, { ...base, id: "2", enabled: false, trigger_type: "nonconformity" } as Robot];
  it("filtra por situação e gatilho", () => {
    expect(filterRobots(robots, { situation: "all", trigger: "" })).toHaveLength(2);
    expect(filterRobots(robots, { situation: "on", trigger: "" }).map((r) => r.id)).toEqual(["1"]);
    expect(filterRobots(robots, { situation: "off", trigger: "" }).map((r) => r.id)).toEqual(["2"]);
    expect(filterRobots(robots, { situation: "all", trigger: "nonconformity" }).map((r) => r.id)).toEqual(["2"]);
  });
  it("texto da última execução", () => {
    expect(lastRunText(base, String)).toBe("ainda não executou");
    expect(lastRunText({ runs_count: 3, last_run_at: "X", last_status: "filtered" }, (v) => `<${v}>`)).toBe("3 execuções · última em <X> · Filtrada");
    expect(lastRunText({ runs_count: 1, last_run_at: "X", last_status: "executed" }, String)).toContain("1 execução ·");
  });
  it("rótulos de situação", () => {
    expect(["executed", "done", "waiting", "attention", "filtered"].map(statusLabel)).toEqual(["Executado", "Efetuada", "Esperando", "Atenção", "Filtrada"]);
  });
  it("query do histórico", () => {
    expect(activitiesQueryString(historyQuery({ robotId: "", status: "", page: 0 }))).toBe("?limit=20&offset=0");
    expect(activitiesQueryString(historyQuery({ robotId: "r1", status: "attention", page: 2 }))).toBe("?robot_id=r1&status=attention&limit=20&offset=40");
  });
  it("paginação", () => {
    expect(pageInfo(45, 0)).toEqual({ from: 1, to: 20, hasPrev: false, hasNext: true });
    expect(pageInfo(45, 2)).toEqual({ from: 41, to: 45, hasPrev: true, hasNext: false });
    expect(pageInfo(0, 0)).toEqual({ from: 0, to: 0, hasPrev: false, hasNext: false });
  });
});

describe("respostas de questão de conformidade", () => {
  it("oferece as respostas com o valor que o checklist guarda", () => {
    expect(answerChoices("ok_nok")).toEqual([{ value: "nok", label: "Não OK" }, { value: "ok", label: "OK" }]);
    expect(answerChoices("ok_nok_na")?.map((choice) => choice.value)).toEqual(["nok", "ok", "na"]);
  });
  it("deixa texto livre para os outros tipos", () => {
    expect(answerChoices("text")).toBeUndefined();
    expect(answerChoices(undefined)).toBeUndefined();
  });
});
