import { describe, expect, it } from "vitest";
import {
  clearLocalDraft, draftStorageKey, MAX_AGE_MS, purgeStaleDrafts, readLocalDraft, recoverableDraft, schemaFingerprint, stableStringify, writeLocalDraft,
  type KeyValueStore,
} from "./draft-storage";
import type { TemplateSchema } from "./types";

class MemoryStore implements KeyValueStore {
  data = new Map<string, string>();
  get length() { return this.data.size; }
  key(index: number) { return [...this.data.keys()][index] ?? null; }
  getItem(key: string) { return this.data.get(key) ?? null; }
  setItem(key: string, value: string) { this.data.set(key, value); }
  removeItem(key: string) { this.data.delete(key); }
}

const schema = (label = "Freio"): TemplateSchema => ({ sections: [{ code: "s", label: "S", items: [{ code: "a", label, type: "text" }] }] }) as TemplateSchema;
const who = { tenantId: "t1", userId: "u1", templateId: "f1", version: 2 };

describe("chave da cópia local", () => {
  it("é diferente por empresa, usuário, formulário e versão", () => {
    const base = draftStorageKey(who);
    expect(base).toBeDefined();
    const variants = [{ ...who, tenantId: "t2" }, { ...who, userId: "u2" }, { ...who, templateId: "f2" }, { ...who, version: 3 }].map(draftStorageKey);
    expect(new Set([base, ...variants]).size).toBe(5);
  });

  it("não existe sem empresa, usuário ou formulário", () => {
    expect(draftStorageKey({ ...who, userId: "" })).toBeUndefined();
    expect(draftStorageKey({ ...who, tenantId: "" })).toBeUndefined();
    expect(draftStorageKey({ ...who, templateId: "" })).toBeUndefined();
  });

  it("a cópia de um usuário não aparece para outro", () => {
    const store = new MemoryStore();
    writeLocalDraft(store, draftStorageKey(who), schema("Meu"), 1000);
    expect(readLocalDraft(store, draftStorageKey({ ...who, userId: "u2" }))).toBeUndefined();
    expect(readLocalDraft(store, draftStorageKey(who))?.schema).toStrictEqual(schema("Meu"));
  });
});

describe("gravar, ler e apagar", () => {
  it("grava e lê de volta; apagar remove", () => {
    const store = new MemoryStore();
    const key = draftStorageKey(who);
    expect(writeLocalDraft(store, key, schema(), 1234)).toBe(true);
    expect(readLocalDraft(store, key)).toStrictEqual({ savedAt: 1234, schema: schema() });
    clearLocalDraft(store, key);
    expect(readLocalDraft(store, key)).toBeUndefined();
  });

  it("armazenamento cheio ou bloqueado não quebra: grava devolve false e ler devolve nada", () => {
    const full: KeyValueStore = { ...new MemoryStore(), length: 0, key: () => null, getItem: () => { throw new Error("bloqueado"); }, setItem: () => { throw new Error("QuotaExceededError"); }, removeItem: () => { throw new Error("bloqueado"); } };
    const key = draftStorageKey(who);
    expect(writeLocalDraft(full, key, schema(), 1)).toBe(false);
    expect(readLocalDraft(full, key)).toBeUndefined();
    expect(() => clearLocalDraft(full, key)).not.toThrow();
    expect(() => purgeStaleDrafts(full, 1)).not.toThrow();
    expect(writeLocalDraft(undefined, key, schema(), 1)).toBe(false);
    expect(readLocalDraft(undefined, key)).toBeUndefined();
  });

  it("conteúdo corrompido é ignorado", () => {
    const store = new MemoryStore();
    const key = draftStorageKey(who) ?? "";
    store.setItem(key, "{não é json");
    expect(readLocalDraft(store, key)).toBeUndefined();
    store.setItem(key, JSON.stringify({ savedAt: 1, schema: { sections: "x" } }));
    expect(readLocalDraft(store, key)).toBeUndefined();
    store.setItem(key, JSON.stringify({ savedAt: "ontem", schema: schema() }));
    expect(readLocalDraft(store, key)).toBeUndefined();
  });
});

describe("comparação com o servidor", () => {
  it("a ordem das chaves não importa", () => {
    expect(stableStringify({ b: 1, a: [{ d: 1, c: 2 }] })).toBe(stableStringify({ a: [{ c: 2, d: 1 }], b: 1 }));
    expect(schemaFingerprint(schema())).toBe(schemaFingerprint(JSON.parse(JSON.stringify(schema())) as TemplateSchema));
  });

  it("cópia igual ao servidor não é oferecida; diferente é", () => {
    const store = new MemoryStore();
    const key = draftStorageKey(who);
    writeLocalDraft(store, key, schema("Freio"), 1);
    expect(recoverableDraft(store, key, schema("Freio"))).toBeUndefined();
    expect(recoverableDraft(store, key, schema("Freio de serviço"))?.schema).toStrictEqual(schema("Freio"));
    expect(recoverableDraft(store, draftStorageKey({ ...who, version: 9 }), schema("Outro"))).toBeUndefined();
  });
});

describe("limpeza de cópias antigas", () => {
  it("apaga as velhas e as ilegíveis e mantém as recentes e as chaves de outros usos", () => {
    const store = new MemoryStore();
    const now = 10 * MAX_AGE_MS;
    writeLocalDraft(store, draftStorageKey(who), schema(), now - 1000);
    writeLocalDraft(store, draftStorageKey({ ...who, version: 1 }), schema(), now - MAX_AGE_MS - 1);
    store.setItem("kxfleet:template-draft:v1:quebrada", "xx");
    store.setItem("outra-coisa", "1");
    purgeStaleDrafts(store, now);
    expect([...store.data.keys()].sort()).toStrictEqual([draftStorageKey(who), "outra-coisa"].sort());
  });
});
