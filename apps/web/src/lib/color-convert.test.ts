import { describe, expect, it } from "vitest";
import { hexToOklch, oklchToHex } from "./color-convert";
import { parseOklch } from "./branding";

describe("seletor de cor", () => {
  it("ida e volta mantém a cor quase igual", () => {
    const hex = oklchToHex("oklch(0.55 0.15 250)");
    expect(hex).toMatch(/^#[0-9a-f]{6}$/);
    const back = parseOklch(hexToOklch(hex ?? "") ?? "");
    expect(back?.l).toBeCloseTo(0.55, 1);
    expect(back?.h).toBeGreaterThan(240);
    expect(back?.h).toBeLessThan(260);
  });
  it("texto inválido não vira cor", () => {
    expect(oklchToHex("verde")).toBeUndefined();
    expect(hexToOklch("verde")).toBeUndefined();
  });
});
