import { describe, expect, it, vi } from "vitest";

import { draftToPayload } from "../src/features/vistoria/payload";
import { requiresFinalSignature } from "../src/features/vistoria/itemTypes";
import { validateInspection } from "../src/features/vistoria/validation";
import type { InspectionDraft, TemplateSchema } from "../src/types";

vi.mock("expo-crypto", () => ({
  CryptoDigestAlgorithm: { SHA256: "SHA-256" },
  CryptoEncoding: { UTF8: "UTF8" },
  digestStringAsync: vi.fn(),
}));

const flags = { required: true, photo_required_on_nok: false, blocks_vehicle_on_nok: false };

function draftWith(settings: TemplateSchema["settings"] | undefined, withSignature: boolean): InspectionDraft {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    templateVersionId: "version-1",
    templateName: "T",
    schema: { sections: [{ code: "s1", label: "S", items: [{ code: "a", label: "A", type: "ok_nok", ...flags }] }], ...(settings ? { settings } : {}) },
    vehicles: [{ id: "veh-1", tenant_id: "t1", plate: "ABC1D23" } as InspectionDraft["vehicles"][number]],
    startedAt: "2026-01-01T00:00:00Z",
    completedAt: "2026-01-01T01:00:00Z",
    odometerKm: 1000,
    answers: { "s1:a": { sectionCode: "s1", itemCode: "a", answer: "ok", valueNumber: null, valueText: null } },
    photos: [],
    ...(withSignature ? { signature: { id: "sig", uri: "data:image/png;base64,", bytes: 3, sha256: "sig-hash", contentType: "image/png" as const } } : {}),
    status: "completed",
    updatedAt: "2026-01-01T01:00:00Z",
  };
}

describe("assinatura final (SPEC onda 3 C)", () => {
  it("ausente = obrigatória; só false dispensa", () => {
    expect(requiresFinalSignature({})).toBe(true);
    expect(requiresFinalSignature({ settings: {} })).toBe(true);
    expect(requiresFinalSignature({ settings: { require_final_signature: true } })).toBe(true);
    expect(requiresFinalSignature({ settings: { require_final_signature: false } })).toBe(false);
  });

  it("validateInspection cobra a assinatura quando ausente ou true, e não cobra com false", () => {
    expect(validateInspection(draftWith(undefined, false))).toBe("Assine o checklist antes de enviar.");
    expect(validateInspection(draftWith({}, false))).toBe("Assine o checklist antes de enviar.");
    expect(validateInspection(draftWith({ require_final_signature: true }, false))).toBe("Assine o checklist antes de enviar.");
    expect(validateInspection(draftWith({ require_final_signature: false }, false))).toBeUndefined();
    expect(validateInspection(draftWith(undefined, true))).toBeUndefined();
  });

  it("draftToPayload sem assinatura lança erro quando ela é obrigatória (como hoje)", () => {
    expect(() => draftToPayload(draftWith(undefined, false))).toThrow("assinada");
    expect(() => draftToPayload(draftWith({ require_final_signature: true }, false))).toThrow("assinada");
  });

  it("com require_final_signature false o payload sai sem a chave signature", () => {
    const payload = draftToPayload(draftWith({ require_final_signature: false }, false));
    expect("signature" in payload).toBe(false);
    expect(payload.items).toHaveLength(1);
  });

  it("com false, mesmo havendo assinatura no rascunho ela não vai no payload", () => {
    expect("signature" in draftToPayload(draftWith({ require_final_signature: false }, true))).toBe(false);
  });

  it("ausente ou true: a assinatura vai no payload", () => {
    expect(draftToPayload(draftWith(undefined, true)).signature).toEqual({ sha256: "sig-hash", bytes: 3, content_type: "image/png" });
    expect(draftToPayload(draftWith({ require_final_signature: true }, true)).signature).toEqual({ sha256: "sig-hash", bytes: 3, content_type: "image/png" });
  });

  it("formulário sem assinatura final ainda exige a mudança de rascunho finalizado", () => {
    const draft = draftWith({ require_final_signature: false }, false);
    const { completedAt: _completedAt, ...rest } = draft;
    expect(() => draftToPayload(rest as InspectionDraft)).toThrow("finalizada");
  });
});
