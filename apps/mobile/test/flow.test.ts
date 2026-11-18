import { describe, expect, it } from "vitest";

import fixtures from "../../../packages/contracts/fixtures/reachable-cases.json";
import { autoAdvances, AUTO_ADVANCE_DELAY_MS, choiceAnswer, filterOptions, toggleSingle, twoButtonLayout } from "../src/features/vistoria/choiceUi";
import { fillRoute } from "../src/features/vistoria/entry";
import {
  answerSummary, firstStep, flowCodes, isFirstStep, nextStep, previewRows, previousStep, progressPercent, stepAfterPreviewEdit,
  type FlowStep,
} from "../src/features/vistoria/flow";
import { isOnePerScreen } from "../src/features/vistoria/itemTypes";
import { draftPathAnswers, reachableItems } from "../src/features/vistoria/path";
import { answerKey, type DraftAnswer, type InspectionDraft, type TemplateItem, type TemplateSchema } from "../src/types";

const schemas = fixtures.schemas as unknown as Record<string, TemplateSchema>;
const flags = { required: true, photo_required_on_nok: false, blocks_vehicle_on_nok: false };
const item = (code: string, type: TemplateItem["type"], extra: Partial<TemplateItem> = {}): TemplateItem => ({ code, label: code, type, ...flags, ...extra });
const at = (code: string): FlowStep => ({ kind: "item", code });
const FINAL: FlowStep = { kind: "final" };

describe("navegação do fluxo por questão (fixtures compartilhadas)", () => {
  // O caminho do fluxo é o caminho alcançável sem os itens que não viram tela (bloco de categoria etc.);
  // nos schemas das fixtures todo item vira tela, então tem que coincidir com `expect` de cada caso.
  for (const testCase of fixtures.cases) {
    it(`caminho e passos: ${testCase.name}`, () => {
      const schema = schemas[testCase.schema];
      if (!schema) throw new Error("schema ausente");
      const codes = flowCodes(schema, testCase.answers);
      expect(codes).toEqual(reachableItems(schema, testCase.answers));
      expect(codes).toEqual(testCase.expect);

      // Próximo percorre o caminho e termina na tela final.
      let step: FlowStep = firstStep(schema, testCase.answers);
      const walked: string[] = [];
      while (step.kind === "item") {
        walked.push(step.code);
        step = nextStep(schema, testCase.answers, step.code);
      }
      expect(walked).toEqual(testCase.expect);
      expect(step).toEqual(FINAL);

      // Anterior desfaz exatamente o caminho, de trás para frente, e some na primeira.
      let back: FlowStep | undefined = FINAL;
      const rewound: string[] = [];
      while (back) {
        back = previousStep(schema, testCase.answers, back);
        if (back?.kind === "item") rewound.unshift(back.code);
      }
      expect(rewound).toEqual(testCase.expect);
    });
  }

  it("com salto: o próximo pula os itens fora do caminho e o anterior volta pelo caminho percorrido", () => {
    const branch = schemas.branch as TemplateSchema;
    const answers = { freio: ["sim"] };
    expect(nextStep(branch, answers, "freio")).toEqual(at("horimetro"));
    expect(previousStep(branch, answers, at("horimetro"))).toEqual(at("freio"));
    const nao = { freio: ["nao"] };
    expect(nextStep(branch, nao, "freio")).toEqual(at("foto"));
    expect(previousStep(branch, nao, at("horimetro"))).toEqual(at("foto"));
  });

  it("encerramento ($end): depois do item que encerra vem a tela final", () => {
    const branch = schemas.branch as TemplateSchema;
    expect(nextStep(branch, { freio: ["sim"], carga: ["lotacao"] }, "carga")).toEqual(FINAL);
  });

  it("o salto do item vence o da opção (item_wins)", () => {
    const wins = schemas.item_wins as TemplateSchema;
    expect(nextStep(wins, { q1: ["x"] }, "q1")).toEqual(at("d"));
    expect(nextStep(schemas.item_end as TemplateSchema, { c: ["segue"] }, "c")).toEqual(FINAL);
  });

  it("primeira e última", () => {
    const linear = schemas.linear as TemplateSchema;
    expect(isFirstStep(linear, {}, at("a"))).toBe(true);
    expect(isFirstStep(linear, {}, at("b"))).toBe(false);
    expect(isFirstStep(linear, {}, FINAL)).toBe(false);
    expect(previousStep(linear, {}, FINAL)).toEqual(at("c"));
    expect(nextStep(linear, {}, "c")).toEqual(FINAL);
    // Código que não está no caminho recomeça do primeiro.
    expect(nextStep(linear, {}, "inexistente")).toEqual(at("a"));
  });

  it("schema sem nenhum item no caminho vai direto à tela final", () => {
    expect(firstStep({ sections: [{ code: "s", label: "S", items: [] }] }, {})).toEqual(FINAL);
  });

  it("categoria os_category em bloco não vira tela", () => {
    const schema: TemplateSchema = { sections: [{ code: "s", label: "S", items: [
      item("a", "text"),
      item("bloco", "os_category", { config: { use_as_block: true, fixed_category_code: "x" } }),
      item("b", "text"),
    ] }] };
    expect(flowCodes(schema, {})).toEqual(["a", "b"]);
    expect(nextStep(schema, {}, "a")).toEqual(at("b"));
  });
});

