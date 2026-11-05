import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  applyReferenceDelta,
  claimOutboxBatch,
  claimPhotos,
  enqueueInspection,
  findVehicleByPlate,
  getDraft,
  getMeta,
  initializeDatabase,
  listDrafts,
  markOutboxSynced,
  saveDraft,
  setDatabaseAdapter,
} from "../src/db/database";
import { processOutbox } from "../src/sync/outboxCore";
import { TestSqlite } from "./helpers/sqlite";
import { draftFor, entryFor, referenceFor, scopeA, scopeB } from "./helpers/fixtures";

vi.mock("expo-sqlite", () => ({ openDatabaseSync: vi.fn() }));

let db: TestSqlite;
beforeEach(async () => {
  db = new TestSqlite();
  setDatabaseAdapter(db);
  await initializeDatabase();
});
afterEach(() => {
  setDatabaseAdapter(undefined);
  db.close();
});

describe("isolamento usuário + tenant no SQLite real", () => {
  it("mantém drafts, outbox, fotos, referências e cursor separados após A→B", async () => {
    const draftA = draftFor(scopeA, "draft-a");
    const draftB = draftFor(scopeB, "draft-b");
    await saveDraft(draftA, scopeA);
    await enqueueInspection(draftA, entryFor(draftA), scopeA);
    await saveDraft(draftB, scopeB);
    await enqueueInspection(draftB, entryFor(draftB), scopeB);
    await applyReferenceDelta(referenceFor(scopeA), scopeA);
    await applyReferenceDelta(referenceFor(scopeB), scopeB);

    expect((await listDrafts(scopeA)).map((draft) => draft.id)).toEqual(["draft-a"]);
    expect((await listDrafts(scopeB)).map((draft) => draft.id)).toEqual(["draft-b"]);
    expect(await getDraft("draft-a", scopeB)).toBeUndefined();
    expect(await findVehicleByPlate("ABC1D23", scopeB)).toBeUndefined();
    expect((await findVehicleByPlate("ABC1D23", scopeA))?.tenant_id).toBe(scopeA.tenantId);
    expect(await getMeta("reference_cursor", scopeA)).toBe("cursor-tenant-a");
    expect(await getMeta("reference_cursor", scopeB)).toBe("cursor-tenant-b");

    await markOutboxSynced("draft-a", "server-a", scopeA);
    await markOutboxSynced("draft-b", "server-b", scopeB);
    expect((await claimPhotos(20, scopeA)).every((photo) => photo.checklistId === "draft-a")).toBe(true);
    expect((await claimPhotos(20, scopeB)).every((photo) => photo.checklistId === "draft-b")).toBe(true);
  });

  it("envia somente o outbox da sessão informada e nunca usa device de outra conta", async () => {
    const draftA = draftFor(scopeA, "draft-a");
    const draftB = draftFor(scopeB, "draft-b");
    await enqueueInspection(draftA, entryFor(draftA), scopeA);
    await enqueueInspection(draftB, entryFor(draftB), scopeB);
    const sentDevices: string[] = [];
    const result = await processOutbox(
      {
        claimBatch: (limit, now) => claimOutboxBatch(limit, now, scopeB),
        markSynced: async () => undefined,
        markRejected: async () => undefined,
        markFailed: async () => undefined,
        markQueued: async () => undefined,
      },
      {
        async send(_batch, entries) {
          sentDevices.push(scopeB.deviceId);
          expect(entries.map((entry) => entry.clientId)).toEqual(["draft-b"]);
          return { accepted: [{ client_id: "draft-b", id: "server-b", result: "approved" }], rejected: [] };
        },
      },
    );
    expect(result.accepted).toBe(1);
    expect(sentDevices).toEqual(["device-b"]);
    expect((await getDraft("draft-a", scopeA))?.status).toBe("queued");
  });

  it("recusa delta de referência de outro tenant", async () => {
    await expect(applyReferenceDelta(referenceFor(scopeB), scopeA)).rejects.toThrow("outro tenant");
    expect(await getMeta("reference_cursor", scopeA)).toBeUndefined();
  });
});


describe("migração segura do cache legado", () => {
  it("remove registros sem proprietário em vez de expô-los a outra conta", async () => {
    db.execSync("DROP TABLE drafts");
    db.execSync("CREATE TABLE drafts(id TEXT PRIMARY KEY, status TEXT NOT NULL, payload TEXT NOT NULL, updated_at TEXT NOT NULL)");
    db.runSync("INSERT INTO drafts VALUES('legado', 'queued', '{\"secret\":true}', '2026-01-01')");
    await initializeDatabase();
    expect(await listDrafts(scopeA)).toEqual([]);
    expect(await listDrafts(scopeB)).toEqual([]);
    expect(db.getFirstSync<{ count: number }>("SELECT COUNT(*) AS count FROM drafts")?.count).toBe(0);
  });
});
