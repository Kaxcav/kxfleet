/**
 * Arquivo de formulário (`.formulario.json`): montar o arquivo de exportação e ler/validar um arquivo
 * de importação no navegador. Funções puras; só `downloadTextFile` toca no navegador.
 */
import { schemas } from "contracts/gen/ts/zod";
import { draftSaveMessage, fromSchema } from "./schema";
import type { EditableSchema, TemplateSchema } from "./types";

export const FILE_FORMAT = "kxfleet.formulario";
export const FILE_VERSION = 1;
/** Tamanho máximo do arquivo de importação. */
export const MAX_FILE_BYTES = 2 * 1024 * 1024;
export const MIN_NAME_LENGTH = 3;
export const MAX_NAME_LENGTH = 120;

export type TemplateKind = "pre_trip" | "post_trip" | "periodic" | "custom";
const KINDS: readonly string[] = ["pre_trip", "post_trip", "periodic", "custom"];

export interface TemplateFile {
  formato: typeof FILE_FORMAT;
  versao: typeof FILE_VERSION;
  name: string;
  kind: TemplateKind;
  schema: TemplateSchema;
}

/** Identificadores que só fazem sentido na empresa/usuário/sistema de origem: não viajam no arquivo. */
const INTERNAL_KEYS = new Set([
  "tenant_id", "tenantId", "company_id", "companyId", "user_id", "userId", "owner_id", "ownerId",
  "created_by", "updated_by", "published_by", "createdBy", "updatedBy", "publishedBy",
  "source_system", "source_form_id", "source_version", "source_key",
]);

/** Cópia do schema sem identificadores internos (empresa, usuário, origem de importação), em qualquer nível. */
export function stripInternalIds<T>(value: T): T {
  if (Array.isArray(value)) return value.map((entry) => stripInternalIds(entry)) as T;
  if (value && typeof value === "object") {
    const clean: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (INTERNAL_KEYS.has(key)) continue;
      clean[key] = stripInternalIds(entry);
    }
    // Um `settings` que só tinha identificadores de origem some, como em `clearSourceSettings`.
    if (clean.settings && typeof clean.settings === "object" && Object.keys(clean.settings).length === 0) delete clean.settings;
    return clean as T;
  }
  return value;
}

export function buildExportFile(template: { name: string; kind: TemplateKind }, schema: TemplateSchema): TemplateFile {
  return { formato: FILE_FORMAT, versao: FILE_VERSION, name: template.name, kind: template.kind, schema: stripInternalIds(schema) };
}

/** Versão que vai para o arquivo: o rascunho, se houver; senão a publicada; na falta das duas, a mais nova. */
export function exportSourceVersion<T extends { version: number; status: string }>(versions: readonly T[]): T | undefined {
  const newest = (list: readonly T[]): T | undefined => list.reduce<T | undefined>((best, version) => (!best || version.version > best.version ? version : best), undefined);
  return newest(versions.filter((version) => version.status === "draft")) ?? newest(versions.filter((version) => version.status === "published")) ?? newest(versions);
}

export const serializeExportFile = (file: TemplateFile): string => `${JSON.stringify(file, null, 2)}\n`;

/** Nome do arquivo: `<nome>.formulario.json`, sem caracteres que o sistema de arquivos não aceita. */
export function exportFileName(name: string): string {
  const safe = name.replace(/[\\/:*?"<>|\u0000-\u001f]/gu, " ").replace(/\s+/gu, " ").trim().replace(/^\.+/u, "").slice(0, 80).trim();
  return `${safe || "formulario"}.formulario.json`;
}

export type ParsedImport = { ok: true; name: string; kind: TemplateKind; schema: TemplateSchema } | { ok: false; message: string };

const fail = (message: string): ParsedImport => ({ ok: false, message });

const NOT_A_FORM = "Este arquivo não parece ser um formulário. Escolha um arquivo .json exportado pelo sistema.";

/** Onde, em português, está o problema que o validador apontou (ex.: "na seção 2, questão 5"). */
export function describeIssuePath(path: readonly (string | number)[]): string {
  const [root, sectionIndex, list, itemIndex] = path;
  if (root !== "sections" || typeof sectionIndex !== "number") return path[0] === "settings" ? "nas configurações do formulário" : "no formulário";
  const section = `na seção ${sectionIndex + 1}`;
  return list === "items" && typeof itemIndex === "number" ? `${section}, questão ${itemIndex + 1}` : section;
}

/** Lê o texto de um arquivo de importação: formato, nome, tipo e schema. Nunca lança erro. */
export function parseImportText(text: string, sizeBytes: number = new TextEncoder().encode(text).length): ParsedImport {
  if (sizeBytes > MAX_FILE_BYTES) return fail(`Este arquivo é grande demais (${(sizeBytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB). O limite é 2 MB.`);
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^﻿/u, ""));
  } catch {
    return fail("Não foi possível ler este arquivo: o conteúdo não está no formato esperado. Escolha um arquivo .json exportado pelo sistema.");
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return fail(NOT_A_FORM);
  const record = data as Record<string, unknown>;
  if ("formato" in record || "versao" in record) {
    if (record.formato !== FILE_FORMAT) return fail("Este arquivo é de um formato que o sistema não reconhece. Só é possível importar arquivos exportados por este sistema.");
    if (typeof record.versao === "number" && record.versao > FILE_VERSION) return fail("Este arquivo foi gerado por uma versão mais nova do sistema. Atualize a página e tente de novo.");
    if (record.versao !== FILE_VERSION) return fail("Este arquivo é de uma versão que o sistema não reconhece.");
  }
  if (!("schema" in record) || !("name" in record)) return fail(NOT_A_FORM);
  const name = typeof record.name === "string" ? record.name.replace(/\s+/gu, " ").trim() : "";
  if ([...name].length < MIN_NAME_LENGTH) return fail(`O nome do formulário no arquivo está vazio ou curto demais (mínimo ${MIN_NAME_LENGTH} caracteres).`);
  if ([...name].length > MAX_NAME_LENGTH) return fail(`O nome do formulário no arquivo é grande demais (máximo ${MAX_NAME_LENGTH} caracteres).`);
  const rawKind = record.kind ?? "custom";
  if (typeof rawKind !== "string" || !KINDS.includes(rawKind)) return fail("O tipo do formulário no arquivo não é reconhecido (esperado: pré-viagem, pós-viagem, periódico ou personalizado).");
  const cleaned = stripInternalIds(record.schema);
  const parsed = schemas.TemplateSchema.safeParse(cleaned);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    if (issue && issue.path[0] === "sections" && issue.path.length === 1) return fail("O formulário do arquivo não tem nenhuma seção.");
    return fail(`O conteúdo do arquivo tem um problema ${issue ? describeIssuePath(issue.path) : "no formulário"}. Confira se ele não foi alterado à mão.`);
  }
  // Usa o conteúdo como veio (sem os valores padrão que o validador acrescenta).
  const schema = cleaned as TemplateSchema;
  const structure = draftSaveMessage(fromSchema(schema as EditableSchema).sections);
  if (structure) return fail(`O formulário do arquivo não pode ser usado: ${structure}`);
  return { ok: true, name, kind: rawKind as TemplateKind, schema };
}

/** Baixa um texto como arquivo (navegador). */
export function downloadTextFile(fileName: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
