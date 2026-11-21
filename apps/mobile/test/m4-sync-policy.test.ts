import { describe, expect, it } from "vitest";

import { createSyncScheduler } from "../src/sync/scheduler";
import {
  REFERENCE_AUTO_MIN_INTERVAL_MS,
  REFERENCE_RECENT_MS,
  RETRY_MAX_MS,
  canSyncNow,
  decideReference,
  isCursorRejected,
  pendingWork,
  retryDelayMs,
} from "../src/sync/syncPolicy";

const now = 1_000_000_000;

describe("referência: completa ou só o que mudou", () => {
  it("primeiro uso da conta (sem cursor) baixa tudo, em qualquer pedido", () => {
    expect(decideReference({ requested: "delta", hasCursor: false, now })).toBe("full");
    expect(decideReference({ requested: true, hasCursor: false, now })).toBe("full");
  });
  it("sem pedido nenhum, não baixa nada", () => {
    expect(decideReference({ requested: false, hasCursor: true, now })).toBe("none");
    expect(decideReference({ requested: false, hasCursor: false, now })).toBe("none");
  });
  it("abrir/voltar para o app (automático) com cursor baixa só o que mudou", () => {
    expect(decideReference({ requested: "delta", hasCursor: true, now })).toBe("delta");
    expect(decideReference({ requested: "delta", hasCursor: true, lastReferenceAt: now - REFERENCE_AUTO_MIN_INTERVAL_MS - 1, now })).toBe("delta");
  });
  it("voltar para a frente várias vezes seguidas não consulta a referência de novo", () => {
    expect(decideReference({ requested: "delta", hasCursor: true, lastReferenceAt: now - 60_000, now })).toBe("none");
  });
  it("Atualizar dados (pedido da pessoa) força a completa", () => {
    expect(decideReference({ requested: true, hasCursor: true, now })).toBe("full");
    expect(decideReference({ requested: true, hasCursor: true, lastReferenceAt: now - REFERENCE_RECENT_MS - 1, now })).toBe("full");
  });
  it("pedido da pessoa logo depois de baixar (abertura + PIN) não baixa tudo duas vezes", () => {
    expect(decideReference({ requested: true, hasCursor: true, lastReferenceAt: now - 10_000, now })).toBe("delta");
  });
  it("cursor recusado pelo servidor volta para a completa", () => {
    for (const status of [400, 404, 409, 410, 422]) expect(isCursorRejected(status)).toBe(true);
    for (const status of [undefined, 200, 401, 500, 503]) expect(isCursorRejected(status)).toBe(false);
  });
});

describe("quando sincronizar", () => {
  it("só com internet, aplicativo na frente e conta ativa", () => {
    expect(canSyncNow({ online: true, active: true, hasScope: true })).toBe(true);
    expect(canSyncNow({ online: false, active: true, hasScope: true })).toBe(false);
    expect(canSyncNow({ online: true, active: false, hasScope: true })).toBe(false);
    expect(canSyncNow({ online: true, active: true, hasScope: false })).toBe(false);
  });
  it("recusados (atenção) não contam como trabalho a enviar", () => {
    expect(pendingWork({ checklists: 2, photos: 3 })).toBe(5);
    expect(pendingWork({ checklists: 0, photos: 0 })).toBe(0);
  });
  it("espera cresce 15 s, 30 s, 60 s... e para em 5 min", () => {
    expect(retryDelayMs(1, 0)).toBe(15_000);
    expect(retryDelayMs(2, 0)).toBe(30_000);
    expect(retryDelayMs(3, 0)).toBe(60_000);
    expect(retryDelayMs(50, 1)).toBe(RETRY_MAX_MS);
    expect(retryDelayMs(1, 1)).toBe(18_000);
  });
});

function harness(options: { pending: number[]; canRun?: () => boolean; failRun?: boolean }) {
  const timers: Array<{ fn: () => void; ms: number; cleared: boolean }> = [];
  const runs: unknown[] = [];
  const pendings = [...options.pending];
  let last = pendings[pendings.length - 1] ?? 0;
  const scheduler = createSyncScheduler({
    canRun: options.canRun ?? (() => true),
    isBusy: () => false,
    run: async (reference) => {
      runs.push(reference);
      if (options.failRun) throw new Error("sem sinal");
    },
    pending: async () => {
      last = pendings.length > 0 ? (pendings.shift() as number) : last;
      return last;
    },
    random: () => 0,
    setTimer: (fn, ms) => {
      const timer = { fn, ms, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimer: (handle) => { (handle as { cleared: boolean }).cleared = true; },
  });
  const live = () => timers.filter((timer) => !timer.cleared);
  return { scheduler, timers, runs, live };
}

describe("agendador do envio", () => {
  it("fila vazia: não chama o servidor e não agenda nada (antes: 4 vezes por minuto)", async () => {
    const h = harness({ pending: [0] });
    await h.scheduler.kick();
    expect(h.runs).toHaveLength(0);
    expect(h.live()).toHaveLength(0);
  });
  it("fila vazia mas pedido de referência: roda uma vez e não agenda", async () => {
    const h = harness({ pending: [0, 0] });
    await h.scheduler.kick({ reference: "delta" });
    expect(h.runs).toEqual(["delta"]);
    expect(h.live()).toHaveLength(0);
  });
  it("falhas seguidas esperam cada vez mais, até 5 min", async () => {
    const h = harness({ pending: [1], failRun: true });
    await h.scheduler.kick();
    await h.scheduler.kick();
    await h.scheduler.kick();
    expect(h.timers.map((timer) => timer.ms)).toEqual([15_000, 30_000, 60_000]);
    expect(h.scheduler.failures()).toBe(3);
  });
  it("internet voltando zera a espera", async () => {
    const h = harness({ pending: [1], failRun: true });
    await h.scheduler.kick();
    await h.scheduler.kick();
    expect(h.scheduler.failures()).toBe(2);
    await h.scheduler.kick({ resetBackoff: true });
    expect(h.scheduler.failures()).toBe(1);
    expect(h.live().at(-1)?.ms).toBe(15_000);
  });
  it("enviou tudo: zera falhas e para de agendar", async () => {
    const h = harness({ pending: [2, 0] });
    await h.scheduler.kick();
    expect(h.runs).toHaveLength(1);
    expect(h.scheduler.failures()).toBe(0);
    expect(h.live()).toHaveLength(0);
  });
  it("sem internet ou em segundo plano: não roda e não agenda", async () => {
    let allowed = false;
    const h = harness({ pending: [3], canRun: () => allowed });
    await h.scheduler.kick();
    expect(h.runs).toHaveLength(0);
    expect(h.live()).toHaveLength(0);
    allowed = true;
    await h.scheduler.kick();
    expect(h.runs).toHaveLength(1);
  });
  it("ir para segundo plano cancela o próximo agendamento; parar cancela tudo", async () => {
    const h = harness({ pending: [1], failRun: true });
    await h.scheduler.kick();
    expect(h.live()).toHaveLength(1);
    h.scheduler.pause();
    expect(h.live()).toHaveLength(0);
    await h.scheduler.kick();
    expect(h.live()).toHaveLength(1);
    h.scheduler.stop();
    expect(h.live()).toHaveLength(0);
    await h.scheduler.kick();
    expect(h.runs).toHaveLength(2);
  });
});
