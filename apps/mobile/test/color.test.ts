/* eslint-disable no-restricted-syntax -- o teste confere a conversão: os valores esperados são cores literais */
import { describe, expect, it } from "vitest";

import { oklchToRn, toRnPalette } from "../src/ui/color";
import { tokens } from "../src/ui/tokens";

const RN_COLOR = /^(#[0-9a-f]{6}|rgba\(\d{1,3}, \d{1,3}, \d{1,3}, [\d.]+\))$/;

describe("cores oklch para o React Native", () => {
  it("converte cores conhecidas", () => {
    expect(oklchToRn("oklch(1 0 0)")).toBe("#ffffff");
    expect(oklchToRn("oklch(0 0 0)")).toBe("#000000");
    // vermelho puro do sRGB em oklch
    expect(oklchToRn("oklch(0.628 0.2577 29.23)")).toBe("#ff0000");
    expect(oklchToRn("oklch(62.8% 0.2577 29.23)")).toBe("#ff0000");
  });

  it("mantém a transparência e deixa outros formatos como estão", () => {
    expect(oklchToRn("oklch(1 0 0 / 10%)")).toBe("rgba(255, 255, 255, 0.1)");
    expect(oklchToRn("#123456")).toBe("#123456");
  });

  it("todas as cores dos dois temas saem num formato que o React Native lê", () => {
    for (const palette of [tokens.light, tokens.dark]) {
      const converted = toRnPalette(palette);
      for (const [key, value] of Object.entries(converted)) {
        if (typeof value === "string") expect(value, key).toMatch(RN_COLOR);
      }
    }
  });
});
