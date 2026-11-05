import type { OutboxEntry, SyncBatchResult } from "../types";

export const OUTBOX_BATCH_SIZE = 20;
export const OUTBOX_MAX_BACKOFF_MS = 5 * 60 * 1000;

export interface OutboxRepository {
  claimBatch(limit: number, now: number): Promise<OutboxEntry[]>;
  markSynced(clientId: string, serverId: string): Promise<void>;
  markRejected(clientId: string, code: string, message: string): Promise<void>;
  markFailed(clientId: string, attempts: number, nextAttemptAt: number, message: string): Promise<void>;
  markQueued(clientId: string): Promise<void>;
}

export interface SyncTransport {
  send(clientBatchId: string, entries: OutboxEntry[]): Promise<SyncBatchResult>;
}

export interface OutboxRunResult {
  sent: number;
  accepted: number;
  rejected: number;
  failed: number;
  skipped: boolean;
}

export function backoffDelay(attempts: number, random = Math.random()): number {
  const exponent = Math.max(0, Math.min(attempts - 1, 8));
  const base = Math.min(OUTBOX_MAX_BACKOFF_MS, 1000 * 2 ** exponent);
  const jitter = Math.floor(base * 0.2 * Math.max(0, Math.min(random, 1)));
  return Math.min(OUTBOX_MAX_BACKOFF_MS, base + jitter);
}

export function validateBatchResult(entries: OutboxEntry[], result: SyncBatchResult): void {
  const ids = new Set(entries.map((entry) => entry.clientId));
  const returned = [...result.accepted, ...result.rejected];
  if (returned.length !== entries.length || new Set(returned.map((item) => item.client_id)).size !== entries.length) {
    throw new Error("O servidor devolveu um resultado incompleto ou duplicado.");
  }
  if (returned.some((item) => !ids.has(item.client_id))) {
    throw new Error("O servidor devolveu um checklist desconhecido.");
  }
}

let running = false;

export async function processOutbox(
  repository: OutboxRepository,
  transport: SyncTransport,
  options: { now?: () => number; random?: () => number; online?: boolean } = {},
): Promise<OutboxRunResult> {
  if (running || options.online === false) {
    return { sent: 0, accepted: 0, rejected: 0, failed: 0, skipped: true };
  }
  running = true;
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;
  try {
    const entries = await repository.claimBatch(OUTBOX_BATCH_SIZE, now());
    if (entries.length === 0) {
      return { sent: 0, accepted: 0, rejected: 0, failed: 0, skipped: false };
    }
    const batchId = entries[0]?.clientBatchId;
    if (!batchId || entries.some((entry) => entry.clientBatchId !== batchId)) {
      throw new Error("O lote local não possui um client_batch_id único.");
    }

    try {
      const result = await transport.send(batchId, entries);
      validateBatchResult(entries, result);
      for (const accepted of result.accepted) {
        await repository.markSynced(accepted.client_id, accepted.id);
      }
      for (const rejected of result.rejected) {
        await repository.markRejected(rejected.client_id, rejected.code, rejected.message);
      }
      return {
        sent: entries.length,
        accepted: result.accepted.length,
        rejected: result.rejected.length,
        failed: 0,
        skipped: false,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Falha desconhecida na sincronização.";
      await Promise.all(entries.map(async (entry) => {
        const attempts = entry.attempts + 1;
        await repository.markFailed(entry.clientId, attempts, now() + backoffDelay(attempts, random()), message);
      }));
      return { sent: entries.length, accepted: 0, rejected: 0, failed: entries.length, skipped: false };
    }
  } finally {
    running = false;
  }
}
