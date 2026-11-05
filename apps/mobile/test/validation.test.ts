import { describe, expect, it } from "vitest";

import { validateInspection } from "../src/features/vistoria/validation";
import { answerKey, type InspectionDraft } from "../src/types";

const key = answerKey("cabine", "freio");
const draft: InspectionDraft = {
  id: "draft-1",
  templateVersionId: "version-1",
  templateName: "Pré-viagem",
  schema: {
    sections: [{
      code: "cabine",
      label: "Cabine",
      items: [{
        code: "freio",
        label: "Freio",
        type: "ok_nok",
        required: true,
        photo_required_on_nok: true,
        blocks_vehicle_on_nok: false,
      }],
    }],
  },
  vehicles: [],
  startedAt: "2026-01-01T00:00:00Z",
  odometerKm: null,
  answers: {},
  photos: [],
  status: "completed",
  updatedAt: "2026-01-01T00:00:00Z",
};

describe("validação contra o template", () => {
  it("exige observação e foto para NOK quando configurado", () => {
    const answered: InspectionDraft = {
      ...draft,
      answers: {
        [key]: { sectionCode: "cabine", itemCode: "freio", answer: "nok", valueNumber: null, valueText: "" },
      },
      signature: { id: "sig", uri: "data:image/png;base64,", bytes: 0, sha256: "hash", contentType: "image/png" },
    };
    expect(validateInspection(answered)).toContain("Descreva");
    const current = answered.answers[key];
    expect(current).toBeDefined();
    if (!current) return;
    const described: InspectionDraft = { ...answered, answers: { [key]: { ...current, valueText: "Pedal baixo" } } };
    expect(validateInspection(described)).toContain("foto");
  });
});
