import { validSession } from "../api/session";
import { runOutbox } from "./outbox";
import { runPhotoQueue } from "./photoQueue";
import { syncReference } from "./referenceSync";

export async function synchronize(online: boolean, reference = false): Promise<void> {
  if (!online || !await validSession()) return;
  await runOutbox(true);
  await runPhotoQueue(true);
  if (reference) await syncReference();
}
