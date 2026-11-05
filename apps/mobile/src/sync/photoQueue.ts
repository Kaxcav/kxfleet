import { api, apiError } from "../api/client";
import { claimPhotos, markPhotoFailed, markPhotoUploaded } from "../db/database";
import type { PhotoQueueEntry } from "../types";
import { processPhotoQueue } from "./photoQueueCore";

async function readPhoto(uri: string): Promise<Blob> {
  const response = await fetch(uri);
  if (!response.ok) throw new Error("Não foi possível ler o arquivo local da foto.");
  return response.blob();
}

export async function runPhotoQueue(online = true): Promise<{ uploaded: number; failed: number; skipped: boolean }> {
  return processPhotoQueue(
    { claim: claimPhotos, markUploaded: markPhotoUploaded, markFailed: markPhotoFailed },
    {
      async presign(photos) {
        const { data, error } = await api.POST("/photos/presign", {
          body: {
            photos: photos.map((photo) => ({
              client_photo_id: photo.id,
              sha256: photo.sha256,
              bytes: photo.bytes,
              content_type: photo.contentType,
            })),
          },
        });
        if (error || !data) throw apiError(error, "Não foi possível preparar o upload das fotos.");
        return data.uploads;
      },
      async upload(photo: PhotoQueueEntry, target) {
        const blob = await readPhoto(photo.uri);
        if (blob.size !== photo.bytes) throw new Error("O tamanho da foto mudou desde a captura.");
        const response = await fetch(target.upload_url, {
          method: "PUT",
          headers: {
            ...target.headers,
            "Content-Type": photo.contentType,
            "Content-Length": String(photo.bytes),
          },
          body: blob,
        });
        if (!response.ok) throw new Error(`O armazenamento recusou a foto (${response.status}).`);
      },
      async confirm(objectKeys) {
        const { error } = await api.POST("/photos/confirm", { body: { object_keys: objectKeys } });
        if (error) throw apiError(error, "Não foi possível confirmar as fotos enviadas.");
      },
    },
    online,
  );
}
