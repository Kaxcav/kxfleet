/* eslint-disable no-restricted-syntax -- o teste valida entradas literais inválidas e conversões hex para o React Native */
import { describe, expect, it } from "vitest";

import {
  companyName,
  isValidOklch,
  normalizeBranding,
  normalizeOklch,
  pickPrimaryForeground,
  resolveBrandOklch,
  resolveOklchTokens,
  resolveSurfaceTint,
  resolveThemeColors,
} from "../src/ui/brand-color";
import { oklchToRn } from "../src/ui/color";
import { contrastRatio, MIN_TEXT_CONTRAST } from "../src/ui/contrast";
import { tokens } from "../src/ui/tokens";

describe("cor da empresa e identidade HyperFleet", () => {
  it("usa a paleta de ardósia do site (sem o laranja antigo) e cantos de 12", () => {
    expect(tokens.light.radius).toBe(12);
    expect(tokens.dark.radius).toBe(12);
    expect(tokens.light.primary).toBe("oklch(0.28 0.025 255)");
    expect(tokens.dark.primary).toBe("oklch(0.92 0.012 255)");
    expect(tokens.light.statusLive).toBe("oklch(0.58 0.16 240)");
  });

  it("sem cor da empresa mantém a cor principal do HyperFleet nos dois temas", () => {
    expect(resolveBrandOklch("light", undefined)).toBeUndefined();
    expect(resolveBrandOklch("dark", {})).toBeUndefined();
    expect(resolveThemeColors("light", undefined).primary).toBe(oklchToRn(tokens.light.primary));
    expect(resolveThemeColors("dark", undefined).primary).toBe(oklchToRn(tokens.dark.primary));
  });

  it("aplica a cor da empresa válida em light e dark (com fallback de dark para primary_oklch)", () => {
    const branding = {
      name: "Frota Sul",
      primary_oklch: "oklch(0.45 0.16 245)",
      primary_dark_oklch: "oklch(0.76 0.13 245)",
    };
    const light = resolveThemeColors("light", branding);
    const dark = resolveThemeColors("dark", branding);
    expect(light.primary).toBe(oklchToRn("oklch(0.45 0.16 245)"));
    expect(light.ring).toBe(light.primary);
    expect(dark.primary).toBe(oklchToRn("oklch(0.76 0.13 245)"));

    const onlyLightBrand = { primary_oklch: "oklch(0.52 0.15 160)" };
    expect(resolveThemeColors("dark", onlyLightBrand).primary).toBe(oklchToRn("oklch(0.52 0.15 160)"));
  });

  it("recusa formatos inválidos ou transparentes e mantém o tema padrão", () => {
    expect(isValidOklch("")).toBe(false);
    expect(isValidOklch("#ff0000")).toBe(false);
    expect(isValidOklch("rgb(10, 20, 30)")).toBe(false);
    expect(isValidOklch("oklch(1.4 0.1 200)")).toBe(false);
    expect(isValidOklch("oklch(0.5 0.1 200 / 50%)")).toBe(false);
    expect(normalizeOklch("oklch(55% 0.14 250)")).toBe("oklch(0.55 0.14 250)");

    const broken = { primary_oklch: "#123456", primary_dark_oklch: "invalida" };
    expect(resolveThemeColors("light", broken).primary).toBe(oklchToRn(tokens.light.primary));
    expect(resolveThemeColors("dark", broken).primary).toBe(oklchToRn(tokens.dark.primary));
  });

  it("escolhe texto legível (>= 4,5:1) sobre cores escuras, médias e claras da empresa", () => {
    const samples = [
      "oklch(0.24 0.06 255)",
      "oklch(0.42 0.17 260)",
      "oklch(0.55 0.19 27)",
      "oklch(0.58 0.18 58)",
      "oklch(0.60 0.16 150)",
      "oklch(0.78 0.15 80)",
      "oklch(0.90 0.04 255)",
    ];
    for (const color of samples) {
      const foreground = pickPrimaryForeground(color);
      expect(contrastRatio(foreground, color), color).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
    }
    // Escura -> texto claro; clara -> texto escuro.
    expect(pickPrimaryForeground("oklch(0.28 0.08 255)")).toBe(tokens.light.primaryForeground);
    expect(pickPrimaryForeground("oklch(0.86 0.10 85)")).toBe(tokens.dark.primaryForeground);

    const themed = resolveOklchTokens("light", { primary_oklch: "oklch(0.58 0.18 58)" });
    expect(contrastRatio(themed.primaryForeground, themed.primary)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
  });

  it("garante contraste na barra de abas mesmo quando a empresa só cadastrou cor escura", () => {
    const darkNavyOnly = { primary_oklch: "oklch(0.24 0.04 255)" };
    expect(resolveSurfaceTint("light", darkNavyOnly)).toBe(oklchToRn("oklch(0.24 0.04 255)"));
    expect(resolveSurfaceTint("dark", darkNavyOnly)).toBe(oklchToRn(tokens.dark.primary));
  });

  it("normaliza a marca e resolve o nome exibido da empresa", () => {
    expect(normalizeBranding({ name: "  ", primary_oklch: "" })).toBeUndefined();
    expect(normalizeBranding({ name: " TransSul ", primary_oklch: " oklch(0.4 0.1 250) " })).toEqual({
      name: "TransSul",
      primary_oklch: "oklch(0.4 0.1 250)",
    });
    expect(companyName({ name: "TransSul Frota" }, "Tenant Padrão")).toBe("TransSul Frota");
    expect(companyName({}, "Tenant Padrão")).toBe("Tenant Padrão");
    expect(companyName(undefined, "   ")).toBeUndefined();
  });
});