describe("progresso", () => {
  it("round((posição + 1) × 100 / (total + 1)) e tela final em 100%", () => {
    const linear = schemas.linear as TemplateSchema; // a, b, c -> total 3 + final
    expect(progressPercent(linear, at("a"))).toBe(25);
    expect(progressPercent(linear, at("b"))).toBe(50);
    expect(progressPercent(linear, at("c"))).toBe(75);
    expect(progressPercent(linear, FINAL)).toBe(100);
    expect(progressPercent(linear, at("zzz"))).toBe(0);
  });

  it("conta os itens pulados na lista achatada (não só os do caminho)", () => {
    const branch = schemas.branch as TemplateSchema; // 8 itens achatados (+1 da tela final)
    // horimetro é o 5º da lista achatada: round(5 * 100 / 9) = 56, mesmo com foto e pneu pulados.
    expect(progressPercent(branch, at("horimetro"))).toBe(56);
  });
});

describe("regra dos 2 botões", () => {
  const sim = { code: "sim", label: "Sim", attention: false };
  const nao = { code: "nao", label: "Não", attention: true };

  it("a opção de atenção fica à esquerda, em aviso (Não à esquerda, Sim à direita)", () => {
    for (const options of [[sim, nao], [nao, sim]]) {
      const layout = twoButtonLayout(item("q", "single_choice", { options }));
      expect(layout?.left.code).toBe("nao");
      expect(layout?.right.code).toBe("sim");
      expect(layout?.leftIsWarning).toBe(true);
    }
  });

  it("sem opção de atenção, a SEGUNDA fica à esquerda", () => {
    const a = { code: "a", label: "A", attention: false };
    const b = { code: "b", label: "B", attention: false };
    const layout = twoButtonLayout(item("q", "single_choice", { options: [a, b] }));
    expect(layout?.left.code).toBe("b");
    expect(layout?.right.code).toBe("a");
    expect(layout?.leftIsWarning).toBe(false);
  });

  it("só single_choice com exatamente 2 opções", () => {
    const c = { code: "c", label: "C", attention: false };
    expect(twoButtonLayout(item("q", "single_choice", { options: [sim, nao, c] }))).toBeUndefined();
    expect(twoButtonLayout(item("q", "single_choice", { options: [sim] }))).toBeUndefined();
    expect(twoButtonLayout(item("q", "dropdown", { options: [sim, nao] }))).toBeUndefined();
    expect(twoButtonLayout(item("q", "multiple_choice", { options: [sim, nao] }))).toBeUndefined();
  });
});

