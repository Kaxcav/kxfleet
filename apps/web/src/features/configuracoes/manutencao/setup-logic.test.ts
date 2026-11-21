import { describe, expect, it } from "vitest";
import { OpsHttpError } from "../../../lib/ops-api";
import type { ApprovalLevel, SetupCategory } from "../../../lib/ops/setup-api";
import {
  addLevel, changeExecutorMode, draftFromCategory, EMPTY_RULE, isHexColor, MAX_APPROVAL_LEVELS, moneyToText, normalizeHex,
  normalizeLevels, parseMoney, removeLevel, ruleErrorText, ruleInputFromDraft, toggleAssetField, validateApprovalLevels, validateRuleDraft,
} from "./setup-logic";

const level = (n: number, limit: number | null = null): ApprovalLevel => ({
  level: n, direct_limit: limit, contacts: [{ name: "Ana", email: "ana@x.com", whatsapp: "", notify: true }],
});

describe("cores", () => {
  it("só aceita #RRGGBB", () => {
    expect(isHexColor("#dc3545")).toBe(true); // color-literal-ok: cor de dado de teste
    expect(isHexColor("#DC3545 ")).toBe(true); // color-literal-ok: cor de dado de teste
    expect(isHexColor("dc3545")).toBe(false);
    expect(isHexColor("#fff")).toBe(false); // color-literal-ok: cor de dado de teste
    expect(isHexColor("red")).toBe(false);
  });
  it("normaliza com o # e em minúsculas", () => {
    expect(normalizeHex("DC3545")).toBe("#dc3545"); // color-literal-ok: cor de dado de teste
    expect(normalizeHex("#ABCDEF")).toBe("#abcdef"); // color-literal-ok: cor de dado de teste
    expect(normalizeHex("azul")).toBe("azul");
  });
});

describe("regra da categoria", () => {
  const category: SetupCategory = {
    id: "1", name: "Motor", color: "#dc3545", active: true, position: 0, in_use: 0, // color-literal-ok: cor de dado de teste
    rule: {
      part_list_type: "cavalo", executor_mode: "group", first_accept: true, detail_owner_type: "executor", responsible: null,
      executors: [{ id: "u1", name: "Bruno" }, { id: "u2", name: "Carla" }],
    },
  };
  it("sem regra própria o rascunho vem desligado", () => {
    expect(draftFromCategory({ ...category, rule: null })).toEqual(EMPTY_RULE);
  });
  it("carrega a regra existente", () => {
    const draft = draftFromCategory(category);
    expect(draft).toMatchObject({ enabled: true, executorMode: "group", executorIds: ["u1", "u2"], firstAccept: true, detailOwnerType: "executor", partListType: "cavalo" });
  });
  it("pede executor conforme o modo", () => {
    const base = { ...EMPTY_RULE, enabled: true };
    expect(validateRuleDraft({ ...base, executorMode: "specific" })).toBe("Selecione o executor.");
    expect(validateRuleDraft({ ...base, executorMode: "specific", executorIds: ["a", "b"] })).toBe("Selecione o executor.");
    expect(validateRuleDraft({ ...base, executorMode: "group" })).toBe("Selecione os executores.");
    expect(validateRuleDraft({ ...base, executorMode: "group", executorIds: ["a"] })).toBeNull();
    expect(validateRuleDraft({ ...base, executorMode: "trigger" })).toBeNull();
    expect(validateRuleDraft({ ...EMPTY_RULE, executorMode: "specific" })).toBeNull();
  });
  it("o corpo enviado limpa o que não vale para o modo", () => {
    const draft = { ...EMPTY_RULE, enabled: true, executorMode: "trigger" as const, executorIds: ["a"], firstAccept: true, responsibleId: "r", detailOwnerType: "executor" as const };
    expect(ruleInputFromDraft(draft)).toMatchObject({ executor_user_ids: [], first_accept: false, responsible_id: "" });
    const group = { ...EMPTY_RULE, enabled: true, executorMode: "group" as const, executorIds: ["a", "b"], firstAccept: true, responsibleId: "r" };
    expect(ruleInputFromDraft(group)).toMatchObject({ executor_user_ids: ["a", "b"], first_accept: true, responsible_id: "r" });
    expect(ruleInputFromDraft({ ...group, enabled: false }).enabled).toBe(false);
  });
  it("trocar o modo mantém só o que cabe", () => {
    const group = { ...EMPTY_RULE, enabled: true, executorMode: "group" as const, executorIds: ["a", "b"], firstAccept: true };
    expect(changeExecutorMode(group, "specific")).toMatchObject({ executorIds: ["a"], firstAccept: false });
    expect(changeExecutorMode(group, "trigger")).toMatchObject({ executorIds: [], firstAccept: false });
  });
});

