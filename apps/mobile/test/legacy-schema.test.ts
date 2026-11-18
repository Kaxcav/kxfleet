import { describe, expect, it } from "vitest";

import { isLegacySchema } from "../src/features/vistoria/itemTypes";
import { validateSectionItem } from "../src/features/vistoria/validation";
import type { CapturedPhoto, TemplateItem, TemplateSchema } from "../src/types";

// Regra de ouro da migração: template antigo do kxfleet (só os 6 tipos originais, sem
// settings nem campos novos) não pode passar a cobrar nada que não cobrava. Item
// photo/signature desses templates nunca foi obrigatório no app.
const photoItem: TemplateItem = { code: "foto_painel", label: "Foto do painel", type: "photo", required: true, photo_required_on_nok: false, blocks_vehicle_on_nok: false };
const okItem: TemplateItem = { code: "freio", label: "Freio", type: "ok_nok", required: true, photo_required_on_nok: false, blocks_vehicle_on_nok: false };
const schemaOf = (items: TemplateItem[], settings?: TemplateSchema["settings"]): TemplateSchema => ({
  sections: [{ code: "s", label: "S", items }],
  ...(settings ? { settings } : {}),
});
const file = (itemCode: string): CapturedPhoto => ({ id: "p", itemCode, uri: "file:///p.jpg", bytes: 1000, sha256: "a".repeat(64), contentType: "image/jpeg", takenAt: "2026-11-17T10:00:00Z" });

describe("template antigo", () => {
  it("é reconhecido só quando não tem nada do contrato novo", () => {
    expect(isLegacySchema(schemaOf([okItem, photoItem]))).toBe(true);
    expect(isLegacySchema(schemaOf([okItem], { only_online: true }))).toBe(false);
    expect(isLegacySchema(schemaOf([{ ...okItem, help_text: "ajuda" }]))).toBe(false);
    expect(isLegacySchema(schemaOf([{ ...photoItem, config: { media_limit: 2 } }]))).toBe(false);
    expect(isLegacySchema(schemaOf([{ ...okItem, type: "single_choice", options: [{ code: "sim", label: "Sim", attention: false }] }]))).toBe(false);
    expect(isLegacySchema(schemaOf([{ ...okItem, source_key: "abc" }]))).toBe(false);
  });

  it("não cobra foto em item photo obrigatório", () => {
    expect(validateSectionItem(photoItem, undefined, [], new Date(), true)).toBeUndefined();
  });

  it("formulário novo cobra a foto obrigatória", () => {
    expect(validateSectionItem(photoItem, undefined, [], new Date(), false)).toBeTruthy();
  });

  it("com arquivo anexado, o template antigo ainda respeita tipo e tamanho", () => {
    const grande = { ...file("foto_painel"), bytes: 3 * 1024 * 1024 };
    expect(validateSectionItem(photoItem, undefined, [file("foto_painel")], new Date(), true)).toBeUndefined();
    expect(validateSectionItem(photoItem, undefined, [grande], new Date(), true)).toBeTruthy();
  });
});
