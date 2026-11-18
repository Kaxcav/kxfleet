import { describe, expect, it } from "vitest";
import { EMPTY_DIAGNOSTIC, newRow, type DiagnosticDraft } from "./logic";
import {
  clearLocalDraft, hasWork, loadLocalDraft, localDraftKey, saveLocalDraft, type DraftStorage, type LocalDraft,
} from "./local-draft";

function memory(): DraftStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, getItem: (key) => map.get(key) ?? null, setItem: (key, value) => { map.set(key, value); }, removeItem: (key) => { map.delete(key); } };
}

const diagnostic: DiagnosticDraft = { discount: "5", paymentTerm: "30", appointments: { a1: { outcome: "non_compliant", parts: [newRow()], services: [] } } };
const draft = (overrides: Partial<LocalDraft> = {}): LocalDraft => ({
  v: 1, baseVersion: 0, savedAt: "2026-11-18T10:00:00.000Z", diagnostic, complementary: null,
  files: [{ id: "f1", scope: "evidence:a1", purpose: "evidence", name: "foto.jpg", contentType: "image/jpeg", bytes: 10, uploadId: "u1" }],
  clientIds: { diagnostic: "c1" }, signerName: "Maria", conciliateLater: true, ...overrides,
});
const NOW = new Date("2026-11-19T10:00:00.000Z");

describe("rascunho local da oficina", () => {
  it("guarda e recupera tudo o que foi digitado, inclusive arquivos já enviados e o client_id", () => {
    const storage = memory();
    expect(saveLocalDraft(storage, "tok", draft())).toBe(true);
    const loaded = loadLocalDraft(storage, "tok", 0, NOW);
    expect(loaded?.diagnostic.discount).toBe("5");
    expect(loaded?.files[0]?.uploadId).toBe("u1");
    expect(loaded?.clientIds.diagnostic).toBe("c1");
    expect(loaded?.signerName).toBe("Maria");
  });
  it("é separado por link", () => {
    const storage = memory();
    saveLocalDraft(storage, "a", draft());
    expect(loadLocalDraft(storage, "b", 0, NOW)).toBeUndefined();
  });
  it("não vale depois de nova rodada do orçamento (versão base diferente) e é apagado", () => {
    const storage = memory();
    saveLocalDraft(storage, "tok", draft());
    expect(loadLocalDraft(storage, "tok", 1, NOW)).toBeUndefined();
    expect(storage.map.has(localDraftKey("tok"))).toBe(false);
  });
  it("vence em 30 dias", () => {
    const storage = memory();
    saveLocalDraft(storage, "tok", draft());
    expect(loadLocalDraft(storage, "tok", 0, new Date("2026-12-30T00:00:00.000Z"))).toBeUndefined();
  });
  it("conteúdo defeituoso é descartado sem quebrar", () => {
    const storage = memory();
    storage.setItem(localDraftKey("tok"), "{não é json");
    expect(loadLocalDraft(storage, "tok", 0, NOW)).toBeUndefined();
    storage.setItem(localDraftKey("tok"), JSON.stringify({ v: 1, baseVersion: 0, savedAt: draft().savedAt, diagnostic: { discount: 1 }, files: [] }));
    expect(loadLocalDraft(storage, "tok", 0, NOW)).toBeUndefined();
  });
  it("ignora arquivo com formato estranho e navegador sem armazenamento", () => {
    const storage = memory();
    storage.setItem(localDraftKey("tok"), JSON.stringify({ ...draft(), files: [{ id: 1 }, draft().files[0]] }));
    expect(loadLocalDraft(storage, "tok", 0, NOW)?.files).toHaveLength(1);
    expect(loadLocalDraft(undefined, "tok", 0, NOW)).toBeUndefined();
    expect(saveLocalDraft(undefined, "tok", draft())).toBe(false);
  });
  it("cota cheia devolve falso em vez de quebrar", () => {
    const full: DraftStorage = { getItem: () => null, setItem: () => { throw new Error("quota"); }, removeItem: () => undefined };
    expect(saveLocalDraft(full, "tok", draft())).toBe(false);
  });
  it("apaga depois do envio", () => {
    const storage = memory();
    saveLocalDraft(storage, "tok", draft());
    clearLocalDraft(storage, "tok");
    expect(loadLocalDraft(storage, "tok", 0, NOW)).toBeUndefined();
  });
  it("só protege quando há algo preenchido", () => {
    expect(hasWork({ diagnostic: EMPTY_DIAGNOSTIC, files: [], complementary: null })).toBe(false);
    expect(hasWork({ diagnostic, files: [], complementary: null })).toBe(true);
    expect(hasWork({ diagnostic: EMPTY_DIAGNOSTIC, files: draft().files, complementary: null })).toBe(true);
  });
});
