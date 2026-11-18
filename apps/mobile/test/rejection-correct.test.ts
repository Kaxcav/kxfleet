import { describe, expect, it } from "vitest";

import { cloneForCorrection, needsCorrection } from "../src/features/envio/correct";
import { describeRejection, problemItemCode, REJECTION_ACTION } from "../src/features/envio/rejection";
import type { InspectionDraft, TemplateSchema } from "../src/types";
import { draftFor, scopeA } from "./helpers/fixtures";

const schema: TemplateSchema = {
  sections: [
    { code: "cabine", label: "Cabine", items: [{ code: "freio", label: "Freio", type: "ok_nok", required: true, photo_required_on_nok: false, blocks_vehicle_on_nok: false }] },
    { code: "carga", label: "Carga", items: [{ code: "freio_mao", label: "Freio de mão", type: "ok_nok", required: true, photo_required_on_nok: false, blocks_vehicle_on_nok: false }] },
  ],
};

describe("mapa de rejeição do servidor", () => {
  // Códigos que o servidor devolve hoje (apps/api/internal/checklist).
  const codigos = [
    "unknown_item_code", "unreachable_item", "invalid_answer", "photo_required", "invalid_media", "invalid_header",
    "invalid_photo_sha256", "template_version_not_found", "template_version_not_published", "vehicle_not_found",
    "duplicate_vehicle", "multiple_primary_vehicles", "no_primary_vehicle",
  ];

  it("todo código conhecido vira frase em português sem o código cru no texto", () => {
    for (const code of codigos) {
      const explanation = describeRejection(code);
      expect(explanation.known).toBe(true);
      expect(explanation.reason.length).toBeGreaterThan(10);
      expect(explanation.reason).not.toContain(code);
      expect(explanation.action).toBe(REJECTION_ACTION);
      expect(explanation.supportCode).toBe(code);
    }
  });

  it("código desconhecido cai na frase genérica com o código entre parênteses", () => {
    const explanation = describeRejection("coisa_nova");
    expect(explanation.known).toBe(false);
    expect(explanation.reason).toBe("Houve um problema que o aplicativo ainda não sabe explicar (coisa_nova).");
    expect(explanation.supportCode).toBe("coisa_nova");
  });

  it("sem código: frase genérica sem parênteses", () => {
    expect(describeRejection(undefined)).toMatchObject({ known: false, reason: "Houve um problema que o aplicativo não sabe explicar." });
    expect(describeRejection("  ").supportCode).toBeUndefined();
  });

  it("acha o item com problema na mensagem do servidor (sem confundir códigos parecidos)", () => {
    expect(problemItemCode("item freio é ok_nok: resposta \"x\" inválida", schema)).toEqual({ sectionIndex: 0, itemCode: "freio" });
    expect(problemItemCode("item freio_mao marcado nok exige foto", schema)).toEqual({ sectionIndex: 1, itemCode: "freio_mao" });
    expect(problemItemCode("item inexistente é text", schema)).toBeUndefined();
    expect(problemItemCode(undefined, schema)).toBeUndefined();
  });
});

describe("clonar para corrigir", () => {
  function rejected(): InspectionDraft {
    return {
      ...draftFor(scopeA, "original"),
      schema,
      status: "rejected",
      serverId: "srv-1",
      rejectionCode: "invalid_answer",
      rejectionMessage: "item freio_mao é ok_nok: resposta inválida",
      geoEnd: { lat: 1, lng: 2 },
      questionCode: "freio",
      sectionIndex: 0,
      headerValues: { turno: "manhã" },
      answers: { "cabine:freio": { sectionCode: "cabine", itemCode: "freio", answer: "ok", valueNumber: null, valueText: null } },
    };
  }
  let counter = 0;
  const options = () => ({ newId: "novo", nextId: () => `id-${(counter += 1)}`, now: "2026-11-18T10:00:00.000Z" });

  it("gera um rascunho novo (client_id novo) com as respostas e sem os dados do envio recusado", () => {
    const original = rejected();
    const clone = cloneForCorrection(original, options());
    expect(clone.id).toBe("novo");
    expect(clone.id).not.toBe(original.id);
    expect(clone.status).toBe("in_progress");
    expect(clone.correctionOf).toBe("original");
    expect(clone.answers).toEqual(original.answers);
    expect(clone.headerValues).toEqual({ turno: "manhã" });
    expect(clone.vehicles).toEqual(original.vehicles);
    for (const key of ["serverId", "rejectionCode", "rejectionMessage", "completedAt", "geoEnd", "correctedBy"] as const) expect(clone).not.toHaveProperty(key);
    expect(clone.updatedAt).toBe("2026-11-18T10:00:00.000Z");
  });

  it("reabre na questão com problema indicada pelo servidor", () => {
    const clone = cloneForCorrection(rejected(), options());
    expect(clone.questionCode).toBe("freio_mao");
    expect(clone.sectionIndex).toBe(1);
  });

  it("sem pista do item, não força questão nem seção", () => {
    const clone = cloneForCorrection({ ...rejected(), rejectionMessage: undefined }, options());
    expect(clone).not.toHaveProperty("questionCode");
    expect(clone).not.toHaveProperty("sectionIndex");
  });

  it("fotos e assinatura ganham ids novos e mantêm o arquivo; o original não muda", () => {
    const original = rejected();
    const snapshot = JSON.stringify(original);
    const clone = cloneForCorrection(original, options());
    expect(clone.photos).toHaveLength(original.photos.length);
    clone.photos.forEach((photo, index) => {
      expect(photo.id).not.toBe(original.photos[index]?.id);
      expect(photo.uri).toBe(original.photos[index]?.uri);
      expect(photo.sha256).toBe(original.photos[index]?.sha256);
    });
    expect(clone.signature?.id).not.toBe(original.signature?.id);
    expect(clone.signature?.sha256).toBe(original.signature?.sha256);
    expect(JSON.stringify(original)).toBe(snapshot);
    expect(original.status).toBe("rejected");
  });

  it("só precisa de correção quem está recusado e ainda não foi corrigido", () => {
    expect(needsCorrection({ status: "rejected" })).toBe(true);
    expect(needsCorrection({ status: "rejected", correctedBy: "novo" })).toBe(false);
    expect(needsCorrection({ status: "synced" })).toBe(false);
    expect(needsCorrection({ status: "queued" })).toBe(false);
  });
});
