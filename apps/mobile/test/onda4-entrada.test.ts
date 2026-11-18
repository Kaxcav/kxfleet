import { describe, expect, it, vi } from "vitest";

import { isDayEnabled, initialMonth, monthGrid, monthTitle, shiftMonth, WEEKDAY_INITIALS } from "../src/features/vistoria/calendar";
import { currencyDisplay, formatCurrency, maskCurrency, parseCurrency } from "../src/features/vistoria/currency";
import { composeDateTime, splitDateTime } from "../src/features/vistoria/datetime";
import { deriveAnswer, isBlankAnswer, payloadJson } from "../src/features/vistoria/answers";
import {
  describedRows, formatQuantity, freeObjectBlank, PART_ZERO_MESSAGE, parseQuantity, readOperation, readPartRows, sanitizeQuantityInput, stepQuantity,
} from "../src/features/vistoria/freeObject";
import { draftToPayload } from "../src/features/vistoria/payload";
import { filterPlates, findVehicleByPlateInput, normalizePlate, plateLabel } from "../src/features/vistoria/plates";
import { questionError } from "../src/features/vistoria/questionValidation";
import { ratingActive, ratingFormat, ratingGlyphs } from "../src/features/vistoria/ratingUi";
import { checklistsToGenerate, knownPlateVehicles } from "../src/features/vistoria/splitByPlates";
import { validateItem } from "../src/features/vistoria/validation";
import { answerKey, type DraftAnswer, type InspectionDraft, type TemplateItem, type Vehicle } from "../src/types";

vi.mock("expo-crypto", () => ({
  CryptoDigestAlgorithm: { SHA256: "SHA-256" },
  CryptoEncoding: { UTF8: "UTF8" },
  digestStringAsync: vi.fn(),
}));

const flags = { required: true, photo_required_on_nok: false, blocks_vehicle_on_nok: false };
const item = (code: string, type: TemplateItem["type"], extra: Partial<TemplateItem> = {}): TemplateItem => ({ code, label: code, type, ...flags, ...extra });
const ans = (itemCode: string, patch: Partial<DraftAnswer> = {}): DraftAnswer => ({ sectionCode: "s1", itemCode, answer: "ok", valueNumber: null, valueText: null, ...patch });
const NOW = new Date(2026, 5, 15, 10, 30);

const vehicle = (id: string, plate: string, fleet?: string): Vehicle => ({
  id, tenant_id: "t1", plate, kind: "tractor", status: "active", qr_code: `qr-${id}`, created_at: "2026-01-01T00:00:00Z", ...(fleet ? { fleet_number: fleet } : {}),
} as Vehicle);

describe("select_plate: filtro de placas", () => {
  const list = [vehicle("3", "XYZ9K88", "200"), vehicle("1", "ABC1D23", "10"), vehicle("2", "BCD2E34", "ABC")];

  it("busca vazia devolve todos por placa", () => {
    expect(filterPlates(list, "").map((v) => v.plate)).toEqual(["ABC1D23", "BCD2E34", "XYZ9K88"]);
    expect(filterPlates(list, "   ").length).toBe(3);
  });

  it("ignora caixa e hífen; começa-com vem antes de contém", () => {
    expect(filterPlates(list, "abc-1").map((v) => v.plate)).toEqual(["ABC1D23"]);
    // "bcd" começa a placa BCD2E34; "ABC1D23" contém "bc" mas começa por "ab"
    expect(filterPlates(list, "bc").map((v) => v.plate)).toEqual(["BCD2E34", "ABC1D23"]);
  });

  it("acha por número de frota e respeita o limite", () => {
    expect(filterPlates(list, "200").map((v) => v.plate)).toEqual(["XYZ9K88"]);
    expect(filterPlates(list, "", 2).length).toBe(2);
    expect(filterPlates(list, "zzz")).toEqual([]);
  });

  it("não altera a lista de entrada e rotula placa e frota", () => {
    const copy = [...list];
    filterPlates(list, "");
    expect(list).toEqual(copy);
    expect(plateLabel(list[1] as Vehicle)).toBe("ABC1D23 · Frota 10");
    expect(plateLabel(vehicle("9", "AAA0A00"))).toBe("AAA0A00");
  });

  it("encontra a placa exata digitada de qualquer jeito", () => {
    expect(normalizePlate(" abc-1d23 ")).toBe("ABC1D23");
    expect(findVehicleByPlateInput(list, "abc-1d23")?.id).toBe("1");
    expect(findVehicleByPlateInput(list, "ABC")).toBeUndefined();
    expect(findVehicleByPlateInput(list, "")).toBeUndefined();
  });
});

