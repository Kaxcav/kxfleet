import { describe, expect, it } from "vitest";
import { CHANNEL_LABELS, ROLE_LABELS, VEHICLE_KIND_LABELS, humanizeCode, labelOf, plural, pluralWord, spellOutNc } from "./labels";
import { cellText, clampPage, cursorRangeLabel, pageSlice, rangeLabel, totalPages } from "./table-format";

describe("plural", () => {
  it("singular para 1, plural para o resto (inclui zero)", () => {
    expect(plural(1, "ativo", "ativos")).toBe("1 ativo");
    expect(plural(0, "ativo", "ativos")).toBe("0 ativos");
    expect(plural(3, "ativo", "ativos")).toBe("3 ativos");
    expect(plural(2, "ação carregada", "ações carregadas")).toBe("2 ações carregadas");
  });
  it("plural padrão acrescenta s e números usam o formato brasileiro", () => {
    expect(pluralWord(2, "veículo")).toBe("veículos");
    expect(plural(1234, "checklist")).toBe("1.234 checklists");
  });
});

describe("mapa de rótulos", () => {
  it("traduz códigos crus e nunca devolve o código", () => {
    expect(labelOf(VEHICLE_KIND_LABELS, "truck")).toBe("Caminhão");
    expect(labelOf(CHANNEL_LABELS, "inapp")).toBe("No sistema");
    expect(labelOf(ROLE_LABELS, "inspector")).toBe("Vistoriador");
    expect(labelOf(ROLE_LABELS, "manager")).toBe("Gestor");
    expect(labelOf(VEHICLE_KIND_LABELS, "foguete")).toBe("--");
    expect(labelOf(VEHICLE_KIND_LABELS, null)).toBe("--");
  });
  it("humanizeCode tira o sublinhado", () => {
    expect(humanizeCode("freio_servico")).toBe("Freio servico");
  });
});

describe("spellOutNc", () => {
  it("escreve a sigla NC por extenso, no singular e no plural", () => {
    expect(spellOutNc("1 NC crítica aberta")).toBe("1 não conformidade crítica aberta");
    expect(spellOutNc("3 NCs críticas abertas")).toBe("3 não conformidades críticas abertas");
    expect(spellOutNc("Último checklist rejeitado")).toBe("Último checklist rejeitado");
    expect(spellOutNc("ENCERRADO")).toBe("ENCERRADO");
  });
});

describe("tabela", () => {
  it("Exibindo X - Y de Z", () => {
    expect(rangeLabel(1, 20, 134)).toBe("Exibindo 1 - 20 de 134");
    expect(rangeLabel(7, 20, 134)).toBe("Exibindo 121 - 134 de 134");
    expect(rangeLabel(1, 20, 0)).toBe("Exibindo 0 de 0");
    expect(rangeLabel(99, 20, 134)).toBe("Exibindo 121 - 134 de 134");
  });
  it("variante por cursor não mostra total", () => {
    expect(cursorRangeLabel(0, 20)).toBe("Exibindo 1 - 20");
    expect(cursorRangeLabel(40, 7)).toBe("Exibindo 41 - 47");
    expect(cursorRangeLabel(0, 0)).toBe("Exibindo 0");
  });
  it("páginas e recortes", () => {
    expect(totalPages(20, 0)).toBe(1);
    expect(totalPages(50, 101)).toBe(3);
    expect(clampPage(0, 20, 50)).toBe(1);
    expect(pageSlice([1, 2, 3, 4, 5], 2, 2)).toEqual([3, 4]);
  });
  it("valor ausente vira --", () => {
    expect(cellText(null)).toBe("--");
    expect(cellText("")).toBe("--");
    expect(cellText(0)).toBe("0");
  });
});
