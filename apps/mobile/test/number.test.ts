import { describe, expect, it } from "vitest";

import { parseDecimalInput, validContractNumber } from "../src/features/vistoria/number";
import { validateInspection } from "../src/features/vistoria/validation";
import { answerKey, type InspectionDraft } from "../src/types";

function draftWithNumber(value: number | null, invalid = false): InspectionDraft {
  return {
    id: "draft-1",
    templateVersionId: "version-1",
    templateName: "Template",
    schema: { sections: [{ code: "medidas", label: "Medidas", items: [{ code: "nivel", label: "Nível", type: "number", required: true, photo_required_on_nok: false, blocks_vehicle_on_nok: false }] }] },
    vehicles: [],
    startedAt: "2026-01-01T00:00:00Z",
    odometerKm: null,
    answers: { [answerKey("medidas", "nivel")]: { sectionCode: "medidas", itemCode: "nivel", answer: "ok", valueNumber: value, valueText: null, numberInvalid: invalid } },
    photos: [],
    signature: { id: "sig", uri: "data:image/png;base64,AA==", bytes: 1, sha256: "a".repeat(64), contentType: "image/png" },
    status: "completed",
    updatedAt: "2026-01-01T00:00:00Z",
  };
}

describe("entrada decimal pt-BR", () => {
  it.each([
    ["1,5", 1.5],
    ["1.5", 1.5],
    [",5", 0.5],
    ["-2,25", -2.25],
  ])("normaliza %s", (input, expected) => {
    expect(parseDecimalInput(input)).toEqual({ value: expected, valid: true });
  });

  it.each(["", "abc", "1,2.3", "NaN", "Infinity", "1e309"])("trata %s sem produzir número inválido", (input) => {
    const parsed = parseDecimalInput(input);
    expect(parsed.value).toBeNull();
    if (input) expect(parsed.valid).toBe(false);
  });
});

describe("validação final de números", () => {
  it("recusa NaN, infinito, vazio e flag de edição inválida com o nome do item", () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, null]) {
      expect(validateInspection(draftWithNumber(value))).toContain("Nível");
    }
    expect(validateInspection(draftWithNumber(1.5, true))).toContain("número finito válido");
  });

  it("aceita número finito dentro do contrato", () => {
    expect(validContractNumber(1.5)).toBe(true);
    expect(validateInspection(draftWithNumber(1.5))).toBeUndefined();
  });
});
