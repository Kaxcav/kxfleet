import { describe, expect, it } from "vitest";
import { copyName, copySourceVersion } from "./copy-template";
import type { Schema } from "../../shared/api";

describe("copyName", () => {
  it("acrescenta (cópia) a nomes comuns", () => {
    expect(copyName("Pré-viagem")).toBe("Pré-viagem (cópia)");
  });

  it("limita o nome final a 120 caracteres quando o original já é longo", () => {
    const long = "X".repeat(300);
    const copied = copyName(long);
    expect([...copied]).toHaveLength(120);
    expect(copied.endsWith(" (cópia)")).toBe(true);
  });
});

describe("copySourceVersion", () => {
  it("escolhe a versão de maior número", () => {
    const v = (version: number) => ({ version }) as Schema["TemplateVersion"];
    expect(copySourceVersion([v(1), v(3), v(2)])?.version).toBe(3);
    expect(copySourceVersion([])).toBeUndefined();
  });
});