describe("part_items: linhas, quantidade e validação", () => {
  const part = item("pecas", "part_items");

  it("formata e interpreta quantidade (vírgula, até 3 casas)", () => {
    expect(formatQuantity(1)).toBe("1");
    expect(formatQuantity(1.5)).toBe("1,5");
    expect(formatQuantity(0.125)).toBe("0,125");
    expect(formatQuantity(0.1 + 0.2)).toBe("0,3");
    expect(sanitizeQuantityInput("1.5")).toBe("1,5");
    expect(sanitizeQuantityInput("1,2345")).toBe("1,234");
    expect(sanitizeQuantityInput("a1,2,3b")).toBe("1,23");
    expect(parseQuantity("")).toBe(0);
    expect(parseQuantity(",")).toBe(0);
    expect(parseQuantity("2,5")).toBe(2.5);
    expect(parseQuantity("1,"))
      .toBe(1);
  });

  it("botões + e - não passam de 0 nem acumulam erro de ponto flutuante", () => {
    expect(stepQuantity(1, 1)).toBe(2);
    expect(stepQuantity(0, -1)).toBe(0);
    expect(stepQuantity(0.5, -1)).toBe(0);
    expect(stepQuantity(0.1 + 0.2, 1)).toBe(1.3);
  });

  it("rascunho antigo {text} vira uma linha com quantidade 1", () => {
    expect(readPartRows(ans("pecas", { valueJson: { text: "  Filtro de óleo " } }))).toEqual([{ description: "Filtro de óleo", quantity: 1 }]);
    expect(readPartRows(ans("pecas", { valueJson: { text: "   " } }))).toEqual([]);
    expect(readPartRows(undefined)).toEqual([]);
    expect(isBlankAnswer(part, ans("pecas", { valueJson: { text: "Filtro" } }))).toBe(false);
    // sem editar, o payload do rascunho antigo segue {"text"}; editado no editor novo vira {"items"}
    expect(payloadJson(part, ans("pecas", { valueJson: { text: "Filtro" } }))).toEqual({ text: "Filtro" });
  });

  it("só linhas com descrição entram; linhas em branco não contam", () => {
    const answer = ans("pecas", { valueJson: { items: [{ description: " Pastilha ", quantity: 2 }, { description: "", quantity: 1 }, { description: "  ", quantity: 0 }] } });
    expect(describedRows(readPartRows(answer))).toEqual([{ description: "Pastilha", quantity: 2 }]);
    expect(payloadJson(part, answer)).toEqual({ items: [{ description: "Pastilha", quantity: 2 }] });
    expect(freeObjectBlank(part, ans("pecas", { valueJson: { items: [{ description: "", quantity: 1 }] } }))).toBe(true);
  });

  it("quantidade 0 em linha preenchida usa a mensagem exata; linha vazia com 0 passa", () => {
    expect(PART_ZERO_MESSAGE).toBe("Quantidade 0 não são aceitos.\nInforme a quantidade ou remova os itens não desejados.");
    const zero = ans("pecas", { valueJson: { items: [{ description: "Filtro", quantity: 0 }] } });
    expect(validateItem(part, zero, [], NOW)).toBe(PART_ZERO_MESSAGE);
    expect(questionError(part, zero, [], NOW)).toBe(PART_ZERO_MESSAGE);
    const emptyZero = ans("pecas", { valueJson: { items: [{ description: "Filtro", quantity: 1 }, { description: "", quantity: 0 }] } });
    expect(validateItem(part, emptyZero, [], NOW)).toBeUndefined();
  });

  it("obrigatório exige pelo menos uma linha preenchida; opcional passa em branco", () => {
    const blank = ans("pecas", { valueJson: { items: [{ description: "", quantity: 1 }] } });
    expect(questionError(part, blank, [], NOW)).toBe("Questão obrigatória, responda para continuar.");
    expect(questionError(part, undefined, [], NOW)).toBe("Questão obrigatória, responda para continuar.");
    expect(validateItem(part, blank, [], NOW)).toContain("Responda");
    expect(questionError(item("pecas", "part_items", { required: false }), blank, [], NOW)).toBeUndefined();
    expect(questionError(part, ans("pecas", { valueJson: { items: [{ description: "Filtro", quantity: 1 }] } }), [], NOW)).toBeUndefined();
  });

  it("resposta derivada continua ok", () => {
    expect(deriveAnswer(part, ans("pecas"))).toBe("ok");
  });
});

