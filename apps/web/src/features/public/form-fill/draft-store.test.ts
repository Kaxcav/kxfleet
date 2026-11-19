import { describe, expect, it } from "vitest";
import { clearDraft, draftKey, DRAFT_TTL_DAYS, hasWorkInProgress, loadDraft, saveDraft, type DraftStorage, type FillDraft } from "./draft-store";

class MemoryStorage implements DraftStorage {
  data = new Map<string, string>();
  getItem(key: string) { return this.data.get(key) ?? null; }
  setItem(key: string, value: string) { this.data.set(key, value); }
  removeItem(key: string) { this.data.delete(key); }
}

const NOW = new Date("2026-11-18T12:00:00Z");

const draft = (over: Partial<FillDraft> = {}): FillDraft => ({
  v: 1, versionId: "v1", clientId: "cid", startedAt: "2026-11-18T11:00:00Z", savedAt: NOW.toISOString(), started: true,
  responder: { name: "Ana", email: "", phone: "" }, headerValues: { turno: "Manhã" },
  answers: { a: { answer: "ok", valueNumber: null, valueText: "oi" } },
  files: [{ id: "f", itemCode: "foto", name: "a.jpg", contentType: "image/jpeg", bytes: 10, sha256: "aa", status: "done", progress: 100 }],
  pendingFiles: 0, step: { kind: "item", code: "a" }, ...over,
});

describe("rascunho local", () => {
  it("guarda e restaura por link, com o mesmo identificador de idempotência", () => {
    const storage = new MemoryStorage();
    expect(saveDraft(storage, "tok", draft())).toBe(true);
    const loaded = loadDraft(storage, "tok", "v1", NOW);
    expect(loaded?.clientId).toBe("cid");
    expect(loaded?.answers.a?.valueText).toBe("oi");
    expect(loaded?.step).toEqual({ kind: "item", code: "a" });
    expect(loadDraft(storage, "outro", "v1", NOW)).toBeUndefined();

    expect(saveDraft(storage, "sec", draft({ step: { kind: "section", code: "cabine" } }))).toBe(true);
    expect(loadDraft(storage, "sec", "v1", NOW)?.step).toEqual({ kind: "section", code: "cabine" });
  });

  it("só guarda arquivos já enviados e conta os que faltam", () => {
    const storage = new MemoryStorage();
    const pending = { id: "p", itemCode: "foto", name: "b.jpg", contentType: "image/jpeg", bytes: 5, status: "uploading" as const, progress: 40 };
    saveDraft(storage, "tok", draft({ files: [...draft().files, pending] }));
    const loaded = loadDraft(storage, "tok", "v1", NOW);
    expect(loaded?.files.map((file) => file.id)).toEqual(["f"]);
    expect(loaded?.pendingFiles).toBe(1);
  });

  it("nunca guarda o comprovante do código", () => {
    const storage = new MemoryStorage();
    saveDraft(storage, "tok", { ...draft(), receipt: "segredo" } as FillDraft);
    expect(storage.getItem(draftKey("tok"))).not.toContain("receipt");
  });

  it("descarta rascunho de outra versão do formulário, vencido ou com defeito", () => {
    const storage = new MemoryStorage();
    saveDraft(storage, "tok", draft());
    expect(loadDraft(storage, "tok", "v2", NOW)).toBeUndefined();
    expect(storage.getItem(draftKey("tok"))).toBeNull();

    saveDraft(storage, "tok", draft({ savedAt: new Date(NOW.getTime() - (DRAFT_TTL_DAYS + 1) * 86_400_000).toISOString() }));
    expect(loadDraft(storage, "tok", "v1", NOW)).toBeUndefined();

    storage.setItem(draftKey("tok"), "{não é json");
    expect(loadDraft(storage, "tok", "v1", NOW)).toBeUndefined();
    storage.setItem(draftKey("tok"), JSON.stringify({ v: 1, versionId: "v1", clientId: 3 }));
    expect(loadDraft(storage, "tok", "v1", NOW)).toBeUndefined();
  });

  it("apaga depois do envio aceito", () => {
    const storage = new MemoryStorage();
    saveDraft(storage, "tok", draft());
    clearDraft(storage, "tok");
    expect(loadDraft(storage, "tok", "v1", NOW)).toBeUndefined();
  });

  it("sem armazenamento (modo privado) não quebra", () => {
    expect(saveDraft(undefined, "tok", draft())).toBe(false);
    expect(loadDraft(undefined, "tok", "v1", NOW)).toBeUndefined();
    const broken: DraftStorage = { getItem: () => { throw new Error("x"); }, setItem: () => { throw new Error("cota"); }, removeItem: () => { throw new Error("x"); } };
    expect(saveDraft(broken, "tok", draft())).toBe(false);
    expect(loadDraft(broken, "tok", "v1", NOW)).toBeUndefined();
    expect(() => clearDraft(broken, "tok")).not.toThrow();
  });

  it("há trabalho a proteger só depois de começar, com algo preenchido e antes de enviar", () => {
    expect(hasWorkInProgress(draft(), false)).toBe(true);
    expect(hasWorkInProgress(draft(), true)).toBe(false);
    expect(hasWorkInProgress(draft({ started: false }), false)).toBe(false);
    expect(hasWorkInProgress(draft({ answers: {}, files: [] }), false)).toBe(false);
    expect(hasWorkInProgress(undefined, false)).toBe(false);
  });
});
