import { describe, expect, it } from "vitest";
import {
  detectAlertMetricKind,
  formatAlertInlineSummary,
  formatAlertMetricValue,
  formatAlertWindow,
} from "./alert-format";

describe("formatação de alertas", () => {
  it("arredonda em até 2 casas em português as médias diárias de não conformidades (ex.: 1/7 e 1/28)", () => {
    const kind = detectAlertMetricKind({
      explanation: { observed: 0.14285715, baseline: 0.035714287, threshold: 0.046428572, window: "7d" },
    });
    expect(kind).toBe("per_day");
    expect(formatAlertMetricValue(0.14285715, kind)).toBe("0,14/dia");
    expect(formatAlertMetricValue(0.035714287, kind)).toBe("0,04/dia");
    expect(formatAlertMetricValue(0.046428572, kind)).toBe("0,05/dia");
    expect(formatAlertMetricValue(undefined, kind)).toBe("--");
  });

  it("formata taxas percentuais em % com no máximo 2 casas decimais", () => {
    const kind = detectAlertMetricKind({
      explanation: { observed: 0.14285715, window: "7d", unit: "%" } as never,
    });
    expect(kind).toBe("percent");
    expect(formatAlertMetricValue(0.14285715, kind)).toBe("14,29%");
    expect(formatAlertMetricValue(35.5, kind)).toBe("35,5%");
  });

  it("formata dias sem checklist, eventos imediatos e janelas de período", () => {
    expect(formatAlertMetricValue(1, "days")).toBe("1 dia");
    expect(formatAlertMetricValue(4, "days")).toBe("4 dias");
    expect(formatAlertMetricValue(1, "event")).toBe("1 ocorrência");
    expect(formatAlertWindow("7d")).toBe("Últimos 7 dias");
    expect(formatAlertWindow("1d")).toBe("Últimas 24 horas");
    expect(formatAlertWindow("event")).toBe("No momento do registro");
    expect(formatAlertWindow("day:2026-11-18")).toBe("18/11/2026");
    expect(formatAlertWindow(undefined)).toBe("--");
  });

  it("monta o resumo da tela Início sem números crus e sem inventar média zero em eventos", () => {
    expect(
      formatAlertInlineSummary({
        subject_label: "Freios",
        explanation: { observed: 0.14285715, baseline: 0.035714287, threshold: 0.046428572, window: "7d" },
      }),
    ).toBe("Freios · Hoje: 0,14/dia · Média normal: 0,04/dia · Limite: 0,05/dia");

    expect(
      formatAlertInlineSummary({
        subject_label: "QAT1234",
        explanation: { observed: 1, threshold: 1, window: "event" },
      }),
    ).toBe("QAT1234 · No momento do registro");
  });
});
