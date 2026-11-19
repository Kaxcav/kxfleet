import { describe, expect, it } from "vitest";
import { cellText, clampPage, cursorRangeLabel, pageSlice, rangeLabel, totalPages } from "./table-format";

describe("rangeLabel", () => {
  it("formata o intervalo exato quando todo o conjunto já está carregado", () => {
    expect(rangeLabel(1, 20, 0)).toBe("Exibindo 0 de 0");
    expect(rangeLabel(1, 20, 30)).toBe("Exibindo 1 - 20 de 30");
    expect(rangeLabel(2, 20, 30)).toBe("Exibindo 21 - 30 de 30");
    expect(rangeLabel(1, 20, 1234)).toBe("Exibindo 1 - 20 de 1.234");
  });

  it("indica 'mais de' quando ainda há registros para buscar no servidor", () => {
    expect(rangeLabel(1, 20, 30, true)).toBe("Exibindo 1 - 20 de mais de 30");
    expect(rangeLabel(2, 20, 30, true)).toBe("Exibindo 21 - 30 de mais de 30");
    expect(rangeLabel(1, 50, 1200, true)).toBe("Exibindo 1 - 50 de mais de 1.200");
    expect(rangeLabel(1, 20, 0, true)).toBe("Exibindo 0 de 0");
  });
});

describe("paginação e formatação auxiliar de tabela", () => {
  it("calcula páginas válidas, fatia linhas e trata valores ausentes", () => {
    expect(totalPages(20, 0)).toBe(1);
    expect(totalPages(20, 30)).toBe(2);
    expect(clampPage(5, 20, 30)).toBe(2);
    expect(pageSlice([1, 2, 3, 4, 5], 2, 2)).toEqual([3, 4]);
    expect(cursorRangeLabel(20, 10)).toBe("Exibindo 21 - 30");
    expect(cursorRangeLabel(0, 0)).toBe("Exibindo 0");
    expect(cellText("")).toBe("--");
    expect(cellText(null)).toBe("--");
    expect(cellText("ABC1D23")).toBe("ABC1D23");
  });
});
