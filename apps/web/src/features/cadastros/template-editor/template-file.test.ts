import { describe, expect, it } from "vitest";
import {
  buildExportFile, exportFileName, exportMenuChoices, exportSourceVersion, exportSuccessMessage,
  FILE_FORMAT, importedTemplateName, importSuccessMessage, MAX_FILE_BYTES, parseImportText,
  serializeExportFile, stripInternalIds,
} from "./template-file";
import { listProblems, fromSchema } from "./schema";
import type { EditableSchema, TemplateSchema } from "./types";

const schema = (): TemplateSchema => ({
  sections: [{ code: "cabine", label: "Cabine", items: [
    { code: "freio", label: "Freio", type: "single_choice", nc_category_code: "freios", options: [{ code: "sim", label: "Sim", source_key: "o1" }, { code: "nao", label: "Não", attention: true }], source_key: "k1" },
    { code: "obs", label: "Observações", type: "text", update_custom_field_code: "cor_cabine" },
  ] }],
  settings: { description: "Vistoria", usage: "internal", source_system: "outro", source_form_id: "123", source_version: 4 },
}) as unknown as TemplateSchema;

const file = (extra: Record<string, unknown> = {}) => JSON.stringify({ formato: FILE_FORMAT, versao: 1, name: "Pré-viagem", kind: "pre_trip", schema: schema(), ...extra });

describe("exportar", () => {
  it("monta o arquivo com formato, versão, nome, tipo e schema", () => {
    const exported = buildExportFile({ name: "Pré-viagem", kind: "pre_trip" }, schema());
    expect(Object.keys(exported)).toStrictEqual(["formato", "versao", "name", "kind", "schema"]);
    expect(exported).toMatchObject({ formato: "kxfleet.formulario", versao: 1, name: "Pré-viagem", kind: "pre_trip" });
    expect(JSON.parse(serializeExportFile(exported))).toStrictEqual(exported);
  });

  it("não leva identificadores da empresa de origem, de usuário nem de origem de importação", () => {
    const dirty = { ...schema(), tenant_id: "t-1", settings: { description: "x", tenant_id: "t-1", source_system: "s", source_form_id: "1", source_version: 2, created_by: "u-1" } } as unknown as TemplateSchema;
    const text = serializeExportFile(buildExportFile({ name: "F", kind: "custom" }, dirty));
    for (const marker of ["tenant_id", "t-1", "u-1", "created_by", "source_system", "source_form_id", "source_version", "source_key", "\"o1\"", "\"k1\""]) expect(text).not.toContain(marker);
    expect(text).toContain("\"description\": \"x\"");
  });

  it("settings que só tinha identificadores de origem some", () => {
    const only = stripInternalIds({ sections: [], settings: { source_system: "x", source_version: 1 } });
    expect("settings" in only).toBe(false);
  });

  it("não altera o schema original", () => {
    const original = schema();
    const before = JSON.stringify(original);
    buildExportFile({ name: "F", kind: "custom" }, original);
    expect(JSON.stringify(original)).toBe(before);
  });

  it("nome do arquivo: <nome>.formulario.json, sem caracteres proibidos", () => {
    expect(exportFileName("Pré-viagem")).toBe("Pré-viagem.formulario.json");
    expect(exportFileName("Cavalo / carreta: \"diário\"?")).toBe("Cavalo carreta diário.formulario.json");
    expect(exportFileName("  ...  ")).toBe("formulario.formulario.json");
    expect(exportFileName("x".repeat(200))).toBe(`${"x".repeat(80)}.formulario.json`);
  });

  it("nome do arquivo com versão: informa número da versão e quando é rascunho", () => {
    expect(exportFileName("Pré-viagem", { version: 1, status: "published" })).toBe("Pré-viagem - v1.formulario.json");
    expect(exportFileName("Pré-viagem", { version: 2, status: "draft" })).toBe("Pré-viagem - v2 (rascunho).formulario.json");
    expect(exportFileName("Cavalo / carreta?", { version: 3, status: "draft" })).toBe("Cavalo carreta - v3 (rascunho).formulario.json");
  });

  it("aviso de sucesso da exportação diz se foi rascunho ou versão publicada", () => {
    expect(exportSuccessMessage("Pré-viagem", { version: 1, status: "published" }, "Pré-viagem - v1.formulario.json"))
      .toBe("Versão publicada (v1) do formulário “Pré-viagem” exportada no arquivo “Pré-viagem - v1.formulario.json”.");
    expect(exportSuccessMessage("Pré-viagem", { version: 2, status: "draft" }, "Pré-viagem - v2 (rascunho).formulario.json"))
      .toBe("Rascunho (v2) do formulário “Pré-viagem” exportado no arquivo “Pré-viagem - v2 (rascunho).formulario.json”.");
  });
});

