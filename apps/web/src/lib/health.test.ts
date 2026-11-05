import { describe, expect, it } from "vitest";

import { computeHealth } from "./health";

describe("computeHealth (espelho de metrics/health.go)", () => {
  it("100 sem nenhum fator", () => {
    const { score, components } = computeHealth({
      openBySeverity: {},
      daysWithoutChecklist: 0,
      cadenceDays: 1,
      lastResult: "approved",
    });
    expect(score).toBe(100);
    expect(components).toEqual([]);
  });

  it("caso do aceite: 1 NC crítica + 1 NC alta = 65", () => {
    const { score, components } = computeHealth({
      openBySeverity: { critical: 1, high: 1 },
      daysWithoutChecklist: 0,
      cadenceDays: 1,
      lastResult: "",
    });
    expect(score).toBe(65);
    expect(components).toEqual([
      { kind: "nc_open_critical", label: "1 NC crítica aberta", delta: -25 },
      { kind: "nc_open_high", label: "1 NC alta aberta", delta: -10 },
    ]);
  });

  it("dias sem checklist: −5/dia acima da cadência, cap em −30", () => {
    const { score, components } = computeHealth({
      openBySeverity: {},
      daysWithoutChecklist: 10,
      cadenceDays: 2,
      lastResult: "",
    });
    // excesso 8 dias → −40, mas o cap prende em −30
    expect(score).toBe(70);
    expect(components[0]).toEqual({
      kind: "days_without_checklist",
      label: "Sem checklist há 10 dias (cadência: 2)",
      delta: -30,
    });
  });

  it("último checklist rejeitado: −15 e clamp em 0", () => {
    const { score } = computeHealth({
      openBySeverity: { critical: 4 },
      daysWithoutChecklist: 5,
      cadenceDays: 1,
      lastResult: "rejected",
    });
    expect(score).toBe(0);
  });

  it("plural das labels", () => {
    const { components } = computeHealth({
      openBySeverity: { medium: 3 },
      daysWithoutChecklist: 0,
      cadenceDays: 1,
      lastResult: "",
    });
    expect(components[0]?.label).toBe("3 NCs médias abertas");
  });
});
