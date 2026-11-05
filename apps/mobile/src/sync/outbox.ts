import { api, apiError } from "../api/client";
import { getSession } from "../api/session";
import {
  claimOutboxBatch,
  markOutboxFailed,
  markOutboxQueued,
  markOutboxRejected,
  markOutboxSynced,
} from "../db/database";
import { processOutbox, type OutboxRunResult } from "./outboxCore";

export async function runOutbox(online = true): Promise<OutboxRunResult> {
  return processOutbox(
    {
      claimBatch: claimOutboxBatch,
      markSynced: markOutboxSynced,
      markRejected: markOutboxRejected,
      markFailed: markOutboxFailed,
      markQueued: markOutboxQueued,
    },
    {
      async send(clientBatchId, entries) {
        const deviceId = getSession()?.deviceId;
        if (!deviceId) throw new Error("Sessão ou dispositivo não identificado.");
        const { data, error } = await api.POST("/sync/batches", {
          body: {
            client_batch_id: clientBatchId,
            device_id: deviceId,
            checklists: entries.map((entry) => entry.payload),
          },
        });
        if (error || !data) throw apiError(error, "Falha ao sincronizar o lote.");
        return data;
      },
    },
    { online },
  );
}