describe("auto-avanço (decisão pura)", () => {
  const opts = (n: number) => Array.from({ length: n }, (_, index) => ({ code: `o${index}`, label: `O${index}`, attention: false }));

  it("single_choice de até 2 opções avança; com 3 ou mais, não", () => {
    expect(autoAdvances(item("q", "single_choice", { options: opts(1) }))).toBe(true);
    expect(autoAdvances(item("q", "single_choice", { options: opts(2) }))).toBe(true);
    expect(autoAdvances(item("q", "single_choice", { options: opts(3) }))).toBe(false);
  });

  it("dropdown avança com qualquer nº de opções, mas não ao desmarcar", () => {
    expect(autoAdvances(item("q", "dropdown", { options: opts(12) }))).toBe(true);
    expect(autoAdvances(item("q", "dropdown", { options: opts(12) }), false)).toBe(false);
  });

  it("multiple_choice e demais tipos não avançam sozinhos", () => {
    expect(autoAdvances(item("q", "multiple_choice", { options: opts(2) }))).toBe(false);
    expect(autoAdvances(item("q", "os_category", { options: opts(2) }))).toBe(false);
    expect(autoAdvances(item("q", "ok_nok"))).toBe(false);
    expect(autoAdvances(item("q", "text"))).toBe(false);
  });

  it("atraso de 100 ms", () => {
    expect(AUTO_ADVANCE_DELAY_MS).toBe(100);
  });

  it("dropdown: tocar de novo desmarca", () => {
    expect(toggleSingle([], "a")).toEqual(["a"]);
    expect(toggleSingle(["a"], "b")).toEqual(["b"]);
    expect(toggleSingle(["a"], "a")).toEqual([]);
  });

  it("Pesquisar: contém, sem diferenciar maiúsculas", () => {
    const list = [{ label: "Lotação" }, { label: "Fracionada" }, { label: "FRACO" }];
    expect(filterOptions(list, "fra").map((entry) => entry.label)).toEqual(["Fracionada", "FRACO"]);
    expect(filterOptions(list, "  LOTA ").map((entry) => entry.label)).toEqual(["Lotação"]);
    expect(filterOptions(list, "")).toHaveLength(3);
    expect(filterOptions(list, "zzz")).toHaveLength(0);
  });

  it("resposta de escolha deriva nok pela opção de atenção e guarda a observação só então", () => {
    const q = item("q", "single_choice", { options: [{ code: "sim", label: "Sim", attention: false }, { code: "nao", label: "Não", attention: true }] });
    const previous: DraftAnswer = { sectionCode: "s", itemCode: "q", answer: "nok", valueNumber: null, valueText: "riscado", valueOptions: ["nao"] };
    expect(choiceAnswer(q, "s", previous, ["nao"])).toMatchObject({ answer: "nok", valueText: "riscado", valueOptions: ["nao"] });
    expect(choiceAnswer(q, "s", previous, ["sim"])).toMatchObject({ answer: "ok", valueText: null, valueOptions: ["sim"] });
  });
});

