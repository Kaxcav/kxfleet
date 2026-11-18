import { describe, expect, it } from "vitest";

import { fromInput, maskDate, maskDateTime, maskTime, toDisplay } from "../src/features/vistoria/datetime";
import { inspectionProgress, validateInspection, validateItem } from "../src/features/vistoria/validation";
import { answerKey, type DraftAnswer, type InspectionDraft, type TemplateItem } from "../src/types";

const flags = { required: true, photo_required_on_nok: false, blocks_vehicle_on_nok: false };
const item = (code: string, type: TemplateItem["type"], extra: Partial<TemplateItem> = {}): TemplateItem => ({ code, label: code, type, ...flags, ...extra });
const ans = (itemCode: string, patch: Partial<DraftAnswer> = {}): DraftAnswer => ({ sectionCode: "s1", itemCode, answer: "ok", valueNumber: null, valueText: null, ...patch });
const NOW = new Date(2026, 5, 15, 10, 30);

describe("validateItem dos tipos novos", () => {
  it("número: finito, rating de 1 a 5 e min/max de number", () => {
    expect(validateItem(item("a", "decimal"), ans("a", { valueNumber: 1.5 }), [], NOW)).toBeUndefined();
    expect(validateItem(item("a", "currency"), ans("a", { numberInput: "1.2.3", numberInvalid: true }), [], NOW)).toContain("número finito");
    expect(validateItem(item("a", "hour_meter"), undefined, [], NOW)).toContain("Responda");
    expect(validateItem(item("a", "rating"), ans("a", { valueNumber: 6 }), [], NOW)).toContain("1 a 5");
    expect(validateItem(item("a", "rating"), ans("a", { valueNumber: 5 }), [], NOW)).toBeUndefined();
    expect(validateItem(item("a", "number", { config: { max_length: 2 } }), ans("a", { valueNumber: 123 }), [], NOW)).toContain("no máximo 2");
    expect(validateItem(item("a", "number", { config: { min_length: 4 } }), ans("a", { valueNumber: 1.5 }), [], NOW)).toContain("ao menos 4");
  });

  it("texto: obrigatório, min/max em runes e e-mail", () => {
    expect(validateItem(item("t", "long_text"), ans("t", { valueText: "  " }), [], NOW)).toContain("Responda");
    expect(validateItem(item("t", "scan_code", { config: { min_length: 3 } }), ans("t", { valueText: "ab" }), [], NOW)).toContain("ao menos 3");
    expect(validateItem(item("t", "plate_chassis", { config: { max_length: 2 } }), ans("t", { valueText: "ééé" }), [], NOW)).toContain("no máximo 2");
    expect(validateItem(item("t", "email_address"), ans("t", { valueText: "a@b" }), [], NOW)).toBeUndefined();
    for (const bad of ["ab", "a@@b", "@b", "a@", "a b@c"]) {
      expect(validateItem(item("t", "email_address"), ans("t", { valueText: bad }), [], NOW)).toContain("e-mail válido");
    }
  });

  it("opcional em branco passa; opcional preenchido errado não", () => {
    expect(validateItem(item("t", "email_address", { required: false }), ans("t", { valueText: "" }), [], NOW)).toBeUndefined();
    expect(validateItem(item("t", "email_address", { required: false }), ans("t", { valueText: "x" }), [], NOW)).toContain("e-mail");
  });

  it("data e hora: formato e janela de config", () => {
    expect(validateItem(item("d", "date_only"), ans("d", { valueText: "2026-02-30" }), [], NOW)).toContain("data válida");
    expect(validateItem(item("d", "date_only"), ans("d", { valueText: "2026-06-15" }), [], NOW)).toBeUndefined();
    expect(validateItem(item("d", "date_only", { config: { block_past_date: true } }), ans("d", { valueText: "2026-06-14" }), [], NOW)).toContain("passada");
    expect(validateItem(item("d", "date_only", { config: { block_past_date: true } }), ans("d", { valueText: "2026-06-15" }), [], NOW)).toBeUndefined();
    expect(validateItem(item("d", "date_only", { config: { limit_days: 10 } }), ans("d", { valueText: "2026-06-26" }), [], NOW)).toContain("limite");
    expect(validateItem(item("d", "date_only", { config: { limit_days: 10 } }), ans("d", { valueText: "2026-06-25" }), [], NOW)).toBeUndefined();
    expect(validateItem(item("d", "date_time"), ans("d", { valueText: "15/06/2026 10:00" }), [], NOW)).toContain("data e hora");
    expect(validateItem(item("d", "date_time"), ans("d", { valueText: "2026-06-15T10:00:00-03:00" }), [], NOW)).toBeUndefined();
    expect(validateItem(item("h", "time_only"), ans("h", { valueText: "24:00" }), [], NOW)).toContain("hora válida");
    expect(validateItem(item("h", "time_only"), ans("h", { valueText: "23:59" }), [], NOW)).toBeUndefined();
  });

  const choice = item("c", "single_choice", {
    photo_required_on_nok: true,
    options: [{ code: "a", label: "A", attention: false }, { code: "b", label: "B", attention: true }],
  });

  it("escolha: opção obrigatória, existente e única", () => {
    expect(validateItem(choice, undefined, [], NOW)).toContain("Responda");
    expect(validateItem(choice, ans("c", { valueOptions: [] }), [], NOW)).toContain("Escolha");
    expect(validateItem(choice, ans("c", { valueOptions: ["z"] }), [], NOW)).toContain("não existe");
    expect(validateItem(choice, ans("c", { valueOptions: ["a", "b"] }), [], NOW)).toContain("única");
    expect(validateItem(choice, ans("c", { valueOptions: ["a"] }), [], NOW)).toBeUndefined();
  });

  it("opção de atenção exige observação e foto como o NOK", () => {
    const attention = ans("c", { answer: "nok", valueOptions: ["b"], valueText: "" });
    expect(validateItem(choice, attention, [], NOW)).toContain("Descreva");
    expect(validateItem(choice, { ...attention, valueText: "quebrado" }, [], NOW)).toContain("foto");
    const foto = [{ id: "p", itemCode: "c", uri: "", bytes: 1, sha256: "h", contentType: "image/jpeg" as const, takenAt: "" }];
    expect(validateItem(choice, { ...attention, valueText: "quebrado" }, foto, NOW)).toBeUndefined();
  });

  it("múltipla escolha exige ao menos uma e sem repetição", () => {
    const multi = item("m", "multiple_choice", { options: [{ code: "a", label: "A", attention: false }] });
    expect(validateItem(multi, ans("m", { valueOptions: [] }), [], NOW)).toContain("Escolha");
    expect(validateItem(multi, ans("m", { valueOptions: ["a", "a"] }), [], NOW)).toContain("repetidas");
    expect(validateItem(multi, ans("m", { valueOptions: ["a"] }), [], NOW)).toBeUndefined();
  });

  it("apontamentos: todos avaliados e nota obrigatória no não OK", () => {
    const os = item("os", "os_appointment", {
      config: { note_required_on_nok: true, allow_dynamic_appointments: true, appointments: [{ code: "luz", label: "Luz", critical: false }, { code: "buz", label: "Buzina", critical: false }] },
    });
    expect(validateItem(os, ans("os", { valueJson: { appointments: [{ code: "luz", ok: true }] } }), [], NOW)).toContain("Buzina");
    const nok = { appointments: [{ code: "luz", ok: true }, { code: "buz", ok: false }] };
    expect(validateItem(os, ans("os", { valueJson: nok }), [], NOW)).toContain("Descreva o apontamento");
    const withNote = { appointments: [{ code: "luz", ok: true }, { code: "buz", ok: false, note: "quebrada" }] };
    expect(validateItem(os, ans("os", { valueJson: withNote }), [], NOW)).toBeUndefined();
    const dynamic = { appointments: [...withNote.appointments, { code: "dyn_1", label: " ", ok: true }] };
    expect(validateItem(os, ans("os", { valueJson: dynamic }), [], NOW)).toContain("nome do apontamento");
  });

  it("itens de exibição e mídia nunca pedem resposta", () => {
    for (const type of ["intro", "conclusion", "preview", "photo", "signature", "video", "attachment"] as const) {
      expect(validateItem(item("x", type), undefined, [], NOW)).toBeUndefined();
    }
    expect(validateItem(item("x", "os_category", { config: { use_as_block: true, fixed_category_code: "k" } }), undefined, [], NOW)).toBeUndefined();
    expect(validateItem(item("x", "os_category", { options: [{ code: "a", label: "A", attention: false }] }), undefined, [], NOW)).toContain("Responda");
  });

  it("os 4 tipos antigos mantêm as mensagens de hoje", () => {
    expect(validateItem(item("n", "number"), ans("n", { numberInvalid: true, numberInput: "x" }), [], NOW)).toContain("número finito");
    expect(validateItem(item("t", "text"), ans("t", { valueText: " " }), [], NOW)).toContain("Informe o texto");
    expect(validateItem(item("o", "ok_nok"), undefined, [], NOW)).toContain("Responda");
    expect(validateItem(item("o", "ok_nok", { required: false }), undefined, [], NOW)).toBeUndefined();
  });
});

