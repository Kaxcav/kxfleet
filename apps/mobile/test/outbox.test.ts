import { describe, expect, it } from "vitest";

import { backoffDelay, processOutbox, type OutboxRepository } from "../src/sync/outboxCore";
import type { OutboxEntry, SyncBatchResult, SyncChecklist } from "../src/types";

function entry(id: string): OutboxEntry {
  return {
    clientId: id,
    clientBatchId: "batch-1",
    payload: { client_id: id, payload_hash: "hash" } as SyncChecklist,
    status: "syncing",
    attempts: 0,
    nextAttemptAt: 0,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  };
}

function repository(entries: OutboxEntry[]): OutboxRepository {
  return {
    async claimBatch() { return entries.filter((item) => item.status === "syncing"); },
    async markSynced(clientId, serverId) {
      const item = entries.find((candidate) => candidate.clientId === clientId);
      if (item) { item.status = "synced"; item.serverId = serverId; }
    },
    async markRejected(clientId, code, message) {
      const item = entries.find((candidate) => candidate.clientId === clientId);
      if (item) { item.status = "rejected"; item.errorCode = code; item.errorMessage = message; }
    },
    async markFailed(clientId, attempts, nextAttemptAt, message) {
      const item = entries.find((candidate) => candidate.clientId === clientId);
      if (item) { item.status = "failed"; item.attempts = attempts; item.nextAttemptAt = nextAttemptAt; item.errorMessage = message; }
    },
    async markQueued(clientId) {
      const item = entries.find((candidate) => candidate.clientId === clientId);
      if (item) item.status = "queued";
    },
  };
}

describe("outbox", () => {
  it("aplica aceite e rejeição terminal no mesmo lote sem reenviar", async () => {
    const entries = [entry("a"), entry("b")];
    const repo = repository(entries);
    let calls = 0;
    const transport = {
      async send(batchId: string, sent: OutboxEntry[]): Promise<SyncBatchResult> {
        calls += 1;
        expect(batchId).toBe("batch-1");
        expect(sent).toHaveLength(2);
        return {
          accepted: [{ client_id: "a", id: "server-a", result: "approved" }],
          rejected: [{ client_id: "b", code: "invalid_item", message: "Item inválido" }],
        };
      },
    };
    const first = await processOutbox(repo, transport);
    expect(first).toMatchObject({ accepted: 1, rejected: 1, failed: 0 });
    expect(entries[0]?.status).toBe("synced");
    expect(entries[1]).toMatchObject({ status: "rejected", errorCode: "invalid_item" });
    const second = await processOutbox(repo, transport);
    expect(second.sent).toBe(0);
    expect(calls).toBe(1);
  });

  it("faz backoff com jitter e mantém o lote para retry idempotente", async () => {
    const entries = [entry("a")];
    const repo = repository(entries);
    const result = await processOutbox(repo, { async send() { throw new Error("sem rede"); } }, {
      now: () => 10_000,
      random: () => 0.5,
    });
    expect(result.failed).toBe(1);
    expect(entries[0]).toMatchObject({ status: "failed", attempts: 1, nextAttemptAt: 11_100, clientBatchId: "batch-1" });
  });

  it("não marca falha quando o app está offline", async () => {
    const entries = [entry("a")];
    const result = await processOutbox(repository(entries), { async send() { throw new Error("não deve chamar"); } }, { online: false });
    expect(result.skipped).toBe(true);
    expect(entries[0]?.attempts).toBe(0);
  });

  it("recusa resposta parcial ou com checklist desconhecido", async () => {
    const entries = [entry("a"), entry("b")];
    const result = await processOutbox(repository(entries), {
      async send() { return { accepted: [{ client_id: "a", id: "server-a", result: "approved" }], rejected: [] }; },
    });
    expect(result.failed).toBe(2);
    expect(entries.every((item) => item.status === "failed")).toBe(true);
  });
});

describe("backoffDelay", () => {
  it("cresce de 1 s e limita em 5 min incluindo jitter", () => {
    expect(backoffDelay(1, 0)).toBe(1000);
    expect(backoffDelay(1, 0.5)).toBe(1100);
    expect(backoffDelay(2, 1)).toBe(2400);
    expect(backoffDelay(20, 1)).toBe(300000);
  });
});