describe("versão exportada", () => {
  const v = (version: number, status: string) => ({ version, status });
  it("rascunho se houver; senão a publicada; senão a mais nova", () => {
    expect(exportSourceVersion([v(3, "draft"), v(2, "published"), v(1, "superseded")])).toStrictEqual(v(3, "draft"));
    expect(exportSourceVersion([v(2, "published"), v(1, "superseded")])).toStrictEqual(v(2, "published"));
    expect(exportSourceVersion([v(1, "superseded"), v(4, "superseded")])).toStrictEqual(v(4, "superseded"));
    expect(exportSourceVersion([])).toBeUndefined();
  });

  it("permite escolher explicitamente a publicada ou o rascunho", () => {
    const list = [v(2, "draft"), v(1, "published")];
    expect(exportSourceVersion(list, "published")).toStrictEqual(v(1, "published"));
    expect(exportSourceVersion(list, "draft")).toStrictEqual(v(2, "draft"));
  });

  it("menu de exportação oferece escolha só quando há publicada e rascunho ao mesmo tempo", () => {
    expect(exportMenuChoices({ current_version: 0, has_draft: true })).toStrictEqual([]);
    expect(exportMenuChoices({ current_version: 2, has_draft: false })).toStrictEqual([]);
    expect(exportMenuChoices({ current_version: 1, has_draft: true }).map((item) => item.label)).toStrictEqual([
      "Exportar versão publicada (v1)",
      "Exportar rascunho (v2)",
    ]);
  });
});

describe("nome do formulário importado", () => {
  const active = (name: string) => ({ name, status: "active" });
  const archived = (name: string) => ({ name, status: "archived" });

  it("mantém o nome original quando não existe homônimo ativo (ignora arquivados)", () => {
    expect(importedTemplateName("Pré-viagem", [])).toBe("Pré-viagem");
    expect(importedTemplateName("Pré-viagem", [archived("Pré-viagem")])).toBe("Pré-viagem");
    expect(importSuccessMessage("Pré-viagem", "Pré-viagem")).toContain("Formulário “Pré-viagem” importado em rascunho.");
  });

  it("acrescenta (importado), (importado 2), (importado 3) quando já existe ativo com mesmo nome", () => {
    const first = importedTemplateName("QA Claude", [active("QA Claude")]);
    expect(first).toBe("QA Claude (importado)");
    const second = importedTemplateName("QA Claude", [active("QA Claude"), active(first)]);
    expect(second).toBe("QA Claude (importado 2)");
    const third = importedTemplateName("QA Claude", [active("QA Claude"), active(first), active(second)]);
    expect(third).toBe("QA Claude (importado 3)");
    expect(importSuccessMessage("QA Claude", first)).toContain("“QA Claude (importado)”");
  });

  it("compara sem diferenciar maiúsculas e reaproveita a base se o arquivo já tinha (importado)", () => {
    expect(importedTemplateName("pré-viagem", [active("Pré-viagem")])).toBe("pré-viagem (importado)");
    expect(importedTemplateName("Pré-viagem (importado)", [active("Pré-viagem (importado)")])).toBe("Pré-viagem (importado 2)");
  });

  it("nunca ultrapassa 120 caracteres mesmo com acentos e múltiplas importações", () => {
    const long = "á".repeat(120);
    const first = importedTemplateName(long, [active(long)]);
    expect([...first]).toHaveLength(120);
    expect(first.endsWith(" (importado)")).toBe(true);
    const second = importedTemplateName(long, [active(long), active(first)]);
    expect([...second]).toHaveLength(120);
    expect(second.endsWith(" (importado 2)")).toBe(true);
  });
});

