import { describe, expect, it } from "vitest";
import {
  firstStep, flowEntries, nextStep, normalizeStepForMode, presentationMode, previewRows, previousStep, progressPercent,
  sectionFlows, stepAfterPreviewEdit, unsupportedItems, UNANSWERED_TEXT,
} from "./flow";
import { pathAnswersOf } from "./path";
import { answer, item, options, schemaOf, text } from "./test-helpers";
import type { FillFile, FormSchema } from "./types";

const schema = schemaOf([
  item({ code: "intro", type: "intro" }),
  item({ code: "freio", type: "single_choice", options: [
    { code: "sim", label: "Sim", attention: false, next_item_code: "fim" },
    { code: "nao", label: "Não", attention: true },
  ] }),
  item({ code: "obs", type: "text" }),
  item({ code: "fim", type: "number" }),
  item({ code: "bloco", type: "os_category", config: { use_as_block: true, fixed_category_code: "x" } }),
  item({ code: "estranho", type: "preview_futuro" as never }),
]);

describe("fluxo uma questão por tela", () => {
  it("só entram as telas do caminho (sem categoria em bloco nem tipo desconhecido)", () => {
    expect(flowEntries(schema, {}).map((entry) => entry.item.code)).toEqual(["intro", "freio", "obs", "fim"]);
  });

  it("o salto da opção pula questões e a tela final é sempre a última", () => {
    const path = pathAnswersOf({ freio: options("sim") });
    expect(nextStep(schema, path, false, { kind: "item", code: "freio" })).toEqual({ kind: "item", code: "fim" });
    expect(nextStep(schema, path, false, { kind: "item", code: "fim" })).toEqual({ kind: "final" });
  });

  it("com assinatura final ela vem antes da tela final", () => {
    const path = pathAnswersOf({});
    expect(nextStep(schema, path, true, { kind: "item", code: "fim" })).toEqual({ kind: "signature" });
    expect(nextStep(schema, path, true, { kind: "signature" })).toEqual({ kind: "final" });
  });

  it("Anterior volta pelo caminho percorrido e some na primeira tela", () => {
    const path = pathAnswersOf({ freio: options("sim") });
    expect(previousStep(schema, path, false, { kind: "item", code: "fim" })).toEqual({ kind: "item", code: "freio" });
    expect(previousStep(schema, path, false, { kind: "final" })).toEqual({ kind: "item", code: "fim" });
    expect(previousStep(schema, path, false, firstStep(schema, path, false))).toBeUndefined();
  });

  it("progresso: round((posição + 1) × 100 / (itens + tela final)); a final fecha em 100%", () => {
    // 6 itens achatados + 1 tela final = 7
    expect(progressPercent(schema, { kind: "item", code: "intro" }, false)).toBe(Math.round(100 / 7));
    expect(progressPercent(schema, { kind: "item", code: "obs" }, false)).toBe(Math.round(300 / 7));
    expect(progressPercent(schema, { kind: "final" }, false)).toBe(100);
    expect(progressPercent(schema, { kind: "item", code: "nao_existe" }, false)).toBe(0);
  });

  it("editar pela pré-visualização volta a ela se continua no caminho, senão segue em frente", () => {
    const keeps = pathAnswersOf({ freio: options("nao") });
    expect(stepAfterPreviewEdit(schema, keeps, false, "freio", "fim")).toEqual({ kind: "item", code: "fim" });
    const jumps = pathAnswersOf({ freio: options("sim") });
    expect(stepAfterPreviewEdit(schema, jumps, false, "freio", "obs")).toEqual({ kind: "item", code: "fim" });
  });

  it("avisa as questões que a tela não consegue apresentar", () => {
    expect(unsupportedItems(schema, {}).map((entry) => entry.code)).toEqual(["estranho"]);
  });
});