describe("change_operation", () => {
  const op = item("op", "change_operation");

  it("grava {operation, checklist} e aceita rascunho antigo {text}", () => {
    expect(payloadJson(op, ans("op", { valueJson: { operation: " Troca ", checklist: " Pré-viagem " } }))).toEqual({ operation: "Troca", checklist: "Pré-viagem" });
    expect(readOperation(ans("op", { valueJson: { text: "Troca antiga" } }))).toEqual({ operation: "Troca antiga", checklist: "" });
    expect(payloadJson(op, ans("op", { valueJson: { text: "Troca antiga" } }))).toEqual({ text: "Troca antiga" });
  });

  it("em branco só quando os dois campos estão vazios", () => {
    expect(freeObjectBlank(op, ans("op", { valueJson: { operation: "", checklist: " " } }))).toBe(true);
    expect(freeObjectBlank(op, ans("op", { valueJson: { operation: "X", checklist: "" } }))).toBe(false);
    expect(questionError(op, ans("op", { valueJson: { operation: "", checklist: "" } }), [], NOW)).toBe("Questão obrigatória, responda para continuar.");
    expect(questionError(op, ans("op", { valueJson: { operation: "X", checklist: "Y" } }), [], NOW)).toBeUndefined();
  });
});

describe("split_by_plates", () => {
  const known = [vehicle("v1", "ABC1D23"), vehicle("v2", "BCD2E34"), vehicle("v3", "XYZ9K88")];
  const items = [
    item("p1", "select_plate", { next_item_code: "p3" }),
    item("p2", "select_plate"),
    item("p3", "select_plate"),
    item("txt", "text"),
  ];
  let counter = 0;
  const newId = () => `new-${++counter}`;

  function draft(plates: Record<string, string>, settings: { split_by_plates?: boolean } | null = { split_by_plates: true }): InspectionDraft {
    const answers = Object.entries(plates).map(([code, valueText]) => ans(code, { valueText }));
    return {
      id: "orig",
      templateVersionId: "tv",
      templateName: "T",
      schema: { sections: [{ code: "s1", label: "S1", items }], ...(settings ? { settings } : {}) } as InspectionDraft["schema"],
      vehicles: [known[2] as Vehicle],
      startedAt: "2026-01-01T00:00:00Z",
      completedAt: "2026-01-01T01:00:00Z",
      odometerKm: 10,
      answers: Object.fromEntries(answers.map((a) => [answerKey(a.sectionCode, a.itemCode), a])),
      photos: [{ id: "ph1", itemCode: "txt", uri: "file:///a.jpg", bytes: 5, sha256: "h", contentType: "image/jpeg", takenAt: "2026-01-01T00:30:00Z" }],
      signature: { id: "sig1", uri: "data:image/png;base64,AA==", bytes: 1, sha256: "s", contentType: "image/png" },
      status: "completed",
      updatedAt: "2026-01-01T01:00:00Z",
    };
  }

  it("sem a opção, o payload e a lista não mudam", () => {
    const d = draft({ p1: "ABC1D23", p3: "BCD2E34" }, null);
    expect(checklistsToGenerate(d, known, newId)).toEqual([d]);
    expect(checklistsToGenerate(draft({ p1: "ABC1D23", p3: "BCD2E34" }, { split_by_plates: false }), known, newId)).toHaveLength(1);
  });

  it("zero ou uma placa conhecida devolve só o original", () => {
    const none = draft({});
    expect(checklistsToGenerate(none, known, newId)).toEqual([none]);
    const one = draft({ p1: "ABC1D23" });
    expect(checklistsToGenerate(one, known, newId)).toEqual([one]);
    const unknown = draft({ p1: "ABC1D23", p3: "QQQ0Q00" });
    expect(checklistsToGenerate(unknown, known, newId)).toEqual([unknown]);
  });

  it("placa repetida conta uma vez (mesmo com hífen/caixa)", () => {
    const d = draft({ p1: "ABC1D23", p3: "abc-1d23" });
    expect(checklistsToGenerate(d, known, newId)).toEqual([d]);
    expect(knownPlateVehicles(d, known).map((v) => v.id)).toEqual(["v1"]);
  });

  it("item fora do caminho não conta (p2 é pulado por p1)", () => {
    const d = draft({ p1: "ABC1D23", p2: "BCD2E34" });
    expect(knownPlateVehicles(d, known).map((v) => v.id)).toEqual(["v1"]);
    expect(checklistsToGenerate(d, known, newId)).toHaveLength(1);
  });

  it("N placas conhecidas geram N checklists com as mesmas respostas", () => {
    counter = 0;
    const d = draft({ p1: "abc1d23", p3: "BCD2E34" });
    const out = checklistsToGenerate(d, known, newId);
    expect(out.map((c) => c.vehicles.map((v) => v.id))).toEqual([["v1"], ["v2"]]);
    expect(out.map((c) => c.id)).toEqual(["orig", "new-1"]);
    expect(new Set(out.map((c) => c.id)).size).toBe(2);
    for (const c of out) expect(c.answers).toEqual(d.answers);
    // mesma mídia local, ids próprios para a fila de upload
    expect(out[1]?.photos[0]?.uri).toBe("file:///a.jpg");
    expect(out[1]?.photos[0]?.id).not.toBe("ph1");
    expect(out[1]?.signature?.uri).toBe(d.signature?.uri);
    expect(out[1]?.signature?.id).not.toBe("sig1");
    expect(out[0]?.photos[0]?.id).toBe("ph1");
    // cada um vira um payload com o veículo primário da placa
    const payloads = out.map((c) => draftToPayload(c));
    expect(payloads.map((p) => p.vehicles)).toEqual([[{ vehicle_id: "v1", role: "primary" }], [{ vehicle_id: "v2", role: "primary" }]]);
    expect(payloads.map((p) => p.client_id)).toEqual(["orig", "new-1"]);
  });

  it("o rascunho original não é alterado e acopladas continuam acopladas", () => {
    const d = { ...draft({ p1: "ABC1D23", p3: "BCD2E34" }), vehicles: [known[2] as Vehicle, vehicle("tr", "TRL1A11")] };
    const copy = structuredClone(d);
    const out = checklistsToGenerate(d, known, newId);
    expect(d).toEqual(copy);
    expect(out[1]?.vehicles.map((v) => v.id)).toEqual(["v2", "tr"]);
  });
});

