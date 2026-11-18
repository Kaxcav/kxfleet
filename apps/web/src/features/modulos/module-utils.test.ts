import { describe, expect, it } from "vitest";
import type { Schema } from "../shared/api";
import { availability, averageHoursInStage, formatIsoDate, PREVENTIVE_STATUS_LABELS, preventiveBasisLabel, preventiveDecisionLabel, preventiveStatusMatches, stageCapacityLabel, relativeChange, rowNumber, rowText, widgetNumber, widgetRows } from "./module-utils";

function widget(data: unknown): Schema["WidgetResult"] {
  return { data } as Schema["WidgetResult"];
}

describe("cálculos dos módulos", () => {
  it("calcula disponibilidade sem dividir por zero ou aceitar saldo negativo", () => {
    expect(availability(0, 0)).toBe(0);
    expect(availability(100, 4)).toBe(96);
    expect(availability(10, 12)).toBe(0);
  });

  it("calcula variação relativa somente quando existe base de comparação", () => {
    expect(relativeChange(110, 100)).toBe(10);
    expect(relativeChange(90, 100)).toBe(-10);
    expect(relativeChange(10, 0)).toBeUndefined();
  });

  it("normaliza widgets e linhas sem assumir o shape da resposta", () => {
    expect(widgetNumber(widget({ value: 1.75 }))).toBe(1.75);
    expect(widgetNumber(widget({ value: "inválido" }))).toBe(0);
    expect(widgetRows(widget({ rows: [{ label: "Freios", opened: 4 }, null, "inválido"] }))).toEqual([{ label: "Freios", opened: 4 }]);
    expect(rowNumber({ opened: 4 }, "opened")).toBe(4);
    expect(rowNumber({}, "opened")).toBe(0);
    expect(rowText({ label: "Freios" }, "label")).toBe("Freios");
    expect(rowText({}, "label", "Sem categoria")).toBe("Sem categoria");
  });
});

describe("etapas do quadro", () => {
  it("calcula o tempo médio na etapa e ignora datas inválidas", () => {
    const now = new Date("2026-01-01T12:00:00Z");
    expect(averageHoursInStage([], now)).toBeUndefined();
    expect(averageHoursInStage(["2026-01-01T10:00:00Z", "2026-01-01T06:00:00Z"], now)).toBe(4);
    expect(averageHoursInStage(["inválida", "2026-01-01T11:00:00Z"], now)).toBe(1);
    expect(averageHoursInStage(["2026-01-02T00:00:00Z"], now)).toBe(0);
  });

  it("escreve a ocupação da etapa com singular e plural", () => {
    expect(stageCapacityLabel(3, 5)).toBe("3 de 5 vagas");
    expect(stageCapacityLabel(0, 1)).toBe("0 de 1 vaga");
    expect(stageCapacityLabel(1, undefined)).toBe("1 cartão");
    expect(stageCapacityLabel(4, undefined)).toBe("4 cartões");
  });
});

describe("régua da preventiva", () => {
  it("usa os nomes conhecidos e deixa o ativo sem histórico fora de Vencida", () => {
    expect(PREVENTIVE_STATUS_LABELS.em_dia).toBe("Em dia");
    expect(PREVENTIVE_STATUS_LABELS.proxima).toBe("Perto de vencer");
    expect(PREVENTIVE_STATUS_LABELS.vencida).toBe("Vencida");
    expect(PREVENTIVE_STATUS_LABELS.sem_historico).toBe("Sem histórico de preventiva");
  });

  it("filtra a régua e não mistura sem histórico com vencidas", () => {
    expect(preventiveStatusMatches("todos", "em_dia")).toBe(true);
    expect(preventiveStatusMatches("vencida", "sem_historico")).toBe(false);
    expect(preventiveStatusMatches("vencida", "proxima")).toBe(false);
    expect(preventiveStatusMatches("proxima", "proxima")).toBe(true);
    expect(preventiveStatusMatches("sem_historico", "sem_historico")).toBe(true);
  });

  it("diz qual intervalo decidiu e quais intervalos o plano usa", () => {
    expect(preventiveDecisionLabel("km")).toBe("Decidido pelo KM");
    expect(preventiveDecisionLabel("tempo")).toBe("Decidido pelo tempo");
    expect(preventiveDecisionLabel("km_e_tempo")).toBe("KM e tempo na mesma situação");
    expect(preventiveDecisionLabel("")).toBe("");
    expect(preventiveBasisLabel(10000, 90)).toContain("KM e tempo");
    expect(preventiveBasisLabel(10000, 0)).toBe("KM");
    expect(preventiveBasisLabel(0, 90)).toBe("Tempo (dias)");
  });

  it("formata a data sem deslocar o dia", () => {
    expect(formatIsoDate("2026-03-01")).toBe("01/03/2026");
    expect(formatIsoDate(null)).toBe("—");
  });
});
