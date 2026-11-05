import { describe, expect, it } from "vitest";

import { processPhotoQueue } from "../src/sync/photoQueueCore";
import type { PhotoQueueEntry } from "../src/types";

const photo: PhotoQueueEntry = {
  id: "photo-1",
  checklistId: "checklist-1",
  itemCode: "freio",
  uri: "file://photo",
  bytes: 100,
  sha256: "a".repeat(64),
  contentType: "image/webp",
  status: "uploading",
  attempts: 0,
};

describe("fila de fotos", () => {
  it("faz PUT antes de confirmar e marca uploaded", async () => {
    const calls: string[] = [];
    const result = await processPhotoQueue(
      {
        async claim() { return [photo]; },
        async markUploaded(id, key) { calls.push(`uploaded:${id}:${key}`); },
        async markFailed() { calls.push("failed"); },
      },
      {
        async presign() { calls.push("presign"); return [{ client_photo_id: photo.id, upload_url: "https://upload", object_key: "key" }]; },
        async upload() { calls.push("put"); },
        async confirm() { calls.push("confirm"); },
      },
    );
    expect(result.uploaded).toBe(1);
    expect(calls).toEqual(["presign", "put", "confirm", "uploaded:photo-1:key"]);
  });

  it("não confirma quando o PUT falha", async () => {
    let confirmed = false;
    let failed = false;
    const result = await processPhotoQueue(
      {
        async claim() { return [photo]; },
        async markUploaded() { throw new Error("não deve marcar"); },
        async markFailed() { failed = true; },
      },
      {
        async presign() { return [{ client_photo_id: photo.id, upload_url: "https://upload", object_key: "key" }]; },
        async upload() { throw new Error("PUT 503"); },
        async confirm() { confirmed = true; },
      },
    );
    expect(result.failed).toBe(1);
    expect(failed).toBe(true);
    expect(confirmed).toBe(false);
  });
});
