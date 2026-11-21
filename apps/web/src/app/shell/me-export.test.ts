import { describe, expect, it } from "vitest";
import { buildMeExportFilename, ME_EXPORT_DESCRIPTION, serializeMeExport } from "./me-export";

describe("exportação dos próprios dados (Meus dados)", () => {
  it("gera um nome de arquivo claro com a data no formato AAAA-MM-DD", () => {
    expect(buildMeExportFilename("2026-11-21")).toBe("meus-dados-hyperfleet-2026-11-21.json");
    expect(buildMeExportFilename("2026-11-21T14:30:00Z")).toBe("meus-dados-hyperfleet-2026-11-21.json");
    expect(buildMeExportFilename(new Date(2026, 10, 21, 9, 15, 0))).toBe("meus-dados-hyperfleet-2026-11-21.json");
  });

  it("serializa o conteúdo devolvido por /me/export em JSON legível e mantém a explicação em uma frase", () => {
    const json = serializeMeExport({
      user: { id: "u1", name: "Marina Costa", email: "marina@empresa.com.br" },
      memberships: [{ role: "inspector" }],
      devices: [],
      checklists_count: 4,
    });
    expect(JSON.parse(json)).toEqual({
      user: { id: "u1", name: "Marina Costa", email: "marina@empresa.com.br" },
      memberships: [{ role: "inspector" }],
      devices: [],
      checklists_count: 4,
    });
    expect(ME_EXPORT_DESCRIPTION).toBe(
      "Baixa um arquivo JSON com os dados da sua conta, empresas vinculadas, aparelhos e checklists realizados.",
    );
  });
});
