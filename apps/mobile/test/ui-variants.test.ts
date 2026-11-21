import { describe, expect, it } from "vitest";

import { resolveThemeColors } from "../src/ui/brand-color";
import {
  BUTTON_MIN_HEIGHT,
  BUTTON_PRIMARY_HEIGHT,
  computeProgress,
  draftStatusTone,
  resolveButtonSpec,
  resolveStatusChipSpec,
  type StatusChipTone,
} from "../src/ui/variants";

describe("variantes visuais dos componentes", () => {
  const light = resolveThemeColors("light");
  const dark = resolveThemeColors("dark");

  it("Button aplica altura 56 na ação principal e no mínimo 48 nas demais variantes", () => {
    const primary = resolveButtonSpec(light, "primary");
    expect(primary.minHeight).toBe(BUTTON_PRIMARY_HEIGHT);
    expect(primary.minHeight).toBe(56);
    expect(primary.backgroundColor).toBe(light.primary);
    expect(primary.foregroundColor).toBe(light.primaryForeground);

    const secondary = resolveButtonSpec(light, "secondary");
    expect(secondary.minHeight).toBe(BUTTON_MIN_HEIGHT);
    expect(secondary.minHeight).toBe(48);
    expect(secondary.backgroundColor).toBe(light.secondary);
    expect(secondary.borderWidth).toBe(1);

    const danger = resolveButtonSpec(dark, "danger");
    expect(danger.minHeight).toBe(48);
    expect(danger.backgroundColor).toBe(dark.destructive);
    expect(danger.foregroundColor).toBe(dark.destructiveForeground);

    const ghost = resolveButtonSpec(light, "ghost");
    expect(ghost.minHeight).toBe(48);
    expect(ghost.backgroundColor).toBeUndefined();
    expect(ghost.borderWidth).toBe(0);

    expect(resolveButtonSpec(light, "secondary", true).minHeight).toBe(56);
  });

  it("StatusChip associa cor + ícone + texto em português para cada situação", () => {
    const tones: StatusChipTone[] = ["ok", "warn", "fail", "critical", "pending", "sent", "live", "neutral"];
    for (const tone of tones) {
      const spec = resolveStatusChipSpec(light, tone);
      expect(spec.backgroundColor.length, tone).toBeGreaterThan(0);
      expect(spec.foregroundColor.length, tone).toBeGreaterThan(0);
      expect(spec.icon.length, tone).toBeGreaterThan(0);
      expect(spec.defaultLabel.length, tone).toBeGreaterThan(0);
    }
    expect(resolveStatusChipSpec(light, "ok").defaultLabel).toBe("OK");
    expect(resolveStatusChipSpec(light, "warn").defaultLabel).toBe("Atenção");
    expect(resolveStatusChipSpec(light, "fail").defaultLabel).toBe("Não OK");
    expect(resolveStatusChipSpec(light, "critical").defaultLabel).toBe("Crítico");
    expect(resolveStatusChipSpec(light, "pending").defaultLabel).toBe("Esperando para enviar");
    expect(resolveStatusChipSpec(light, "sent").defaultLabel).toBe("Enviado");

    expect(draftStatusTone("synced")).toBe("sent");
    expect(draftStatusTone("queued")).toBe("pending");
    expect(draftStatusTone("failed")).toBe("pending");
    expect(draftStatusTone("rejected")).toBe("fail");
    expect(draftStatusTone("syncing")).toBe("live");
    expect(draftStatusTone("in_progress")).toBe("neutral");
  });

  it("ProgressBar formata 'Parte X de Y' e limita o percentual entre 0 e 100", () => {
    expect(computeProgress({ current: 2, total: 5 })).toEqual({
      label: "Parte 2 de 5",
      percent: 40,
    });
    expect(computeProgress({ current: 3, total: 8, unitLabel: "Questão" })).toEqual({
      label: "Questão 3 de 8",
      percent: 38,
    });
    expect(computeProgress({ current: 10, total: 4 })).toEqual({
      label: "Parte 4 de 4",
      percent: 100,
    });
    expect(computeProgress({ percent: -15, label: "Iniciando" })).toEqual({
      label: "Iniciando",
      percent: 0,
    });
    expect(computeProgress({ percent: 140 })).toEqual({
      label: "100%",
      percent: 100,
    });
  });
});
