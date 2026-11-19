import { describe, expect, it } from "vitest";
import { formatCents, netCents, parseMoney, parsePercent, parseQuantity, reaisToField } from "./money";

describe("parseMoney", () => {
  it("aceita vírgula, milhar com ponto e símbolo", () => {
    expect(parseMoney("120,50")).toBe(12050);
    expect(parseMoney("1.234,56")).toBe(123456);
    expect(parseMoney("R$ 1.000")).toBe(100000);
    expect(parseMoney("12,5")).toBe(1250);
    expect(parseMoney("12.50")).toBe(1250);
    expect(parseMoney("0,01")).toBe(1);
  });
  it("recusa texto que não é valor", () => {
    for (const text of ["", "abc", "1,234,56", "12,345", "1.2.3", "-5", "1,"]) expect(parseMoney(text)).toBeNull();
  });
  it("não erra centavo em valores que o decimal de máquina erra", () => {
    expect(parseMoney("1,15")).toBe(115);
    expect(parseMoney("0,29")).toBe(29);
  });
});

describe("parsePercent e parseQuantity", () => {
  it("lê percentual com vírgula", () => {
    expect(parsePercent("7,5")).toBe(7.5);
    expect(parsePercent("10%")).toBe(10);
    expect(parsePercent("")).toBeNull();
    expect(parsePercent("a")).toBeNull();
  });
  it("quantidade é inteiro positivo", () => {
    expect(parseQuantity("2")).toBe(2);
    for (const text of ["0", "1,5", "", "-1"]) expect(parseQuantity(text)).toBeNull();
  });
});

describe("formatação e desconto", () => {
  it("mostra reais com vírgula", () => {
    expect(formatCents(123456).replace(/\s/g, " ")).toBe("R$ 1.234,56");
  });
  it("campo de valor vem do servidor com vírgula", () => {
    expect(reaisToField(100)).toBe("100,00");
    expect(reaisToField(0)).toBe("");
  });
  it("desconto por item arredonda ao centavo e nunca devolve negativo", () => {
    expect(netCents(20000, 10)).toBe(18000);
    expect(netCents(10001, 10)).toBe(9001);
    expect(netCents(5000, 0)).toBe(5000);
    expect(netCents(5000, 100)).toBe(0);
    expect(netCents(327700, 150)).toBe(0);
    expect(netCents(5000, -20)).toBe(5000);
    expect(netCents(-500, 10)).toBe(0);
  });
});
