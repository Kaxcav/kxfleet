import { validSession } from "../api/session";
import { getMeta } from "../db/database";
import { scopeFromSession } from "../db/scope";
import type { StoredSession } from "../types";
import { runOutbox } from "./outbox";
import { runPhotoQueue } from "./photoQueue";
import { syncReference } from "./referenceSync";
import { decideReference, type ReferenceRequest } from "./syncPolicy";

/** Quando cada conta baixou a referência com sucesso nesta abertura do aplicativo. */
const lastReferenceAt = new Map<string, number>();

function scopeKey(session: StoredSession): string {
  const scope = scopeFromSession(session);
  return `${scope.userId}:${scope.tenantId}`;
}

/**
 * Envia a fila (checklists e fotos) e, se pedido, atualiza a referência.
 * `reference`: false = não mexe; true = pedido da pessoa (completa); "delta" = automático (só o que mudou).
 * A decisão de completa ou parcial está em `decideReference` (syncPolicy.ts).
 */
export async function synchronize(online: boolean, reference: ReferenceRequest = false): Promise<void> {
  if (!online) return;
  const session = await validSession();
  if (!session) return;
  await runOutbox(true, session);
  await runPhotoQueue(true, session);
  if (reference === false) return;
  const key = scopeKey(session);
  const hasCursor = (await getMeta("reference_cursor", scopeFromSession(session))) !== undefined;
  const mode = decideReference({ requested: reference, hasCursor, lastReferenceAt: lastReferenceAt.get(key), now: Date.now() });
  if (mode === "none") return;
  await syncReference(mode === "full", session);
  lastReferenceAt.set(key, Date.now());
}
