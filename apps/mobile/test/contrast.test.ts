import { describe, expect, it } from "vitest";

import { contrastRatio, MIN_TEXT_CONTRAST, oklchLuminance } from "../src/ui/contrast";
import { tokens } from "../src/ui/tokens";

describe("contraste das cores do tema", () => {
  it("calcula a luminância e a razão corretamente nos extremos", () => {
    expect(oklchLuminance("oklch(1 0 0)")).toBeCloseTo(1, 2);
    expect(oklchLuminance("oklch(0 0 0)")).toBeCloseTo(0, 3);
    expect(contrastRatio("oklch(1 0 0)", "oklch(0 0 0)")).toBeCloseTo(21, 0);
    expect(() => oklchLuminance("rgb(255 255 255)")).toThrow();
  });

  for (const theme of ["light", "dark"] as const) {
    const colors = tokens[theme];
    it(`${theme}: botão principal (texto sobre a cor primária) >= 4,5:1`, () => {
      expect(contrastRatio(colors.primaryForeground, colors.primary)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
    });
    it(`${theme}: botão de ação perigosa e botão secundário >= 4,5:1`, () => {
      expect(contrastRatio(colors.destructiveForeground, colors.destructive)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
      expect(contrastRatio(colors.secondaryForeground, colors.secondary)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
    });
    it(`${theme}: texto do aviso âmbar e texto principal >= 4,5:1`, () => {
      expect(contrastRatio(colors.statusWarnForeground, colors.statusWarn)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
      expect(contrastRatio(colors.foreground, colors.background)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
    });
  }
});
