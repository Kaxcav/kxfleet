import type { PhotoQueueEntry } from "../types";
import { queueEntryProblem } from "./uploadStrategy";

export interface PresignedPhoto {
  client_photo_id?: string;
  upload_url: string;
  object_key: string;
  headers?: Record<string, string>;
}

export interface PhotoRepository {
  claim(limit: number): Promise<PhotoQueueEntry[]>;
  markPresigned(id: string, target: PresignedPhoto): Promise<void>;
  markPutCompleted(id: string, objectKey: string): Promise<void>;
  markConfirmationPending(id: string, objectKey: string, message: string): Promise<void>;
  markUploaded(id: string, objectKey: string): Promise<void>;
  markFailed(id: string, message: string): Promise<void>;
}

export interface PhotoTransport {
  presign(photos: PhotoQueueEntry[]): Promise<PresignedPhoto[]>;
  upload(photo: PhotoQueueEntry, target: PresignedPhoto): Promise<void>;
  confirm(objectKeys: string[]): Promise<void>;
}

export async function processPhotoQueue(
  repository: PhotoRepository,
  transport: PhotoTransport,
  online = true,
): Promise<{ uploaded: number; failed: number; skipped: boolean }> {
  if (!online) return { uploaded: 0, failed: 0, skipped: true };
  const claimed = await repository.claim(20);
  if (claimed.length === 0) return { uploaded: 0, failed: 0, skipped: false };

  // Tipo ou tamanho fora do que o servidor aceita: falha aqui, com motivo, em vez de gastar presign e PUT.
  const photos: PhotoQueueEntry[] = [];
  let failed = 0;
  for (const photo of claimed) {
    const problem = photo.status === "put_completed" ? undefined : queueEntryProblem(photo);
    if (problem) {
      failed += 1;
      await repository.markFailed(photo.id, problem);
    } else photos.push(photo);
  }
  if (photos.length === 0) return { uploaded: 0, failed, skipped: false };

  const needsPresign = photos.filter((photo) => photo.status !== "put_completed");
  const targets = new Map<string, PresignedPhoto>();
  const presignFailed = new Set<string>();
  if (needsPresign.length > 0) {
    try {
      const presigned = await transport.presign(needsPresign);
      for (const target of presigned) {
        if (target.client_photo_id) targets.set(target.client_photo_id, target);
      }
      for (const photo of needsPresign) {
        const target = targets.get(photo.id);
        if (target) await repository.markPresigned(photo.id, target);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Falha ao preparar o envio das fotos.";
      await Promise.all(needsPresign.map(async (photo) => {
        presignFailed.add(photo.id);
        await repository.markFailed(photo.id, message);
      }));
      failed += needsPresign.length;
    }
  }

  let uploaded = 0;
  for (const photo of photos) {
    if (presignFailed.has(photo.id)) continue;
    let objectKey = photo.objectKey;
    let putCompleted = photo.status === "put_completed";
    try {
      if (!putCompleted) {
        const target = targets.get(photo.id);
        if (!target) {
          failed += 1;
          await repository.markFailed(photo.id, "O servidor não devolveu a URL desta foto.");
          continue;
        }
        await transport.upload(photo, target);
        objectKey = target.object_key;
        // Este estado é persistido antes do confirm. Se o app morrer depois do
        // PUT, a retomada confirma a chave conhecida sem pedir outro presign.
        await repository.markPutCompleted(photo.id, objectKey);
        putCompleted = true;
      }
      if (!objectKey) throw new Error("A foto não possui object_key persistida.");
      if (putCompleted) {
        await transport.confirm([objectKey]);
        await repository.markUploaded(photo.id, objectKey);
        uploaded += 1;
      }
    } catch (error) {
      failed += 1;
      const message = error instanceof Error ? error.message : "Falha no upload da foto.";
      if (putCompleted && objectKey) await repository.markConfirmationPending(photo.id, objectKey, message);
      else await repository.markFailed(photo.id, message);
    }
  }
  return { uploaded, failed, skipped: false };
}
