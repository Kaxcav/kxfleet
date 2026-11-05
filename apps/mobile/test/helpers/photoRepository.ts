import {
  claimPhotos,
  markPhotoConfirmationPending,
  markPhotoFailed,
  markPhotoPresigned,
  markPhotoPutCompleted,
  markPhotoUploaded,
} from "../../src/db/database";
import type { DataScope } from "../../src/db/scope";
import type { PhotoRepository } from "../../src/sync/photoQueueCore";

export function photoRepository(scope: DataScope): PhotoRepository {
  return {
    claim: (limit) => claimPhotos(limit, scope),
    markPresigned: (id, target) => markPhotoPresigned(id, target, scope),
    markPutCompleted: (id, key) => markPhotoPutCompleted(id, key, scope),
    markConfirmationPending: (id, key, message) => markPhotoConfirmationPending(id, key, message, scope),
    markUploaded: (id, key) => markPhotoUploaded(id, key, scope),
    markFailed: (id, message) => markPhotoFailed(id, message, scope),
  };
}
