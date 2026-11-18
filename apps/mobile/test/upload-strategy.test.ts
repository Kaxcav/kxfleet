import { describe, expect, it } from "vitest";

import { processPhotoQueue, type PhotoRepository } from "../src/sync/photoQueueCore";
import { queueEntryProblem, uploadStrategy } from "../src/sync/uploadStrategy";
import type { PhotoQueueEntry } from "../src/types";

const MIB = 1024 * 1024;
const entry = (id: string, extra: Partial<PhotoQueueEntry> = {}): PhotoQueueEntry => ({
  id, checklistId: "c", itemCode: "v", uri: "file:///v.mp4", bytes: 5 * MIB, sha256: "a".repeat(64), contentType: "video/mp4", status: "queued", attempts: 0, ...extra,
});

describe("estratégia de upload", () => {
  it("data: vai por Blob; file:/content: por streaming nativo", () => {
    expect(uploadStrategy("data:image/webp;base64,AA==")).toBe("blob");
    expect(uploadStrategy("file:///data/user/0/app/media/x.mp4")).toBe("file");
    expect(uploadStrategy("content://media/external/video/1")).toBe("file");
  });

  it("confere tipo e tamanho por tipo antes do presign", () => {
    expect(queueEntryProblem(entry("a"))).toBeUndefined();
    expect(queueEntryProblem(entry("a", { contentType: "video/mp4", bytes: 50 * MIB + 1 }))).toContain("50 MiB");
    expect(queueEntryProblem(entry("a", { contentType: "application/pdf", bytes: 15 * MIB }))).toBeUndefined();
    expect(queueEntryProblem(entry("a", { contentType: "application/pdf", bytes: 15 * MIB + 1 }))).toContain("15 MiB");
    expect(queueEntryProblem(entry("a", { contentType: "image/png", bytes: 2 * MIB + 1 }))).toContain("2 MiB");
    expect(queueEntryProblem(entry("a", { contentType: "image/gif" as PhotoQueueEntry["contentType"] }))).toContain("não suportado");
  });
});

describe("fila com os tipos novos", () => {
  function repo(items: PhotoQueueEntry[], calls: string[]): PhotoRepository {
    return {
      async claim() { return items; },
      async markPresigned(id) { calls.push(`presigned:${id}`); },
      async markPutCompleted(id) { calls.push(`put:${id}`); },
      async markConfirmationPending(id) { calls.push(`pending:${id}`); },
      async markUploaded(id) { calls.push(`uploaded:${id}`); },
      async markFailed(id, message) { calls.push(`failed:${id}:${message}`); },
    };
  }

  it("envia vídeo e PDF com o content type correto no presign e recusa o que passa do limite sem presign", async () => {
    const calls: string[] = [];
    const presigned: Array<{ id: string; contentType: string }> = [];
    const items = [entry("video"), entry("pdf", { contentType: "application/pdf", uri: "file:///a.pdf", bytes: MIB }), entry("grande", { bytes: 60 * MIB })];
    const result = await processPhotoQueue(repo(items, calls), {
      async presign(photos) {
        photos.forEach((photo) => presigned.push({ id: photo.id, contentType: photo.contentType }));
        return photos.map((photo) => ({ client_photo_id: photo.id, upload_url: "https://u", object_key: `k-${photo.id}` }));
      },
      async upload() { calls.push("PUT"); },
      async confirm() { calls.push("confirm"); },
    });
    expect(presigned).toEqual([{ id: "video", contentType: "video/mp4" }, { id: "pdf", contentType: "application/pdf" }]);
    expect(result).toMatchObject({ uploaded: 2, failed: 1 });
    expect(calls.find((call) => call.startsWith("failed:grande"))).toContain("50 MiB");
  });

  it("só entradas inválidas: não chama presign", async () => {
    const calls: string[] = [];
    const result = await processPhotoQueue(repo([entry("x", { bytes: 99 * MIB })], calls), {
      async presign() { calls.push("presign"); return []; },
      async upload() { calls.push("PUT"); },
      async confirm() { calls.push("confirm"); },
    });
    expect(result).toEqual({ uploaded: 0, failed: 1, skipped: false });
    expect(calls).not.toContain("presign");
  });
});