describe("calendário: grade e dias habilitados", () => {
  it("iniciais S T Q Q S S D e títulos pt-BR", () => {
    expect(WEEKDAY_INITIALS.join(" ")).toBe("S T Q Q S S D");
    expect(monthTitle(2026, 11)).toBe("Novembro 2026");
  });

  it("grade começa na segunda e completa com dias vizinhos", () => {
    // 1/11/2026 é domingo: 6 células antes (seg 26/10 ... sáb 31/10), 6 semanas
    const weeks = monthGrid(2026, 11);
    expect(weeks[0]?.[0]?.iso).toBe("2026-10-26");
    expect(weeks[0]?.[6]).toEqual({ iso: "2026-11-01", day: 1, inMonth: true });
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks.flat().filter((c) => c.inMonth).length).toBe(30);
    expect(weeks.at(-1)?.at(-1)?.iso).toBe("2026-12-06");
  });

  it("fevereiro de 2027 (28 dias, começa na segunda) tem 4 semanas exatas", () => {
    const weeks = monthGrid(2027, 2);
    expect(weeks).toHaveLength(4);
    expect(weeks[0]?.[0]).toEqual({ iso: "2027-02-01", day: 1, inMonth: true });
    expect(weeks[3]?.[6]?.iso).toBe("2027-02-28");
  });

  it("ano bissexto e virada de ano", () => {
    expect(monthGrid(2028, 2).flat().filter((c) => c.inMonth).length).toBe(29);
    expect(shiftMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
    expect(shiftMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 });
    expect(shiftMonth(2026, 3, 12)).toEqual({ year: 2027, month: 3 });
  });

  it("block_past_date: hoje passa, ontem não; limit_days: até hoje + N", () => {
    expect(isDayEnabled("2026-06-14", { block_past_date: true }, NOW)).toBe(false);
    expect(isDayEnabled("2026-06-15", { block_past_date: true }, NOW)).toBe(true);
    expect(isDayEnabled("2026-06-20", { limit_days: 5 }, NOW)).toBe(true);
    expect(isDayEnabled("2026-06-21", { limit_days: 5 }, NOW)).toBe(false);
    expect(isDayEnabled("2020-01-01", undefined, NOW)).toBe(true);
    expect(isDayEnabled("2026-06-14", { block_past_date: true, limit_days: 5 }, NOW)).toBe(false);
  });

  it("mês inicial: o da data escolhida, senão o de hoje", () => {
    expect(initialMonth("2025-03-09", NOW)).toEqual({ year: 2025, month: 3 });
    expect(initialMonth(undefined, NOW)).toEqual({ year: 2026, month: 6 });
    expect(initialMonth("2025-02-30", NOW)).toEqual({ year: 2026, month: 6 });
  });
});

