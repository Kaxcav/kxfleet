import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { enqueueInspection, getMeta, getOutboxEntry, initializeDatabase, markOutboxSynced, setDatabaseAdapter } from "../src/db/database";
import { runOutbox } from "../src/sync/outbox";
import { runPhotoQueue } from "../src/sync/photoQueue";
import { syncReference } from "../src/sync/referenceSync";
import { draftFor, entryFor, referenceFor, scopeA, scopeB, sessionFor } from "./helpers/fixtures";
import { TestSqlite } from "./helpers/sqlite";

const http = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn() }));
vi.mock("expo-sqlite", () => ({ openDatabaseSync: vi.fn() }));
vi.mock("expo-file-system", () => ({ File: vi.fn(), UploadType: { BINARY_CONTENT: 0 } }));
vi.mock("../src/api/client", () => ({
  api: { POST: http.post, GET: http.get },
  apiError: (error: unknown) => error instanceof Error ? error : new Error("Erro de API"),
}));
vi.mock("../src/api/session", async () => {
  const fixtures = await import("./helpers/fixtures");
  return { getSession: () => fixtures.sessionFor(fixtures.scopeB) };
});

let db: TestSqlite;
beforeEach(async () => {
  db = new TestSqlite();
  setDatabaseAdapter(db);
  await initializeDatabase();
  http.post.mockReset();
  http.get.mockReset();
  const draft = draftFor(scopeA);
  await enqueueInspection(draft, entryFor(draft), scopeA);
});
afterEach(() => {
  setDatabaseAdapter(undefined);
  db.close();
});

describe("guard de sessão nos adapters de sincronização", () => {
  it("não envia outbox de A quando a sessão atual já é B", async () => {
    const result = await runOutbox(true, sessionFor(scopeA));
    expect(result.failed).toBe(1);
    expect(http.post).not.toHaveBeenCalled();
    expect(await getOutboxEntry("draft-1", scopeA)).toMatchObject({ status: "failed", errorMessage: expect.stringContaining("sessão/dispositivo mudou") });
    expect((await getOutboxEntry("draft-1", scopeB))).toBeUndefined();
  });

  it("não pede presign de fotos de A com sessão B", async () => {
    await markOutboxSynced("draft-1", "server-a", scopeA);
    const result = await runPhotoQueue(true, sessionFor(scopeA));
    expect(result.failed).toBeGreaterThan(0);
    expect(http.post).not.toHaveBeenCalled();
  });

  it("descarta delta se a sessão mudar antes da gravação local", async () => {
    http.get.mockResolvedValue({ data: referenceFor(scopeA), error: undefined });
    await expect(syncReference(false, sessionFor(scopeA))).rejects.toThrow("sessão mudou");
    expect(await getMeta("reference_cursor", scopeA)).toBeUndefined();
  });
});
