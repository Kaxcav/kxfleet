import { describe, expect, it } from "vitest";
import type { Schema } from "../shared/api";
import { availability, relativeChange, rowNumber, rowText, widgetNumber, widgetRows } from "./module-utils";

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
