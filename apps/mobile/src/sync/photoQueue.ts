import { api, apiError } from "../api/client";
import { getSession } from "../api/session";
import {
  claimPhotos,
  markPhotoConfirmationPending,
  markPhotoFailed,
  markPhotoPresigned,
  markPhotoPutCompleted,
  markPhotoUploaded,
} from "../db/database";
import { scopeFromSession } from "../db/scope";
import type { PhotoQueueEntry, StoredSession } from "../types";
import { processPhotoQueue } from "./photoQueueCore";

async function readPhoto(uri: string): Promise<Blob> {
  const response = await fetch(uri);
  if (!response.ok) throw new Error("Não foi possível ler o arquivo local da foto.");
  return response.blob();
}

export async function runPhotoQueue(online = true, session: StoredSession | undefined = getSession()): Promise<{ uploaded: number; failed: number; skipped: boolean }> {
  const scope = scopeFromSession(session);
  return processPhotoQueue(
    {
      claim: (limit) => claimPhotos(limit, scope),
      markPresigned: (id, target) => markPhotoPresigned(id, target, scope),
      markPutCompleted: (id, key) => markPhotoPutCompleted(id, key, scope),
      markConfirmationPending: (id, key, message) => markPhotoConfirmationPending(id, key, message, scope),
      markUploaded: (id, key) => markPhotoUploaded(id, key, scope),
      markFailed: (id, message) => markPhotoFailed(id, message, scope),
    },
    {
      async presign(photos) {
        if (scopeFromSession(getSession()).userId !== scope.userId || getSession()?.tenantId !== scope.tenantId || getSession()?.deviceId !== scope.deviceId) {
          throw new Error("A sessão mudou antes do presign. O envio foi interrompido.");
        }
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
        if (getSession()?.user.id !== scope.userId || getSession()?.tenantId !== scope.tenantId || getSession()?.deviceId !== scope.deviceId) {
          throw new Error("A sessão mudou antes da confirmação. O envio foi interrompido.");
        }
        const { error } = await api.POST("/photos/confirm", { body: { object_keys: objectKeys } });
        if (error) throw apiError(error, "Não foi possível confirmar as fotos enviadas.");
      },
    },
    online,
  );
}
