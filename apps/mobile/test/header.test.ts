import { describe, expect, it } from "vitest";

import { headerError, headerPayload } from "../src/features/vistoria/header";
import { draftToPayload } from "../src/features/vistoria/payload";
import { validateInspection } from "../src/features/vistoria/validation";
import type { InspectionDraft, TemplateSchema } from "../src/types";

const withHeader: TemplateSchema = {
  sections: [{ code: "s1", label: "S1", items: [] }],
  settings: {
    header_fields: [
      { code: "motorista", label: "Motorista", choice_list: false, required: true },
      { code: "turno", label: "Turno", choice_list: true, required: true, options: ["Manhã", "Tarde"] },
      { code: "obs", label: "Observação", choice_list: false, required: false },
    ],
  },
};

function draft(schema: TemplateSchema, headerValues?: Record<string, string>): InspectionDraft {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    templateVersionId: "v1",
    templateName: "T",
    schema,
    vehicles: [{ id: "veh", tenant_id: "t", plate: "ABC1D23" } as InspectionDraft["vehicles"][number]],
    startedAt: "2026-01-01T00:00:00Z",
    completedAt: "2026-01-01T01:00:00Z",
    odometerKm: 1,
    answers: {},
    photos: [],
    ...(headerValues ? { headerValues } : {}),
    signature: { id: "sig", uri: "data:image/png;base64,", bytes: 3, sha256: "sig-hash", contentType: "image/png" },
    status: "completed",
    updatedAt: "2026-01-01T01:00:00Z",
  };
}

describe("campos de cabeçalho", () => {
  it("valida obrigatórios e valor fora da lista", () => {
    expect(headerError(withHeader, undefined)).toContain("Motorista");
    expect(headerError(withHeader, { motorista: "  " })).toContain("Motorista");
    expect(headerError(withHeader, { motorista: "João" })).toContain("Turno");
    expect(headerError(withHeader, { motorista: "João", turno: "Noite" })).toContain("opção válida");
    expect(headerError(withHeader, { motorista: "João", turno: "Tarde" })).toBeUndefined();
  });

  it("template sem header_fields nunca erra", () => {
    expect(headerError({ sections: [] }, undefined)).toBeUndefined();
    expect(headerError({ sections: [], settings: { only_online: true } }, undefined)).toBeUndefined();
  });

  it("validateInspection cobra o cabeçalho; rascunho antigo sem headerValues segue abrindo", () => {
    expect(validateInspection(draft(withHeader))).toContain("Motorista");
    expect(validateInspection(draft(withHeader, { motorista: "João", turno: "Manhã" }))).toBeUndefined();
    expect(validateInspection(draft({ sections: [{ code: "s1", label: "S1", items: [] }] }))).toBeUndefined();
  });
});

describe("header_values no payload", () => {
  it("presente só quando o template tem header_fields, sem vazios e sem códigos estranhos", () => {
    const payload = draftToPayload(draft(withHeader, { motorista: " João ", turno: "Manhã", obs: "", fantasma: "x" }));
    expect(payload.header_values).toEqual({ motorista: "João", turno: "Manhã" });
  });

  it("template legado e template com settings sem header_fields NÃO ganham a chave", () => {
    const legacy = draftToPayload(draft({ sections: [{ code: "s1", label: "S1", items: [] }] }, { motorista: "x" }));
    expect("header_values" in legacy).toBe(false);
    const noFields = draftToPayload(draft({ sections: [], settings: { only_online: true, header_fields: [] } }));
    expect("header_values" in noFields).toBe(false);
    expect(headerPayload({ sections: [] }, { a: "b" })).toBeUndefined();
  });
});
