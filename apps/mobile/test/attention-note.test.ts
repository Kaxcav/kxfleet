import { describe, expect, it } from "vitest";

import { questionError } from "../src/features/vistoria/questionValidation";
import { validateInspection, validateSectionItem } from "../src/features/vistoria/validation";
import type { DraftAnswer, InspectionDraft, TemplateItem, TemplateSchema } from "../src/types";

// Troca idêntica: na plataforma anterior, tocar "Não" (opção de atenção) num Sim–Não só
// marca a atenção e segue. O fluxo por questão não pode parar o motorista pedindo uma
// observação que lá não existia. O fluxo por seções do kxfleet continua pedindo.
const simNao: TemplateItem = {
  code: "freio", label: "O freio está OK?", type: "single_choice", required: true,
  photo_required_on_nok: false, blocks_vehicle_on_nok: false,
  options: [{ code: "sim", label: "Sim", attention: false }, { code: "nao", label: "Não", attention: true }],
};
const nao: DraftAnswer = { sectionCode: "geral", itemCode: "freio", answer: "nok", valueNumber: null, valueText: null, valueOptions: ["nao"] };

describe("observação em resposta de atenção", () => {
  it("fluxo por questão não exige observação numa escolha", () => {
    expect(questionError(simNao, nao, [])).toBeUndefined();
  });

  it("fluxo por questão ainda exige a foto quando o item pede", () => {
    expect(questionError({ ...simNao, photo_required_on_nok: true }, nao, [])).toBeTruthy();
  });

  it("fluxo por seções continua exigindo a observação", () => {
    expect(validateSectionItem(simNao, nao, [])).toContain("Descreva a não conformidade");
  });

  it("finalização segue a mesma regra de cada apresentação", () => {
    const draftOf = (settings?: TemplateSchema["settings"]): InspectionDraft => ({
      id: "d1", templateVersionId: "v1", templateName: "Saída",
      schema: { sections: [{ code: "geral", label: "Geral", items: [simNao] }], ...(settings ? { settings } : {}) },
      vehicles: [], startedAt: "2026-11-17T10:00:00Z", odometerKm: null,
      answers: { "geral:freio": nao }, photos: [], status: "in_progress", updatedAt: "2026-11-17T10:00:00Z",
    });
    expect(validateInspection(draftOf({ presentation: "one_per_screen", require_final_signature: false }))).toBeUndefined();
    expect(validateInspection(draftOf({ require_final_signature: false }))).toContain("Descreva a não conformidade");
  });
});
