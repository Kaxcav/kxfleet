import { describe, expect, it } from "vitest";
import type { Schema } from "../shared/api";
import { hiddenCount, hiddenCountLabel, hiddenOnlyGroups, splitRevealedFiles } from "./hidden-media";

const schema = {
  sections: [{ code: "s", label: "S", items: [
    { code: "motorista", label: "Documento do motorista", type: "text", confidential: true },
    { code: "foto_carga", label: "Foto da carga lacrada", type: "photo", confidential: true },
    { code: "assinatura", label: "Assinatura do conferente", type: "signature", confidential: true },
  ] }],
} as unknown as Schema["TemplateSchema"];

const hidden: Schema["HiddenMedia"][] = [
  { item_code: "assinatura", section_code: "s", count: 1 },
  { item_code: "motorista", section_code: "s", count: 2 },
  { item_code: "foto_carga", section_code: "s", count: 3 },
];

describe("arquivos sigilosos escondidos", () => {
  it("conta por questão e escreve o texto no singular e no plural", () => {
    expect(hiddenCount(hidden, "motorista")).toBe(2);
    expect(hiddenCount(hidden, "outra")).toBe(0);
    expect(hiddenCount(undefined, "motorista")).toBe(0);
    expect(hiddenCountLabel(1)).toBe("1 arquivo sigiloso");
    expect(hiddenCountLabel(3)).toBe("3 arquivos sigilosos");
  });

  it("monta a lista das questões só com arquivos, com o nome do formulário e na ordem dele", () => {
    expect(hiddenOnlyGroups(hidden, new Set(["motorista"]), schema)).toStrictEqual([
      { code: "foto_carga", label: "Foto da carga lacrada", count: 3 },
      { code: "assinatura", label: "Assinatura do conferente", count: 1 },
    ]);
  });

  it("sem formulário usa o código legível e não quebra sem lista", () => {
    expect(hiddenOnlyGroups([{ item_code: "foto_carga", count: 1 }], new Set(), undefined)).toStrictEqual([
      { code: "foto_carga", label: "Foto carga", count: 1 },
    ]);
    expect(hiddenOnlyGroups(undefined, new Set(), schema)).toStrictEqual([]);
  });

  it("separa miniaturas (imagem e assinatura) de links (vídeo e anexo)", () => {
    const file = (id: string, content_type: string, url: string | undefined) => ({ id, content_type, url }) as unknown as Schema["ChecklistPhoto"];
    const { thumbs, links } = splitRevealedFiles([
      file("1", "image/jpeg", "https://x/1"), file("2", "image/png", "https://x/2"),
      file("3", "video/mp4", "https://x/3"), file("4", "application/pdf", "https://x/4"), file("5", "image/jpeg", undefined),
    ]);
    expect(thumbs.map((f) => f.id)).toStrictEqual(["1", "2"]);
    expect(links.map((f) => f.id)).toStrictEqual(["3", "4"]);
  });
});
