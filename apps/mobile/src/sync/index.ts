import { validSession } from "../api/session";
import { runOutbox } from "./outbox";
import { runPhotoQueue } from "./photoQueue";
import { syncReference } from "./referenceSync";

export async function synchronize(online: boolean, reference = false): Promise<void> {
  if (!online) return;
  const session = await validSession();
  if (!session) return;
  await runOutbox(true, session);
  await runPhotoQueue(true, session);
  if (reference) await syncReference(false, session);
}
