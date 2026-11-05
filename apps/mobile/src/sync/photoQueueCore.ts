import type { PhotoQueueEntry } from "../types";

export interface PresignedPhoto {
  client_photo_id?: string;
  upload_url: string;
  object_key: string;
  headers?: Record<string, string>;
}

export interface PhotoRepository {
  claim(limit: number): Promise<PhotoQueueEntry[]>;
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
  const photos = await repository.claim(20);
  if (photos.length === 0) return { uploaded: 0, failed: 0, skipped: false };

  let targets: PresignedPhoto[];
  try {
    targets = await transport.presign(photos);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Falha ao preparar o envio das fotos.";
    await Promise.all(photos.map((photo) => repository.markFailed(photo.id, message)));
    return { uploaded: 0, failed: photos.length, skipped: false };
  }

  const byId = new Map(targets.map((target) => [target.client_photo_id, target]));
  const uploaded: Array<{ photo: PhotoQueueEntry; target: PresignedPhoto }> = [];
  let failed = 0;
  for (const photo of photos) {
    const target = byId.get(photo.id);
    if (!target) {
      failed += 1;
      await repository.markFailed(photo.id, "O servidor não devolveu a URL desta foto.");
      continue;
    }
    try {
      await transport.upload(photo, target);
      uploaded.push({ photo, target });
    } catch (error) {
      failed += 1;
      await repository.markFailed(photo.id, error instanceof Error ? error.message : "Falha no upload.");
    }
  }

  if (uploaded.length > 0) {
    try {
      await transport.confirm(uploaded.map(({ target }) => target.object_key));
      await Promise.all(uploaded.map(({ photo, target }) => repository.markUploaded(photo.id, target.object_key)));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Falha ao confirmar as fotos.";
      await Promise.all(uploaded.map(({ photo }) => repository.markFailed(photo.id, message)));
      failed += uploaded.length;
      return { uploaded: 0, failed, skipped: false };
    }
  }
  return { uploaded: uploaded.length, failed, skipped: false };
}
