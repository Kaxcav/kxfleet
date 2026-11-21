import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  countPending,
  enqueueInspection,
  getDraft,
  initializeDatabase,
  markOutboxRejected,
  markOutboxSynced,
  onQueueChange,
  reconcileDatabase,
  saveDraft,
  setDatabaseAdapter,
} from "../src/db/database";
import { TestSqlite } from "./helpers/sqlite";
import { draftFor, entryFor, scopeA, scopeB } from "./helpers/fixtures";

vi.mock("expo-sqlite", () => ({ openDatabaseSync: vi.fn() }));

let db: TestSqlite;
beforeEach(() => {
  db = new TestSqlite();
  setDatabaseAdapter(db);
  initializeDatabase();
});
afterEach(() => {
  setDatabaseAdapter(undefined);
  db.close();
});

const indexNames = () => db.getAllSync<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'index'").map((row) => row.name);

describe("banco local: índices e migração segura", () => {
  it("banco criado do zero já tem os índices das buscas das telas", () => {
    expect(indexNames()).toEqual(expect.arrayContaining([
      "idx_reference_vehicles_scope_plate",
      "idx_reference_vehicles_scope_qr",
      "idx_drafts_scope_updated",
      "idx_outbox_scope_pending",
      "idx_outbox_scope_batch",
      "idx_photo_queue_scope_pending",
      "idx_photo_queue_scope_checklist",
    ]));
  });

  it("aparelho que já tem dados (versão 2, sem os índices novos) ganha os índices sem perder nada", async () => {
    const draft = draftFor(scopeA, "antigo");
    await saveDraft(draft, scopeA);
    await enqueueInspection(draft, entryFor(draft), scopeA);
    db.execSync("DROP INDEX idx_outbox_scope_batch; DROP INDEX idx_photo_queue_scope_checklist; PRAGMA user_version = 2;");
    expect(indexNames()).not.toContain("idx_outbox_scope_batch");

    initializeDatabase();

    expect(indexNames()).toEqual(expect.arrayContaining(["idx_outbox_scope_batch", "idx_photo_queue_scope_checklist"]));
    expect(db.getFirstSync<{ user_version: number }>("PRAGMA user_version")?.user_version).toBe(3);
    expect((await getDraft("antigo", scopeA))?.id).toBe("antigo");
    expect(await countPending(scopeA)).toEqual({ checklists: 1, photos: 2, attention: 0 });
    // rodar de novo (todo início do aplicativo) não falha nem duplica
    initializeDatabase();
  });

  it("as buscas por lote, checklist, placa e QR usam índice, não varrem a tabela", () => {
    const plan = (sql: string, ...params: string[]) => db.getAllSync<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`, ...params).map((row) => row.detail).join(" | ");
    expect(plan("SELECT * FROM outbox WHERE owner_user_id = ? AND owner_tenant_id = ? AND client_batch_id = ? ORDER BY created_at LIMIT 20", "u", "t", "b")).toContain("idx_outbox_scope_batch");
    expect(plan("DELETE FROM photo_queue WHERE owner_user_id = ? AND owner_tenant_id = ? AND checklist_id = ?", "u", "t", "c")).toMatch(/idx_photo_queue_scope_(checklist|pending)/);
    expect(plan("SELECT payload FROM reference_vehicles WHERE owner_user_id = ? AND owner_tenant_id = ? AND plate = ? LIMIT 1", "u", "t", "p")).toContain("idx_reference_vehicles_scope_plate");
    expect(plan("SELECT payload FROM reference_vehicles WHERE owner_user_id = ? AND owner_tenant_id = ? AND qr_code = ? LIMIT 1", "u", "t", "q")).toContain("idx_reference_vehicles_scope_qr");
  });
});

describe("contagem da fila numa leitura só", () => {
  it("conta enfileirados, fotos e recusados por conta, igual à contagem antiga", async () => {
    const a = draftFor(scopeA, "a1");
    const b = draftFor(scopeA, "a2");
    const c = draftFor(scopeB, "b1");
    for (const [draft, scope] of [[a, scopeA], [b, scopeA], [c, scopeB]] as const) {
      await saveDraft(draft, scope);
      await enqueueInspection(draft, entryFor(draft), scope);
    }
    expect(await countPending(scopeA)).toEqual({ checklists: 2, photos: 4, attention: 0 });
    await markOutboxRejected("a2", "x", "motivo", scopeA);
    expect(await countPending(scopeA)).toEqual({ checklists: 1, photos: 2, attention: 1 });
    await markOutboxSynced("a1", "srv", scopeA);
    expect(await countPending(scopeA)).toMatchObject({ checklists: 0, attention: 1 });
    expect(await countPending(scopeB)).toEqual({ checklists: 1, photos: 2, attention: 0 });
  });

  it("conta zerada quando não há nada (SUM vazio vira 0)", async () => {
    expect(await countPending(scopeA)).toEqual({ checklists: 0, photos: 0, attention: 0 });
  });
});

describe("conciliação do início só regrava o que mudou", () => {
  it("não mexe em rascunho já igual à fila; corrige o que ficou diferente", async () => {
    const same = draftFor(scopeA, "igual");
    const stale = draftFor(scopeA, "velho");
    for (const draft of [same, stale]) {
      await saveDraft(draft, scopeA);
      await enqueueInspection(draft, entryFor(draft), scopeA);
    }
    const before = (await getDraft("igual", scopeA))?.updatedAt;
    db.runSync("UPDATE outbox SET status = 'failed' WHERE client_id = 'velho'");
    reconcileDatabase();
    expect((await getDraft("igual", scopeA))?.updatedAt).toBe(before);
    expect((await getDraft("velho", scopeA))?.status).toBe("failed");
  });
});

describe("aviso de checklist novo na fila", () => {
  it("avisa ao enfileirar (o agendador envia sem esperar) e para de avisar depois de cancelar", async () => {
    const calls: number[] = [];
    const off = onQueueChange(() => calls.push(1));
    const draft = draftFor(scopeA, "novo");
    await saveDraft(draft, scopeA);
    await enqueueInspection(draft, entryFor(draft), scopeA);
    expect(calls).toHaveLength(1);
    off();
    const other = draftFor(scopeA, "outro");
    await saveDraft(other, scopeA);
    await enqueueInspection(other, entryFor(other), scopeA);
    expect(calls).toHaveLength(1);
  });
});