describe("validação e progresso só no caminho alcançável", () => {
  const draft = (answers: DraftAnswer[]): InspectionDraft => ({
    id: "d",
    templateVersionId: "v",
    templateName: "n",
    schema: {
      sections: [
        { code: "s1", label: "S1", items: [
          item("q", "single_choice", { options: [{ code: "pula", label: "Pula", attention: false, next_item_code: "fim" }, { code: "segue", label: "Segue", attention: false }] }),
          item("meio", "text"),
          item("fim", "text"),
        ] },
      ],
    },
    vehicles: [],
    startedAt: "2026-01-01T00:00:00Z",
    odometerKm: null,
    answers: Object.fromEntries(answers.map((entry) => [answerKey(entry.sectionCode, entry.itemCode), entry])),
    photos: [],
    signature: { id: "s", uri: "", bytes: 0, sha256: "h", contentType: "image/png" },
    status: "completed",
    updatedAt: "2026-01-01T00:00:00Z",
  });

  it("item pulado não é exigido nem contado", () => {
    const skipped = draft([ans("q", { valueOptions: ["pula"] }), ans("fim", { valueText: "ok" })]);
    expect(validateInspection(skipped, NOW)).toBeUndefined();
    expect(inspectionProgress(skipped)).toEqual({ answered: 2, total: 2 });
  });

  it("item no caminho é exigido", () => {
    const path = draft([ans("q", { valueOptions: ["segue"] }), ans("fim", { valueText: "ok" })]);
    expect(validateInspection(path, NOW)).toContain("meio");
    expect(inspectionProgress(path)).toEqual({ answered: 2, total: 3 });
  });
});

describe("máscaras de data e hora", () => {
  it("aplicam a máscara só com dígitos", () => {
    expect(maskDate("1506a2026")).toBe("15/06/2026");
    expect(maskTime("1030")).toBe("10:30");
    expect(maskDateTime("150620261030")).toBe("15/06/2026 10:30");
  });

  it("convertem para o formato do contrato e de volta", () => {
    expect(fromInput("date_only", "15062026")).toBe("2026-06-15");
    expect(fromInput("date_only", "31022026")).toBe("31/02/2026");
    expect(fromInput("time_only", "2359")).toBe("23:59");
    expect(fromInput("time_only", "2460")).toBe("24:60");
    expect(fromInput("date_time", "150620261030")).toMatch(/^2026-06-15T10:30:00(?:Z|[+-]\d{2}:\d{2})$/);
    expect(toDisplay("date_only", "2026-06-15")).toBe("15/06/2026");
    expect(toDisplay("date_time", fromInput("date_time", "150620261030"))).toBe("15/06/2026 10:30");
  });
});