describe("data e hora: campos separados", () => {
  it("compõe valor completo em RFC 3339 e separa de volta", () => {
    const value = composeDateTime("15/06/2026", "10:30");
    expect(value).toMatch(/^2026-06-15T10:30:00(Z|[+-]\d{2}:\d{2})$/);
    expect(splitDateTime(value)).toEqual({ date: "15/06/2026", time: "10:30" });
  });

  it("entrada parcial não perde nem a data nem a hora", () => {
    expect(composeDateTime("15/06", "")).toBe("15/06");
    const partial = composeDateTime("15/06", "10");
    expect(splitDateTime(partial)).toEqual({ date: "15/06", time: "10" });
    expect(splitDateTime(composeDateTime("15/06/2026", "1"))).toEqual({ date: "15/06/2026", time: "1" });
    expect(splitDateTime("")).toEqual({ date: "", time: "" });
  });

  it("máscara é aplicada em cada campo", () => {
    expect(splitDateTime(composeDateTime("15062026", "1030")).date).toBe("15/06/2026");
  });
});

describe("moeda: máscara R$ 1.234,56", () => {
  it("vazio e sem dígitos ficam vazios", () => {
    expect(maskCurrency("")).toBe("");
    expect(maskCurrency("abc")).toBe("");
    expect(maskCurrency("R$ ")).toBe("");
    expect(parseCurrency("")).toBeNull();
  });

  it("só centavos e milhar", () => {
    expect(maskCurrency("5")).toBe("R$ 0,05");
    expect(maskCurrency("50")).toBe("R$ 0,50");
    expect(maskCurrency("123")).toBe("R$ 1,23");
    expect(maskCurrency("123456")).toBe("R$ 1.234,56");
    expect(maskCurrency("123456789")).toBe("R$ 1.234.567,89");
  });

  it("digitar um dígito a mais sobre a máscara e apagar", () => {
    expect(maskCurrency("R$ 0,057")).toBe("R$ 0,57");
    expect(maskCurrency("R$ 1.234,567")).toBe("R$ 12.345,67");
    expect(maskCurrency("R$ 12.345,6")).toBe("R$ 1.234,56");
    expect(maskCurrency("R$ 0,0")).toBe("");
    expect(maskCurrency("0")).toBe("");
  });

  it("colar texto aproveita só os dígitos", () => {
    expect(maskCurrency("R$ 1.234,56")).toBe("R$ 1.234,56");
    expect(maskCurrency("  valor: 99,90 reais")).toBe("R$ 99,90");
    expect(maskCurrency("00012")).toBe("R$ 0,12");
    expect(maskCurrency("9".repeat(30))).toBe(maskCurrency("9".repeat(13)));
  });

  it("valor gravado continua número", () => {
    expect(parseCurrency("R$ 1.234,56")).toBe(1234.56);
    expect(parseCurrency("R$ 0,05")).toBe(0.05);
    expect(parseCurrency(maskCurrency("100"))).toBe(1);
    expect(formatCurrency(1234.56)).toBe("R$ 1.234,56");
    expect(formatCurrency(0.1 + 0.2)).toBe("R$ 0,30");
    expect(formatCurrency(Number.NaN)).toBe("");
  });

  it("exibição: máscara guardada, número antigo ou vazio", () => {
    expect(currencyDisplay("R$ 1,00", 1)).toBe("R$ 1,00");
    expect(currencyDisplay("12,5", 12.5)).toBe("R$ 12,50");
    expect(currencyDisplay(undefined, 7)).toBe("R$ 7,00");
    expect(currencyDisplay("", null)).toBe("");
    expect(currencyDisplay(undefined, null)).toBe("");
  });
});

describe("avaliação: formatos", () => {
  it("5 botões por formato; formato desconhecido cai em estrelas", () => {
    for (const format of ["stars", "heart", "thumbs_up", "emoji", "numeric_scale"]) expect(ratingGlyphs(ratingFormat(format))).toHaveLength(5);
    expect(ratingFormat(undefined)).toBe("stars");
    expect(ratingFormat("toString")).toBe("stars");
    expect(ratingGlyphs("numeric_scale").join("")).toBe("12345");
  });

  it("estrelas, corações e gostei enchem até a nota; emoji e números marcam só um", () => {
    expect([1, 2, 3, 4, 5].map((v) => ratingActive("stars", v, 3))).toEqual([true, true, true, false, false]);
    expect([1, 2, 3, 4, 5].map((v) => ratingActive("thumbs_up", v, 2))).toEqual([true, true, false, false, false]);
    expect([1, 2, 3, 4, 5].map((v) => ratingActive("emoji", v, 3))).toEqual([false, false, true, false, false]);
    expect([1, 2, 3, 4, 5].map((v) => ratingActive("numeric_scale", v, 0))).toEqual([false, false, false, false, false]);
  });
});
