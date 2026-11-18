import { api, apiError } from "../api/client";
import { getSession } from "../api/session";
import {
  claimOutboxBatch,
  markOutboxFailed,
  markOutboxQueued,
  markOutboxRejected,
  markOutboxSynced,
} from "../db/database";
import { sameScope, scopeFromSession } from "../db/scope";
import type { StoredSession } from "../types";
import { processOutbox, type OutboxRunResult } from "./outboxCore";

export async function runOutbox(online = true, session: StoredSession | undefined = getSession()): Promise<OutboxRunResult> {
  const scope = scopeFromSession(session);
  return processOutbox(
    {
      claimBatch: (limit, now) => claimOutboxBatch(limit, now, scope),
      markSynced: (id, serverId) => markOutboxSynced(id, serverId, scope),
      markRejected: (id, code, message) => markOutboxRejected(id, code, message, scope),
      markFailed: (id, attempts, next, message) => markOutboxFailed(id, attempts, next, message, scope),
      markQueued: (id) => markOutboxQueued(id, scope),
    },
    {
      async send(clientBatchId, entries) {
        if (!sameScope(scopeFromSession(getSession()), scope)) {
          throw new Error("A sessão/dispositivo mudou antes do envio. O lote foi interrompido.");
        }
        const { data, error } = await api.POST("/sync/batches", {
          body: {
            client_batch_id: clientBatchId,
            device_id: scope.deviceId,
            checklists: entries.map((entry) => entry.payload),
          },
        });
        if (error || !data) throw apiError(error, "Não foi possível enviar agora. Tente de novo em instantes.");
        return data;
      },
    },
    { online },
  );
}
