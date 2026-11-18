/**
 * Cópia local do rascunho (no navegador) para não perder trabalho: chave por empresa + usuário +
 * formulário + versão, leitura/gravação que nunca lançam erro e comparação com o que veio do servidor.
 */
import { fromSchema, toSchema } from "./schema";
import type { EditableSchema, TemplateSchema } from "./types";

const PREFIX = "kxfleet:template-draft:v1:";
/** Cópias mais velhas que isso são apagadas ao abrir o editor. */
export const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** Subconjunto de `Storage` que usamos (facilita os testes). */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  readonly length: number;
  key(index: number): string | null;
}

export interface DraftIdentity {
  tenantId: string;
  userId: string;
  templateId: string;
  version: number;
}

/** `undefined` quando falta empresa ou usuário: sem identidade não se guarda nada (evita misturar contas). */
export function draftStorageKey({ tenantId, userId, templateId, version }: DraftIdentity): string | undefined {
  if (!tenantId || !userId || !templateId) return undefined;
  return `${PREFIX}${[tenantId, userId, templateId, String(version)].map(encodeURIComponent).join(":")}`;
}

/** `localStorage` do navegador, ou `undefined` se estiver bloqueado/indisponível. */
export function browserStorage(): KeyValueStore | undefined {
  try {
    const store = globalThis.localStorage as Storage | undefined;
    if (!store) return undefined;
    const probe = `${PREFIX}probe`;
    store.setItem(probe, "1");
    store.removeItem(probe);
    return store;
  } catch {
    return undefined;
  }
}

/** JSON com chaves em ordem fixa: dois schemas iguais geram o mesmo texto. */
export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((entry) => stableStringify(entry === undefined ? null : entry)).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stableStringify(entry)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** Texto canônico do schema como o editor o enxerga (o mesmo que ele grava ao salvar). */
export const schemaFingerprint = (schema: EditableSchema | TemplateSchema): string => stableStringify(toSchema(fromSchema(schema as EditableSchema)));

export interface LocalDraft {
  savedAt: number;
  schema: TemplateSchema;
}

function isSchemaLike(value: unknown): value is TemplateSchema {
  if (!value || typeof value !== "object") return false;
  const sections = (value as { sections?: unknown }).sections;
  return Array.isArray(sections) && sections.every((section) => {
    if (!section || typeof section !== "object") return false;
    const { items } = section as { items?: unknown };
    return Array.isArray(items) && items.every((item) => Boolean(item) && typeof item === "object" && typeof (item as { type?: unknown }).type === "string");
  });
}

function parseDraft(raw: string | null): LocalDraft | undefined {
  if (!raw) return undefined;
  try {
    const data = JSON.parse(raw) as { savedAt?: unknown; schema?: unknown };
    if (typeof data.savedAt !== "number" || !isSchemaLike(data.schema)) return undefined;
    return { savedAt: data.savedAt, schema: data.schema };
  } catch {
    return undefined;
  }
}

/** Cópia local guardada para a chave; `undefined` se não houver, estiver corrompida ou o navegador negar o acesso. */
export function readLocalDraft(store: KeyValueStore | undefined, key: string | undefined): LocalDraft | undefined {
  if (!store || !key) return undefined;
  try {
    return parseDraft(store.getItem(key));
  } catch {
    return undefined;
  }
}

/** Grava a cópia local. `false` quando não foi possível (sem armazenamento, cheio, bloqueado). */
export function writeLocalDraft(store: KeyValueStore | undefined, key: string | undefined, schema: TemplateSchema, now: number): boolean {
  if (!store || !key) return false;
  try {
    store.setItem(key, JSON.stringify({ savedAt: now, schema }));
    return true;
  } catch {
    return false;
  }
}

export function clearLocalDraft(store: KeyValueStore | undefined, key: string | undefined): void {
  if (!store || !key) return;
  try {
    store.removeItem(key);
  } catch {
    // Sem acesso ao armazenamento: não há o que apagar.
    return;
  }
}

/** Há cópia local diferente do que veio do servidor? Devolve a cópia (para oferecer a recuperação). */
export function recoverableDraft(store: KeyValueStore | undefined, key: string | undefined, serverSchema: EditableSchema | TemplateSchema): LocalDraft | undefined {
  const local = readLocalDraft(store, key);
  if (!local) return undefined;
  try {
    return schemaFingerprint(local.schema) === schemaFingerprint(serverSchema) ? undefined : local;
  } catch {
    return undefined;
  }
}

/** Apaga cópias antigas ou ilegíveis (qualquer empresa/usuário deste navegador). */
export function purgeStaleDrafts(store: KeyValueStore | undefined, now: number): void {
  if (!store) return;
  try {
    const stale: string[] = [];
    for (let index = 0; index < store.length; index += 1) {
      const key = store.key(index);
      if (!key?.startsWith(PREFIX)) continue;
      const draft = parseDraft(store.getItem(key));
      if (!draft || now - draft.savedAt > MAX_AGE_MS) stale.push(key);
    }
    for (const key of stale) store.removeItem(key);
  } catch {
    // Armazenamento indisponível: nada a limpar.
    return;
  }
}
