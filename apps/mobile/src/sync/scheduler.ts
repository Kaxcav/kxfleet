import { retryDelayMs, type ReferenceRequest } from "./syncPolicy";

// Agenda o envio da fila: roda quando há algo na fila ou quando a internet/tela volta, com espera
// crescente depois de falha, e não roda com o aplicativo em segundo plano. Sem intervalo fixo.

export interface SchedulerDeps {
  /** Pode sincronizar agora? (internet, aplicativo na frente, conta ativa). */
  canRun(): boolean;
  /** Outra sincronização (de uma tela) está em andamento. */
  isBusy(): boolean;
  /** Executa uma sincronização (fila e, se pedido, referência). */
  run(reference: ReferenceRequest): Promise<void>;
  /** Quantos itens ainda esperam para sair (checklists + fotos). */
  pending(): Promise<number>;
  random?(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
}

export interface SyncScheduler {
  /** Tenta agora. `reference` baixa a referência junto; `resetBackoff` zera a espera (internet voltou, tela voltou, nova fila). */
  kick(options?: { reference?: ReferenceRequest; resetBackoff?: boolean }): Promise<void>;
  /** Cancela o próximo agendamento (aplicativo foi para segundo plano). */
  pause(): void;
  stop(): void;
  /** Falhas seguidas sem progresso (para teste e diagnóstico). */
  failures(): number;
}

export function createSyncScheduler(deps: SchedulerDeps): SyncScheduler {
  const random = deps.random ?? Math.random;
  let timer: unknown;
  let failures = 0;
  let running = false;
  let stopped = false;
  let again: { reference: ReferenceRequest } | undefined;

  const clear = () => {
    if (timer !== undefined) deps.clearTimer(timer);
    timer = undefined;
  };
  const schedule = (ms: number) => {
    clear();
    if (stopped) return;
    timer = deps.setTimer(() => {
      timer = undefined;
      void kick({});
    }, ms);
  };

  async function kick(options: { reference?: ReferenceRequest; resetBackoff?: boolean } = {}): Promise<void> {
    const reference = options.reference ?? false;
    if (options.resetBackoff) failures = 0;
    if (stopped) return;
    clear();
    if (!deps.canRun()) return;
    if (running || deps.isBusy()) {
      // Já tem envio em andamento: quando terminar, o `finally` confere de novo (não martela).
      if (running) again = { reference: reference === false ? (again?.reference ?? false) : reference };
      else schedule(retryDelayMs(1, random()));
      return;
    }
    running = true;
    try {
      const before = await deps.pending();
      if (before === 0 && reference === false) {
        failures = 0;
        return;
      }
      let threw = false;
      try {
        await deps.run(reference);
      } catch {
        threw = true;
      }
      const after = await deps.pending();
      if (after === 0) {
        failures = 0;
      } else if (after < before && !threw) {
        failures = 0;
        schedule(retryDelayMs(1, random()));
      } else {
        failures += 1;
        schedule(retryDelayMs(failures, random()));
      }
    } catch {
      failures += 1;
      schedule(retryDelayMs(failures, random()));
    } finally {
      running = false;
      if (again) {
        const next = again;
        again = undefined;
        void kick(next);
      }
    }
  }

  return {
    kick,
    pause: clear,
    stop() {
      stopped = true;
      clear();
    },
    failures: () => failures,
  };
}
