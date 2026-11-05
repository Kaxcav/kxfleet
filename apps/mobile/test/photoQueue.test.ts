import { describe, expect, it } from "vitest";

import { processPhotoQueue, type PhotoRepository } from "../src/sync/photoQueueCore";
import type { PhotoQueueEntry } from "../src/types";

const photo: PhotoQueueEntry = {
  id: "photo-1",
  checklistId: "checklist-1",
  itemCode: "freio",
  uri: "data:image/webp;base64,AA==",
  bytes: 100,
  sha256: "a".repeat(64),
  contentType: "image/webp",
  status: "queued",
  attempts: 0,
};

function repository(calls: string[]): PhotoRepository {
  return {
    async claim() { return [photo]; },
    async markPresigned(id, target) { calls.push(`presigned:${id}:${target.object_key}`); },
    async markPutCompleted(id, key) { calls.push(`put:${id}:${key}`); },
    async markConfirmationPending(id, key) { calls.push(`pending:${id}:${key}`); },
    async markUploaded(id, key) { calls.push(`uploaded:${id}:${key}`); },
    async markFailed() { calls.push("failed"); },
  };
}

describe("fila de fotos", () => {
  it("persiste presign e PUT antes de confirmar", async () => {
    const calls: string[] = [];
    const result = await processPhotoQueue(repository(calls), {
      async presign() { calls.push("presign"); return [{ client_photo_id: photo.id, upload_url: "https://upload", object_key: "key" }]; },
      async upload() { calls.push("PUT"); },
      async confirm() { calls.push("confirm"); },
    });
    expect(result.uploaded).toBe(1);
    expect(calls).toEqual(["presign", "presigned:photo-1:key", "PUT", "put:photo-1:key", "confirm", "uploaded:photo-1:key"]);
  });

  it("não confirma quando o PUT falha", async () => {
    const calls: string[] = [];
    const result = await processPhotoQueue(repository(calls), {
      async presign() { return [{ client_photo_id: photo.id, upload_url: "https://upload", object_key: "key" }]; },
      async upload() { throw new Error("PUT 503"); },
      async confirm() { calls.push("confirm"); },
    });
    expect(result.failed).toBe(1);
    expect(calls).toContain("failed");
    expect(calls).not.toContain("confirm");
  });

  it("registro put_completed pula presign e PUT", async () => {
    const calls: string[] = [];
    const repo = repository(calls);
    repo.claim = async () => [{ ...photo, status: "put_completed", objectKey: "key" }];
    const result = await processPhotoQueue(repo, {
      async presign() { calls.push("presign"); return []; },
      async upload() { calls.push("PUT"); },
      async confirm() { calls.push("confirm"); },
    });
    expect(result.uploaded).toBe(1);
    expect(calls).toEqual(["confirm", "uploaded:photo-1:key"]);
  });
});


describe("falha de presign em lote", () => {
  it("marca cada foto somente uma vez", async () => {
    const calls: string[] = [];
    const result = await processPhotoQueue(repository(calls), {
      async presign() { throw new Error("presign 503"); },
      async upload() { calls.push("PUT"); },
      async confirm() { calls.push("confirm"); },
    });
    expect(result.failed).toBe(1);
    expect(calls.filter((call) => call === "failed")).toHaveLength(1);
    expect(calls).not.toContain("PUT");
  });
});
