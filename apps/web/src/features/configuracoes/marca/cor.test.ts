import { describe, expect, it } from "vitest";
import { brandColorMessage, brandColorProblem, brandFieldMessage } from "./cor";
import { SIDEBAR_CHOICES, sidebarChoice } from "./menu";
import { CORPORATE_PRESETS } from "./presets";

describe("contraste da cor principal (mesma regra do servidor)", () => {
  it("aceita cor escura, cor clara e campo vazio", () => {
    expect(brandColorProblem("oklch(0.50 0.155 152)")).toBeNull();
    expect(brandColorProblem("oklch(0.95 0.02 100)")).toBeNull();
    expect(brandColorProblem("")).toBeNull();
    expect(brandColorProblem(undefined)).toBeNull();
  });

  it("recusa cor de tom médio, que não tem contraste com nenhum dos dois textos", () => {
    expect(brandColorProblem("oklch(0.60 0.10 30)")).toBe("contrast");
    expect(brandColorProblem("oklch(60% 0.1 30)")).toBe("contrast");
  });

  it("recusa código fora do formato", () => {
    expect(brandColorProblem("azul")).toBe("format");
    expect(brandColorProblem("#336699")).toBe("format"); // color-literal-ok: cor de dado de teste
  });

  it("explica o motivo em português e diz de qual tema é a cor", () => {
    const text = brandColorMessage("oklch(0.50 0.155 152)", "oklch(0.60 0.10 30)");
    expect(text).toContain("tema escuro");
    expect(text).toContain("difícil de ler");
    expect(brandColorMessage("oklch(0.50 0.155 152)", "oklch(0.68 0.17 152)")).toBeNull();
    expect(brandFieldMessage("oklch(0.60 0.10 30)", "tema claro")).toContain("tema claro");
    expect(brandFieldMessage("oklch(0.50 0.155 152)", "tema claro")).toBeNull();
  });
});

describe("menu lateral", () => {
  it("oferece só duas opções e trata o estilo antigo 'floating' como recolhido", () => {
    expect(SIDEBAR_CHOICES.map((c) => c.value)).toEqual(["expanded", "compact"]);
    expect(sidebarChoice("expanded")).toBe("expanded");
    expect(sidebarChoice("compact")).toBe("compact");
    expect(sidebarChoice("floating")).toBe("compact");
  });
});

describe("cores prontas", () => {
  it("todas passam na regra de contraste, nos dois temas", () => {
    for (const preset of CORPORATE_PRESETS) {
      expect(brandColorProblem(preset.lightOklch), preset.label).toBeNull();
      expect(brandColorProblem(preset.darkOklch), preset.label).toBeNull();
    }
  });
});
