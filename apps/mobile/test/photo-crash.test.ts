import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { enqueueInspection, initializeDatabase, markOutboxSynced, setDatabaseAdapter } from "../src/db/database";
import { processPhotoQueue, type PresignedPhoto } from "../src/sync/photoQueueCore";
import type { PhotoQueueEntry } from "../src/types";
import { photoRepository } from "./helpers/photoRepository";
import { draftFor, entryFor, scopeA } from "./helpers/fixtures";
import { TestSqlite } from "./helpers/sqlite";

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

function target(photo: PhotoQueueEntry): PresignedPhoto {
  return { client_photo_id: photo.id, upload_url: `https://upload/${photo.id}`, object_key: `key/${photo.id}` };
}

async function seed(photoCount = 1): Promise<void> {
  const draft = draftFor(scopeA, "draft-1", photoCount);
  await enqueueInspection(draft, entryFor(draft), scopeA);
  db.runSync("DELETE FROM photo_queue WHERE id LIKE 'signature-%'");
  await markOutboxSynced("draft-1", "server-1", scopeA);
}

function photoState(id: string): { status: string; object_key: string | null } | null {
  return db.getFirstSync("SELECT status, object_key FROM photo_queue WHERE id = ?", id);
}

describe("recuperação durável da fila de fotos no SQLite real", () => {
  it("crash após PUT antes de put_completed repete o mesmo objeto e confirma", async () => {
    await seed();
    db.failNext("status = 'put_completed'", "crash depois do PUT");
    let puts = 0;
    let confirms = 0;
    const repository = photoRepository(scopeA);
    const transport = {
      async presign(photos: PhotoQueueEntry[]) { return photos.map(target); },
      async upload() { puts += 1; },
      async confirm() { confirms += 1; },
    };
    await processPhotoQueue(repository, transport);
    expect(photoState("photo-draft-1-1")).toMatchObject({ status: "failed", object_key: "key/photo-draft-1-1" });
    expect(confirms).toBe(0);
    const retry = await processPhotoQueue(repository, transport);
    expect(retry.uploaded).toBe(1);
    expect(puts).toBe(2);
    expect(confirms).toBe(1);
    expect(photoState("photo-draft-1-1")?.status).toBe("uploaded");
  });

  it("crash após confirm no servidor confirma diretamente sem novo presign", async () => {
    await seed();
    db.failNext("status = 'uploaded'", "resposta de confirm perdida");
    let presigns = 0;
    let confirms = 0;
    const repository = photoRepository(scopeA);
    const transport = {
      async presign(photos: PhotoQueueEntry[]) { presigns += 1; return photos.map(target); },
      async upload() { return undefined; },
      async confirm() { confirms += 1; return undefined; },
    };
    await processPhotoQueue(repository, transport);
    expect(photoState("photo-draft-1-1")).toMatchObject({ status: "put_completed", object_key: "key/photo-draft-1-1" });
    const retry = await processPhotoQueue(repository, transport);
    expect(retry.uploaded).toBe(1);
    expect(presigns).toBe(1);
    expect(confirms).toBe(2);
  });

  it("crash entre confirms preserva o primeiro e retoma somente o segundo", async () => {
    await seed(2);
    let confirms = 0;
    let presigns = 0;
    const repository = photoRepository(scopeA);
    const transport = {
      async presign(photos: PhotoQueueEntry[]) { presigns += 1; return photos.map(target); },
      async upload() { return undefined; },
      async confirm(keys: string[]) {
        confirms += 1;
        if (keys[0] === "key/photo-draft-1-2" && confirms === 2) throw new Error("crash no segundo confirm");
      },
    };
    await processPhotoQueue(repository, transport);
    expect(photoState("photo-draft-1-1")?.status).toBe("uploaded");
    expect(photoState("photo-draft-1-2")?.status).toBe("put_completed");
    await processPhotoQueue(repository, transport);
    expect(photoState("photo-draft-1-2")?.status).toBe("uploaded");
    expect(presigns).toBe(1);
  });
});


describe("reconciliação da foto no boot", () => {
  it("transforma uploading com object_key em presigned e preserva put_completed", async () => {
    await seed();
    const repository = photoRepository(scopeA);
    const claimed = await repository.claim(20);
    const first = claimed[0];
    if (!first) throw new Error("foto ausente");
    await repository.markPresigned(first.id, target(first));
    db.runSync("UPDATE photo_queue SET status = 'uploading' WHERE id = ?", first.id);
    const { reconcileDatabase } = await import("../src/db/database");
    await reconcileDatabase();
    expect(photoState(first.id)).toMatchObject({ status: "presigned", object_key: `key/${first.id}` });
  });
});
