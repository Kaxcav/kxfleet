import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  claimOutboxBatch,
  enqueueInspection,
  getDraft,
  getOutboxEntry,
  initializeDatabase,
  markOutboxFailed,
  markOutboxRejected,
  markOutboxSynced,
  reconcileDatabase,
  setDatabaseAdapter,
} from "../src/db/database";
import { TestSqlite } from "./helpers/sqlite";
import { draftFor, entryFor, scopeA } from "./helpers/fixtures";

vi.mock("expo-sqlite", () => ({ openDatabaseSync: vi.fn() }));

let db: TestSqlite;
beforeEach(async () => {
  db = new TestSqlite();
  setDatabaseAdapter(db);
  await initializeDatabase();
  const draft = draftFor(scopeA);
  await enqueueInspection(draft, entryFor(draft), scopeA);
  await claimOutboxBatch(20, Date.now(), scopeA);
});
afterEach(() => {
  setDatabaseAdapter(undefined);
  db.close();
});

describe("transições atômicas outbox + draft", () => {
  it("accepted faz rollback das duas escritas quando a segunda falha", async () => {
    db.failNext("INSERT INTO drafts", "crash após outbox accepted");
    await expect(markOutboxSynced("draft-1", "server-1", scopeA)).rejects.toThrow("crash");
    expect((await getOutboxEntry("draft-1", scopeA))?.status).toBe("syncing");
    expect((await getDraft("draft-1", scopeA))?.status).toBe("syncing");
    await markOutboxSynced("draft-1", "server-1", scopeA);
    expect((await getDraft("draft-1", scopeA))?.status).toBe("synced");
  });

  it("rejected restaura outbox, draft e fotos quando a transação falha", async () => {
    db.failNext("INSERT INTO drafts", "crash após outbox rejected");
    await expect(markOutboxRejected("draft-1", "invalid", "Item inválido", scopeA)).rejects.toThrow("crash");
    expect((await getOutboxEntry("draft-1", scopeA))?.status).toBe("syncing");
    expect((await getDraft("draft-1", scopeA))?.status).toBe("syncing");
    expect(db.getFirstSync<{ count: number }>("SELECT COUNT(*) AS count FROM photo_queue")?.count).toBe(2);
  });

  it("failed não deixa tentativa aplicada somente no outbox", async () => {
    db.failNext("INSERT INTO drafts", "crash após outbox failed");
    await expect(markOutboxFailed("draft-1", 1, 5000, "sem rede", scopeA)).rejects.toThrow("crash");
    expect(await getOutboxEntry("draft-1", scopeA)).toMatchObject({ status: "syncing", attempts: 0 });
    expect((await getDraft("draft-1", scopeA))?.status).toBe("syncing");
  });

  it("reconcilia no boot um draft antigo divergente a partir do outbox", async () => {
    await markOutboxRejected("draft-1", "invalid", "Item inválido", scopeA);
    const draft = await getDraft("draft-1", scopeA);
    if (!draft) throw new Error("draft ausente");
    db.runSync(
      "UPDATE drafts SET status = 'queued', payload = ? WHERE id = 'draft-1'",
      JSON.stringify({ ...draft, status: "queued", rejectionCode: undefined, rejectionMessage: undefined }),
    );
    await reconcileDatabase();
    expect(await getDraft("draft-1", scopeA)).toMatchObject({ status: "rejected", rejectionCode: "invalid", rejectionMessage: "Item inválido" });
  });
});
