import { describe, expect, it } from "vitest";
import {
  AUTO_ADVANCE_DELAY_MS, autoAdvances, choiceAnswer, filterOptions, ratingActive, ratingFormat, toggleMultiple, toggleSingle, twoButtonLayout,
} from "./choice-ui";
import { headerError, headerPayload, responderError } from "./header";
import { item } from "./test-helpers";

const simNao = item({ code: "q", type: "single_choice", options: [{ code: "sim", label: "Sim", attention: false }, { code: "nao", label: "Não", attention: true }] });

describe("Sim/Não e escolhas", () => {
  it("opção de atenção à esquerda em cor de aviso (Não à esquerda, Sim à direita)", () => {
    const layout = twoButtonLayout(simNao);
    expect(layout?.left.label).toBe("Não");
    expect(layout?.right.label).toBe("Sim");
    expect(layout?.leftIsWarning).toBe(true);
  });
  it("sem opção de atenção, a segunda fica à esquerda; com mais de duas opções não há dois botões", () => {
    const plain = item({ code: "q", type: "single_choice", options: [{ code: "a", label: "A", attention: false }, { code: "b", label: "B", attention: false }] });
    expect(twoButtonLayout(plain)).toMatchObject({ leftIsWarning: false, left: { code: "b" } });
    expect(twoButtonLayout(item({ code: "q", type: "single_choice", options: [...(plain.options ?? []), { code: "c", label: "C", attention: false }] }))).toBeUndefined();
  });
  it("auto-avanço em 100 ms só em Sim/Não e Lista; múltipla escolha não", () => {
    expect(AUTO_ADVANCE_DELAY_MS).toBe(100);
    expect(autoAdvances(simNao)).toBe(true);
    expect(autoAdvances(item({ code: "l", type: "dropdown", options: [{ code: "a", label: "A", attention: false }] }))).toBe(true);
    expect(autoAdvances(item({ code: "l", type: "dropdown", options: [] }), false)).toBe(false);
    expect(autoAdvances(item({ code: "m", type: "multiple_choice", options: [{ code: "a", label: "A", attention: false }] }))).toBe(false);
  });
  it("Lista: tocar de novo desmarca; múltipla escolha liga e desliga na ordem do formulário", () => {
    expect(toggleSingle(["a"], "a")).toEqual([]);
    expect(toggleSingle(["a"], "b")).toEqual(["b"]);
    const options = [{ code: "a", label: "A", attention: false }, { code: "b", label: "B", attention: false }];
    expect(toggleMultiple(options, ["b"], "a")).toEqual(["a", "b"]);
    expect(toggleMultiple(options, ["a", "b"], "a")).toEqual(["b"]);
  });
  it("Pesquisar: contém, sem diferenciar maiúsculas", () => {
    const options = [{ label: "Lotação" }, { label: "Fracionada" }];
    expect(filterOptions(options, " lota ")).toEqual([{ label: "Lotação" }]);
    expect(filterOptions(options, "")).toHaveLength(2);
  });
  it("a resposta derivada é nok com opção de atenção e a observação só vale enquanto for nok", () => {
    const nok = choiceAnswer(simNao, undefined, ["nao"]);
    expect(nok.answer).toBe("nok");
    expect(nok.valueText).toBe("");
    const ok = choiceAnswer(simNao, { ...nok, valueText: "algo" }, ["sim"]);
    expect(ok).toMatchObject({ answer: "ok", valueText: null });
  });
});

describe("avaliação", () => {
  it("estrelas enchem até a nota; emoji marca só um; formato desconhecido vira estrelas", () => {
    expect(ratingActive("stars", 2, 4)).toBe(true);
    expect(ratingActive("emoji", 2, 4)).toBe(false);
    expect(ratingActive("emoji", 4, 4)).toBe(true);
    expect(ratingFormat("xyz")).toBe("stars");
  });
});

describe("cabeçalho e quem responde", () => {
  const fields = [
    { code: "turno", label: "Turno", choice_list: true, required: true, options: ["Manhã", "Noite"] },
    { code: "obra", label: "Obra", choice_list: false, required: false },
  ];
  it("obrigatório vazio e valor fora da lista", () => {
    expect(headerError(fields, {})).toEqual({ code: "turno", message: "Preencha “Turno”." });
    expect(headerError(fields, { turno: "Tarde" })?.message).toBe("Escolha uma opção válida em “Turno”.");
    expect(headerError(fields, { turno: "Noite" })).toBeUndefined();
  });
  it("só valores preenchidos vão no envio", () => {
    expect(headerPayload(fields, { turno: "Noite", obra: " " })).toEqual({ turno: "Noite" });
    expect(headerPayload([], {})).toBeUndefined();
  });
  it("nome obrigatório; e-mail e telefone opcionais, mas válidos quando informados", () => {
    expect(responderError({ name: " ", email: "", phone: "" })?.field).toBe("name");
    expect(responderError({ name: "Ana", email: "ana", phone: "" })?.field).toBe("email");
    expect(responderError({ name: "Ana", email: "ana@x.com", phone: "1".repeat(31) })?.field).toBe("phone");
    expect(responderError({ name: "Ana", email: "", phone: "" })).toBeUndefined();
  });
});
