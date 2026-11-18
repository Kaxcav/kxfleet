import { describe, expect, it } from "vitest";
import type { Schema } from "../shared/api";
import { describeItemValue } from "./item-value";
import { documentLabel, headerEntries, itemDefsFrom, mediaKind } from "./template-labels";

const schema = {
  sections: [{ code: "s", label: "S", items: [
    { code: "cor", label: "Cor", type: "single_choice", options: [{ code: "az", label: "Azul" }] },
    { code: "os", label: "Apontamentos", type: "os_appointment", config: { appointments: [{ code: "oleo", label: "Óleo" }] } },
  ] }],
  settings: { header_fields: [{ code: "contrato", label: "Número do contrato" }, { code: "turno", label: "Turno", choice_list: true, options: ["A", "B"] }] },
} as unknown as Schema["TemplateSchema"];

describe("rótulos pelo template_schema do detalhe", () => {
  it("describeItemValue traduz opções e apontamentos com as definições do schema", () => {
    const defs = itemDefsFrom(schema);
    const item = (patch: Partial<Schema["ChecklistItem"]>): Schema["ChecklistItem"] => ({ section_code: "s", item_code: "cor", answer: "ok", ...patch });
    expect(describeItemValue(item({ value_options: ["az"] }), defs.get("s/cor"))).toBe("Azul");
    expect(describeItemValue(item({ item_code: "os", answer: "nok", value_json: { appointments: [{ code: "oleo", ok: false }] } }), defs.get("s/os"))).toBe("Óleo: Não OK");
    expect(defs.get("s/inexistente")).toBeUndefined();
  });

  it("sem schema devolve mapa vazio (fallback: códigos)", () => {
    expect(itemDefsFrom(undefined).size).toBe(0);
  });
});

describe("campos de cabeçalho no detalhe", () => {
  it("usa o rótulo de header_fields, na ordem do formulário, e mostra códigos desconhecidos", () => {
    expect(headerEntries(schema, { turno: "B", contrato: "123", extra: "x" })).toStrictEqual([
      { code: "contrato", label: "Número do contrato", value: "123" },
      { code: "turno", label: "Turno", value: "B" },
      { code: "extra", label: "extra", value: "x" },
    ]);
  });

  it("sem valores ou sem schema não quebra", () => {
    expect(headerEntries(schema, undefined)).toStrictEqual([]);
    expect(headerEntries(undefined, { a: "1" })).toStrictEqual([{ code: "a", label: "a", value: "1" }]);
    expect(headerEntries(schema, { contrato: " " })).toStrictEqual([]);
  });
});

describe("mídia por tipo de conteúdo", () => {
  it("classifica foto, vídeo, PDF e assinatura", () => {
    expect(mediaKind("image/jpeg")).toBe("image");
    expect(mediaKind("image/webp")).toBe("image");
    expect(mediaKind("video/mp4")).toBe("video");
    expect(mediaKind("video/quicktime")).toBe("video");
    expect(mediaKind("application/pdf")).toBe("pdf");
    expect(mediaKind("image/png")).toBe("signature");
    expect(mediaKind("text/plain")).toBe("document");
    expect(mediaKind("image/gif")).toBeUndefined();
  });

  it("nomeia cada formato de documento do attachment", () => {
    const expected: Record<string, string> = {
      "application/pdf": "PDF",
      "text/plain": "texto",
      "text/csv": "planilha CSV",
      "application/vnd.ms-excel": "planilha",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "planilha",
      "application/msword": "documento",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "documento",
      "application/xml": "XML",
      "application/json": "JSON",
      "application/zip": "arquivo compactado",
    };
    for (const [type, label] of Object.entries(expected)) {
      expect(documentLabel(type)).toBe(label);
      expect(["pdf", "document"]).toContain(mediaKind(type));
    }
  });
});
