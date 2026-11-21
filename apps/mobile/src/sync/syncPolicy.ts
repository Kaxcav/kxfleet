// Regras puras de QUANDO sincronizar e O QUE baixar. Sem rede, sem banco, sem relógio próprio:
// tudo entra por parâmetro, para o teste (test/m4-sync-policy.test.ts) cobrir cada decisão.

/** Pedido de referência feito por quem chama: false = nenhuma; true = pedido da pessoa; "delta" = automático. */
export type ReferenceRequest = boolean | "delta";
export type ReferenceMode = "none" | "delta" | "full";

/** Na volta para a frente do app, só olha a referência de novo depois deste tempo (5 min). */
export const REFERENCE_AUTO_MIN_INTERVAL_MS = 5 * 60 * 1000;
/** Pedido da pessoa logo depois de uma referência recém-baixada (boot + PIN, por exemplo) vira só o que mudou. */
export const REFERENCE_RECENT_MS = 2 * 60 * 1000;

export const RETRY_BASE_MS = 15 * 1000;
export const RETRY_MAX_MS = 5 * 60 * 1000;

export interface ReferenceDecisionInput {
  requested: ReferenceRequest;
  /** Já existe cursor guardado para esta conta neste aparelho. */
  hasCursor: boolean;
  /** Quando a última referência desta conta foi baixada com sucesso (ms), se houve nesta abertura. */
  lastReferenceAt?: number;
  now: number;
}

/**
 * Completa só no primeiro uso da conta (sem cursor) ou quando a pessoa pede ("Atualizar dados").
 * O resto do tempo baixa apenas o que mudou desde o cursor.
 */
export function decideReference(input: ReferenceDecisionInput): ReferenceMode {
  const { requested, hasCursor, lastReferenceAt, now } = input;
  if (requested === false) return "none";
  const age = lastReferenceAt === undefined ? Infinity : now - lastReferenceAt;
  if (requested === "delta") {
    if (!hasCursor) return "full";
    return age < REFERENCE_AUTO_MIN_INTERVAL_MS ? "none" : "delta";
  }
  if (!hasCursor) return "full";
  return age < REFERENCE_RECENT_MS ? "delta" : "full";
}

/** Respostas que dizem "este cursor não vale mais": aí a referência volta a ser completa, uma única vez. */
export function isCursorRejected(status: number | undefined): boolean {
  return status === 400 || status === 404 || status === 409 || status === 410 || status === 422;
}

/** Espera antes de tentar de novo: 15 s, 30 s, 1 min... até 5 min, com um pouco de sorteio para não sincronizar todos juntos. */
export function retryDelayMs(failures: number, random = Math.random()): number {
  const exponent = Math.max(0, Math.min(failures - 1, 10));
  const base = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** exponent);
  const jitter = Math.floor(base * 0.2 * Math.max(0, Math.min(random, 1)));
  return Math.min(RETRY_MAX_MS, base + jitter);
}

export interface SyncGate {
  online: boolean;
  /** Aplicativo na frente (não em segundo plano). */
  active: boolean;
  hasScope: boolean;
}

export function canSyncNow(gate: SyncGate): boolean {
  return gate.online && gate.active && gate.hasScope;
}

/** Itens que ainda precisam sair do aparelho. "Precisa de atenção" (recusados) não entra: reenviar não resolve. */
export function pendingWork(queue: { checklists: number; photos: number }): number {
  return queue.checklists + queue.photos;
}