describe("pré-visualização", () => {
  const preview = schemaOf([
    item({ code: "a", type: "text", label: "Nome" }),
    item({ code: "b", type: "ok_nok", label: "Freio", required: false }),
    item({ code: "c", type: "photo", label: "Foto" }),
    item({ code: "p", type: "preview" }),
  ]);
  const files: FillFile[] = [{ id: "1", itemCode: "c", name: "a.jpg", contentType: "image/jpeg", bytes: 10, status: "done", progress: 100 }];

  it("numera as questões até a própria pré-visualização e mostra o resumo ou `Questão não respondida`", () => {
    const rows = previewRows(preview, { a: text("Maria"), b: answer({ answer: "nok" }) }, files, "p");
    expect(rows.map((row) => [row.number, row.title, row.summary.text])).toEqual([
      ["01.", "Nome", "Maria"], ["02.", "Freio", "Não OK"], ["03.", "Foto", "1 foto"],
    ]);
    expect(rows[1]?.required).toBe(false);
    const empty = previewRows(preview, {}, [], "p");
    expect(empty.every((row) => !row.summary.answered)).toBe(true);
    expect(UNANSWERED_TEXT).toBe("Questão não respondida");
  });
});

describe("fluxo por seções", () => {
  const sectioned: FormSchema = {
    sections: [
      {
        code: "cabine",
        label: "Cabine",
        items: [
          item({
            code: "usa_carreta",
            type: "single_choice",
            options: [
              { code: "sim", label: "Sim", attention: false },
              { code: "nao", label: "Não", attention: false, next_item_code: "obs_final" },
            ],
          }),
          item({ code: "painel", type: "ok_nok" }),
        ],
      },
      {
        code: "carreta",
        label: "Carreta",
        items: [item({ code: "engate", type: "ok_nok" })],
      },
      {
        code: "fechamento",
        label: "Fechamento",
        items: [item({ code: "obs_final", type: "text" })],
      },
    ],
    settings: { presentation: "sections" },
  };

  it("usa 'sections' por padrão e respeita 'one_per_screen' quando configurado", () => {
    expect(presentationMode(sectioned)).toBe("sections");
    expect(presentationMode({ sections: [] })).toBe("sections");
    expect(presentationMode({ sections: [], settings: { presentation: "one_per_screen" } })).toBe("one_per_screen");
  });

  it("agrupa todas as questões da seção e pula seções fora do caminho condicional", () => {
    expect(sectionFlows(sectioned, {}).map((entry) => [entry.section.code, entry.items.map((i) => i.code)])).toEqual([
      ["cabine", ["usa_carreta", "painel"]],
      ["carreta", ["engate"]],
      ["fechamento", ["obs_final"]],
    ]);

    const jumped = pathAnswersOf({ usa_carreta: options("nao") });
    expect(sectionFlows(sectioned, jumped).map((entry) => [entry.section.code, entry.items.map((i) => i.code)])).toEqual([
      ["cabine", ["usa_carreta"]],
      ["fechamento", ["obs_final"]],
    ]);

    expect(firstStep(sectioned, jumped, false, "sections")).toEqual({ kind: "section", code: "cabine" });
    expect(nextStep(sectioned, jumped, false, { kind: "section", code: "cabine" }, "sections")).toEqual({ kind: "section", code: "fechamento" });
    expect(nextStep(sectioned, jumped, true, { kind: "section", code: "fechamento" }, "sections")).toEqual({ kind: "signature" });
    expect(previousStep(sectioned, jumped, false, { kind: "section", code: "fechamento" }, "sections")).toEqual({ kind: "section", code: "cabine" });
    expect(previousStep(sectioned, jumped, false, { kind: "section", code: "cabine" }, "sections")).toBeUndefined();
  });

  it("converte questão apontada em seção correspondente e calcula progresso por seção", () => {
    expect(normalizeStepForMode(sectioned, {}, false, { kind: "item", code: "engate" }, "sections")).toEqual({
      kind: "section",
      code: "carreta",
    });
    expect(progressPercent(sectioned, { kind: "section", code: "cabine" }, false)).toBe(25);
    expect(progressPercent(sectioned, { kind: "section", code: "carreta" }, false)).toBe(50);
    expect(progressPercent(sectioned, { kind: "section", code: "fechamento" }, false)).toBe(75);
    expect(progressPercent(sectioned, { kind: "final" }, false)).toBe(100);
  });
});
