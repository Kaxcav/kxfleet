import { describe, expect, it } from "vitest";
import { STATUS_LABELS } from "../src/domain/status-badge";

describe("rótulos de situação em português", () => {
  it("alertas usam Aberto, Visto e Resolvida (nunca Disparado/Reconhecido)", () => {
    expect(STATUS_LABELS.triggered).toBe("Aberto");
    expect(STATUS_LABELS.acknowledged).toBe("Visto");
    expect(STATUS_LABELS.resolved).toBe("Resolvida");
  });

  it("respostas de checklist seguem o glossário (Não OK e N/A)", () => {
    expect(STATUS_LABELS.nok).toBe("Não OK");
    expect(STATUS_LABELS.na).toBe("N/A");
    expect(STATUS_LABELS.ok).toBe("OK");
  });

  it("nenhum rótulo está em inglês nem usa termo fora do glossário", () => {
    for (const label of Object.values(STATUS_LABELS)) {
      expect(label).not.toMatch(/disparado|reconhecido|nok|vistoria|health|status/i);
      expect(label.length).toBeGreaterThan(0);
    }
  });
});
