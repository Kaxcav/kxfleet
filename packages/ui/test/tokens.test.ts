import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { tokens } from "../src/tokens";

function declarations(css: string, selector: ":root" | ".dark"): Map<string, string> {
  const escaped = selector.replace(".", "\\.");
  const match = css.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\n\\}`));
  if (!match?.[1]) throw new Error(`Bloco ${selector} ausente`);
  const result = new Map<string, string>();
  for (const line of match[1].split("\n")) {
    const declaration = line.match(/^\s*--([\w-]+):\s*(.+?);/);
    if (declaration?.[1] && declaration[2]) result.set(declaration[1], declaration[2].replace(/\s+/g, " ").trim());
  }
  return result;
}

describe("paridade dos tokens CSS e TypeScript", () => {
  const css = readFileSync(fileURLToPath(new URL("../src/tokens.css", import.meta.url)), "utf8");

  it("mantém os mesmos nomes e valores no tema claro", () => {
    const root = declarations(css, ":root");
    for (const [name, value] of Object.entries(tokens.light)) {
      expect(root.get(name), `--${name}`).toBe(value);
    }
    expect(root.get("radius")).toBe(tokens.radius);
    expect(root.get("font-sans")).toBe(tokens.typography["font-sans"]);
    expect(root.get("font-mono")).toBe(tokens.typography["font-mono"]);
  });

  it("mantém os mesmos overrides no tema escuro", () => {
    const dark = declarations(css, ".dark");
    expect(Object.keys(tokens.dark).sort()).toEqual([...dark.keys()].sort());
    for (const [name, value] of Object.entries(tokens.dark)) expect(dark.get(name)).toBe(value);
  });

  it("expõe a escala de espaçamento do contrato", () => {
    for (const [name, value] of Object.entries(tokens.spacing)) expect(css).toContain(`--spacing-${name}: ${value};`);
  });
});