describe("níveis de aprovação", () => {
  it("renumera e zera a aprovação direta do último", () => {
    const out = normalizeLevels([level(5, 100), level(9, 200)]);
    expect(out.map((l) => l.level)).toEqual([1, 2]);
    expect(out[0]?.direct_limit).toBe(100);
    expect(out[1]?.direct_limit).toBeNull();
  });
  it("acrescenta até 6 níveis", () => {
    let levels: ApprovalLevel[] = [];
    for (let i = 0; i < 10; i += 1) levels = addLevel(levels);
    expect(levels).toHaveLength(MAX_APPROVAL_LEVELS);
    expect(levels[0]?.contacts).toHaveLength(1);
  });
  it("remover o último deixa o novo último sem limite", () => {
    const out = removeLevel([level(1, 100), level(2, 200), level(3)], 2);
    expect(out).toHaveLength(2);
    expect(out[1]?.direct_limit).toBeNull();
  });
  it("valida contatos", () => {
    expect(validateApprovalLevels([{ ...level(1), contacts: [] }])).toBe("Nível 1: adicione ao menos um contato.");
    expect(validateApprovalLevels([{ ...level(1), contacts: [{ name: " ", email: "", whatsapp: "", notify: false }] }])).toBe("Nível 1: informe o nome de cada contato.");
    expect(validateApprovalLevels([{ ...level(2), contacts: [{ name: "Zé", email: "", whatsapp: "", notify: true }] }])).toBe("Nível 2: para notificar Zé, informe o e-mail ou o WhatsApp.");
    expect(validateApprovalLevels([level(1)])).toBeNull();
  });
  it("lê valores em reais", () => {
    expect(parseMoney("1.500,50")).toBe(1500.5);
    expect(parseMoney("R$ 2000")).toBe(2000);
    expect(parseMoney("1500.5")).toBe(1500.5);
    expect(parseMoney("")).toBeNull();
    expect(parseMoney("0")).toBeNaN();
    expect(parseMoney("abc")).toBeNaN();
    expect(moneyToText(1500.5)).toBe("1.500,50");
    expect(moneyToText(null)).toBe("");
  });
});

describe("informações do ativo", () => {
  it("no máximo duas", () => {
    expect(toggleAssetField([], "plate", 2)).toEqual({ selected: ["plate"], blocked: false });
    expect(toggleAssetField(["plate", "model"], "brand", 2)).toEqual({ selected: ["plate", "model"], blocked: true });
    expect(toggleAssetField(["plate", "model"], "plate", 2)).toEqual({ selected: ["model"], blocked: false });
  });
});

describe("erros", () => {
  it("usa a frase do servidor só em erro de regra", () => {
    expect(ruleErrorText(new OpsHttpError("Já existe uma categoria com esse nome.", 400))).toBe("Já existe uma categoria com esse nome.");
    expect(ruleErrorText(new OpsHttpError("Seu perfil não permite esta ação", 403))).toBeNull();
    expect(ruleErrorText(new Error("x"))).toBeNull();
  });
});
