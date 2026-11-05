import { describe, expect, it } from "vitest";
import { tokens } from "ui/tokens";
import { applyBranding, contrastRatio, parseOklch, primaryForeground, type StyleTarget } from "./branding";

function target(dark = false): StyleTarget & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    style: { setProperty: (name, value) => { values.set(name, value); }, removeProperty: (name) => { values.delete(name); } },
    classList: { contains: (name) => dark && name === "dark" },
  };
}

describe("branding", () => {
  it("valida OKLCH e rejeita valores fora do contrato", () => {
    expect(parseOklch("oklch(0.666 0.179 58)")).toEqual({ l: 0.666, c: 0.179, h: 58 });
    expect(parseOklch("oklch(75% 0.17 60)")).toEqual({ l: 0.75, c: 0.17, h: 60 });
    expect(parseOklch("#" + "fff")).toBeNull();
    expect(parseOklch("oklch(1.2 0.17 60)")).toBeNull();
  });

  it("aplica primária e ring no tema correspondente", () => {
    const root = target(true);
    applyBranding({ primary_oklch: "oklch(0.5 0.1 250)", primary_dark_oklch: "oklch(0.8 0.1 250)" }, root);
    expect(root.values.get("--primary")).toBe("oklch(0.8 0.1 250)");
    expect(root.values.get("--ring")).toBe("oklch(0.8 0.1 250)");
    expect(root.values.get("--primary-foreground")).toBe(tokens.dark["primary-foreground"]);
  });

  it("escolhe o foreground de maior contraste", () => {
    expect(primaryForeground("oklch(0.9 0.05 60)")).toBe(tokens.dark["primary-foreground"]);
    expect(primaryForeground("oklch(0.3 0.1 250)")).toBe(tokens.light["primary-foreground"]);
    expect(contrastRatio(tokens.light.background, tokens.light.foreground)).toBeGreaterThan(4.5);
  });

  it("remove overrides quando a marca não tem cor válida", () => {
    const root = target();
    root.values.set("--primary", "oklch(0.5 0.1 20)");
    applyBranding({ primary_oklch: "invalid" }, root);
    expect(root.values.has("--primary")).toBe(false);
  });
});