describe("importar: o que aceita", () => {
  it("formato do sistema; limpa a origem e guarda nome, tipo e schema", () => {
    const parsed = parseImportText(file());
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.name).toBe("Pré-viagem");
    expect(parsed.kind).toBe("pre_trip");
    expect(JSON.stringify(parsed.schema)).not.toContain("source_");
    expect(parsed.schema.sections[0]?.items).toHaveLength(2);
  });

  it("formato simples {name, kind, schema}, sem formato nem versão", () => {
    const parsed = parseImportText(JSON.stringify({ name: "Periódico do cavalo", kind: "periodic", schema: schema() }));
    expect(parsed).toMatchObject({ ok: true, name: "Periódico do cavalo", kind: "periodic" });
  });

  it("sem tipo vira personalizado; nome é aparado; BOM no começo é ignorado", () => {
    const parsed = parseImportText(`﻿${JSON.stringify({ name: "  Meu   formulário ", schema: schema() })}`);
    expect(parsed).toMatchObject({ ok: true, name: "Meu formulário", kind: "custom" });
  });

  it("não acrescenta valores padrão ao conteúdo", () => {
    const parsed = parseImportText(file());
    if (!parsed.ok) throw new Error("deveria aceitar");
    expect(parsed.schema.sections[0]?.items[1]).not.toHaveProperty("required");
  });

  it("incompleto (sem nome nas questões) entra: vira pendência no editor", () => {
    const incomplete = { sections: [{ code: "", label: "", items: [{ code: "", label: "", type: "single_choice" }] }] };
    const parsed = parseImportText(JSON.stringify({ name: "Em construção", kind: "custom", schema: incomplete }));
    expect(parsed.ok).toBe(true);
  });

  it("categoria de NC e campo personalizado que não existem aqui entram e aparecem como pendência", () => {
    const parsed = parseImportText(file());
    if (!parsed.ok) throw new Error("deveria aceitar");
    const sections = fromSchema(parsed.schema as EditableSchema).sections;
    const messages = listProblems(sections, ["motor"], ["placa_extra"]).map((problem) => problem.message);
    expect(messages).toHaveLength(2);
    expect(messages[0]).toContain("“freios”");
    expect(messages[1]).toContain("“cor_cabine”");
  });
});

describe("importar: mensagens de recusa", () => {
  const message = (text: string, size?: number): string => {
    const parsed = parseImportText(text, size);
    if (parsed.ok) throw new Error("deveria recusar");
    return parsed.message;
  };

  it("arquivo grande demais", () => {
    expect(message("{}", MAX_FILE_BYTES + 1)).toContain("grande demais");
    expect(message("{}", MAX_FILE_BYTES + 1)).toContain("2 MB");
    expect(parseImportText(file(), MAX_FILE_BYTES).ok).toBe(true);
  });

  it("não é JSON, ou não é um objeto", () => {
    expect(message("isto não é json")).toContain("Não foi possível ler");
    expect(message("[1,2]")).toContain("não parece ser um formulário");
    expect(message("42")).toContain("não parece ser um formulário");
    expect(message("null")).toContain("não parece ser um formulário");
    expect(message(JSON.stringify({ qualquer: "coisa" }))).toContain("não parece ser um formulário");
  });

  it("formato desconhecido ou versão desconhecida", () => {
    expect(message(file({ formato: "outra.coisa" }))).toContain("formato que o sistema não reconhece");
    expect(message(file({ versao: 2 }))).toContain("versão mais nova");
    expect(message(file({ versao: 0 }))).toContain("versão que o sistema não reconhece");
    expect(message(JSON.stringify({ versao: 1, name: "X", schema: schema() }))).toContain("formato que o sistema não reconhece");
  });

  it("nome e tipo inválidos", () => {
    expect(message(file({ name: "ab" }))).toContain("curto demais");
    expect(message(file({ name: 7 }))).toContain("curto demais");
    expect(parseImportText(file({ name: "x".repeat(120) })).ok).toBe(true);
    expect(message(file({ name: "x".repeat(121) }))).toContain("grande demais");
    expect(message(file({ kind: "inventado" }))).toContain("tipo do formulário");
  });

  it("schema com problema aponta a seção e a questão", () => {
    const bad = schema();
    (bad.sections[0]?.items[1] as { type: string }).type = "holograma";
    expect(message(file({ schema: bad }))).toContain("na seção 1, questão 2");
    expect(message(file({ schema: { sections: [] } }))).toContain("não tem nenhuma seção");
    expect(message(file({ schema: "texto" }))).toContain("problema");
    expect(message(file({ schema: { sections: [{ code: "a", label: "A", items: [{ code: "x", label: "X", type: "text", help_text: "y".repeat(251) }] }] } }))).toContain("na seção 1, questão 1");
  });

  it("estrutura que o servidor recusaria: código repetido", () => {
    const dup = { sections: [{ code: "a", label: "A", items: [{ code: "x", label: "X", type: "text" }, { code: "x", label: "Y", type: "text" }] }] };
    expect(message(file({ schema: dup }))).toContain("duplicado");
  });
});