describe("pré-visualização", () => {
  const schema: TemplateSchema = { sections: [{ code: "s", label: "S", items: [
    item("intro", "intro", { label: "Boas-vindas" }),
    item("q1", "single_choice", { label: "Freio?", options: [{ code: "sim", label: "Sim", attention: false }, { code: "nao", label: "Não", attention: true }] }),
    item("q2", "text", { label: "Obs", required: false }),
    item("q3", "photo", { label: "Foto" }),
    item("prev", "preview", { label: "Revisão" }),
    item("depois", "text", { label: "Depois" }),
  ] }] };
  const answers: Record<string, DraftAnswer> = {
    [answerKey("s", "q1")]: { sectionCode: "s", itemCode: "q1", answer: "ok", valueNumber: null, valueText: null, valueOptions: ["sim"] },
  };
  const photo = { id: "p1", itemCode: "q3", uri: "file:///a.jpg", bytes: 10, sha256: "a".repeat(64), contentType: "image/jpeg" as const, takenAt: "2026-01-01T00:00:00Z" };

  it("lista numerada das questões do caminho até a pré-visualização, com resumo e não respondida", () => {
    const rows = previewRows(schema, draftPathAnswers(answers), answers, [photo], "prev");
    expect(rows.map((row) => row.number)).toEqual(["01.", "02.", "03."]);
    expect(rows.map((row) => row.code)).toEqual(["q1", "q2", "q3"]);
    expect(rows[0]).toMatchObject({ title: "Freio?", required: true, summary: { answered: true, text: "Sim" } });
    expect(rows[1]).toMatchObject({ required: false, summary: { answered: false, text: "" } });
    expect(rows[2]?.summary).toEqual({ answered: true, text: "1 foto" });
  });

  it("resumo por tipo", () => {
    expect(answerSummary(item("a", "attachment"), undefined, [{ ...photo, itemCode: "a" }, { ...photo, id: "p2", itemCode: "a" }])).toEqual({ answered: true, text: "2 arquivo(s)" });
    expect(answerSummary(item("a", "ok_nok"), { sectionCode: "s", itemCode: "a", answer: "nok", valueNumber: null, valueText: null }, [])).toEqual({ answered: true, text: "Não OK" });
    expect(answerSummary(item("a", "number"), { sectionCode: "s", itemCode: "a", answer: "ok", valueNumber: 12.5, valueText: null, numberInput: "12,5" }, [])).toEqual({ answered: true, text: "12,5" });
    expect(answerSummary(item("a", "text"), undefined, []).answered).toBe(false);
  });

  it("reabrir uma questão e confirmar volta à pré-visualização se ela segue no caminho", () => {
    expect(stepAfterPreviewEdit(schema, draftPathAnswers(answers), "q1", "prev")).toEqual(at("prev"));
  });

  it("se a edição tirou a pré-visualização do caminho, segue o caminho normal (respostas ficam no rascunho)", () => {
    const jumping: TemplateSchema = { sections: [{ code: "s", label: "S", items: [
      item("q1", "single_choice", { options: [{ code: "x", label: "X", attention: false, next_item_code: "$end" }, { code: "y", label: "Y", attention: false }] }),
      item("prev", "preview"),
    ] }] };
    expect(stepAfterPreviewEdit(jumping, { q1: ["y"] }, "q1", "prev")).toEqual(at("prev"));
    expect(stepAfterPreviewEdit(jumping, { q1: ["x"] }, "q1", "prev")).toEqual(FINAL);
  });
});

describe("presentation: fluxo por seções continua o padrão", () => {
  const base = (settings?: TemplateSchema["settings"]): InspectionDraft => ({
    id: "d1",
    templateVersionId: "v1",
    templateName: "T",
    schema: { sections: [{ code: "s", label: "S", items: [item("a", "text")] }], ...(settings ? { settings } : {}) },
    vehicles: [],
    startedAt: "2026-01-01T00:00:00Z",
    odometerKm: null,
    answers: {},
    photos: [],
    status: "in_progress",
    updatedAt: "2026-01-01T00:00:00Z",
  });

  it("presentation ausente, sections ou desconhecido usa as telas por seção", () => {
    for (const settings of [undefined, {}, { presentation: "sections" }, { presentation: "outra" }, { require_final_signature: false }]) {
      const draft = base(settings);
      expect(isOnePerScreen(draft.schema)).toBe(false);
      expect(fillRoute({ ...draft, sectionIndex: 2 })).toEqual({ pathname: "/vistoria/[id]/secao/[n]", params: { id: "d1", n: "2" } });
    }
  });

  it("one_per_screen abre a primeira questão, ou a última aberta se ainda no caminho", () => {
    const draft = base({ presentation: "one_per_screen" });
    expect(isOnePerScreen(draft.schema)).toBe(true);
    expect(fillRoute(draft)).toEqual({ pathname: "/vistoria/[id]/questao/[code]", params: { id: "d1", code: "a" } });
    expect(fillRoute({ ...draft, questionCode: "sumiu" })).toEqual({ pathname: "/vistoria/[id]/questao/[code]", params: { id: "d1", code: "a" } });
    const empty = { ...draft, schema: { ...draft.schema, sections: [{ code: "s", label: "S", items: [] }] } };
    expect(fillRoute(empty)).toEqual({ pathname: "/vistoria/[id]/finalizar", params: { id: "d1" } });
  });
});
