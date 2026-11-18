import { describe, expect, it } from "vitest";
import { decideOpen } from "./open-version";
import { copySourceVersion } from "./copy-template";
import type { Schema } from "../../shared/api";

const template = (status: "active" | "archived" = "active"): Schema["Template"] => ({ id: "t", tenant_id: "x", name: "T", kind: "custom", status, current_version: 0, created_at: "" }) as Schema["Template"];
const version = (n: number, status: string): Schema["TemplateVersion"] => ({ id: `v${n}`, template_id: "t", version: n, status, schema: { sections: [] }, created_at: "" }) as unknown as Schema["TemplateVersion"];

describe("decideOpen", () => {
  it("template inexistente", () => {
    expect(decideOpen(undefined, [])).toStrictEqual({ kind: "not_found" });
  });
  it("com rascunho existente abre o rascunho para edição (mesmo havendo publicada)", () => {
    expect(decideOpen(template(), [version(2, "draft"), version(1, "published")])).toMatchObject({ kind: "edit", version: { version: 2 } });
  });
  it("só publicada: leitura, com opção de criar rascunho", () => {
    expect(decideOpen(template(), [version(1, "superseded"), version(3, "published")])).toMatchObject({ kind: "readonly", canCreateDraft: true, version: { version: 3 } });
  });
  it("só substituídas: mostra a mais nova em leitura", () => {
    expect(decideOpen(template(), [version(1, "superseded"), version(2, "superseded")])).toMatchObject({ kind: "readonly", version: { version: 2 } });
  });
  it("arquivado: sempre leitura e sem novo rascunho, mesmo com rascunho", () => {
    expect(decideOpen(template("archived"), [version(2, "draft"), version(1, "published")])).toMatchObject({ kind: "readonly", canCreateDraft: false, version: { version: 2 } });
    expect(decideOpen(template("archived"), [version(1, "published")])).toMatchObject({ kind: "readonly", canCreateDraft: false });
  });
  it("sem versões: vazio, sem criar nada sozinho", () => {
    expect(decideOpen(template(), [])).toStrictEqual({ kind: "empty", canCreateDraft: true });
    expect(decideOpen(template("archived"), [])).toStrictEqual({ kind: "empty", canCreateDraft: false });
  });
});

describe("copySourceVersion", () => {
  it("copia a partir de um rascunho quando é a única versão", () => {
    expect(copySourceVersion([version(1, "draft")])?.version).toBe(1);
  });
  it("usa a mais nova, inclusive rascunho acima da publicada", () => {
    expect(copySourceVersion([version(1, "published"), version(2, "draft")])?.status).toBe("draft");
  });
  it("sem versões não há o que copiar", () => {
    expect(copySourceVersion([])).toBeUndefined();
  });
});
