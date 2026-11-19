import { describe, expect, it } from "vitest";
import { elapsedLabel, formatDate, formatDateTime } from "./states";
import { MISSING_VALUE } from "./labels";

describe("datas na tela", () => {
  it("mostra o dia sem hora como veio, sem trocar de fuso", () => {
    expect(formatDate("2026-11-18")).toBe("18/11/2026");
  });
  it("aceita data com hora (era o que quebrava Imprimir O.S.)", () => {
    expect(formatDate("2026-11-18T15:30:00Z")).toMatch(/^\d{2}\/11\/2026$/);
  });
  it("valor que não é data vira o traço em vez de lançar erro", () => {
    expect(formatDate("não é data")).toBe(MISSING_VALUE);
    expect(formatDate(undefined)).toBe(MISSING_VALUE);
    expect(formatDateTime("não é data")).toBe(MISSING_VALUE);
  });
});

describe("tempo decorrido em palavras", () => {
  it("nunca mostra segundos", () => {
    expect(elapsedLabel(61)).toBe("há 1 min");
    expect(elapsedLabel(59 * 60)).toBe("há 59 min");
  });
  it("passa para horas e minutos", () => {
    expect(elapsedLabel(3600)).toBe("há 1 h");
    expect(elapsedLabel(9386)).toBe("há 2 h 36 min");
  });
  it("passa para dias", () => {
    expect(elapsedLabel(86400)).toBe("há 1 dia");
    expect(elapsedLabel(3 * 86400 + 500)).toBe("há 3 dias");
  });
});
