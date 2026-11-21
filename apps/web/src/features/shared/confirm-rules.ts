/**
 * Regras puras do ConfirmDialog (sem React): quando o botão de confirmar fica habilitado.
 * Separado do componente para testar sem navegador.
 */
export type ConfirmVariant = "simple" | "typed" | "reason";

export const DEFAULT_CONFIRM_WORD = "EXCLUIR";
export const DEFAULT_MIN_REASON = 3;

/** Compara a palavra digitada sem diferenciar maiúsculas e sem espaços nas pontas (como na plataforma anterior). */
export function typedWordMatches(typed: string, word: string): boolean {
  const expected = word.trim().toLocaleUpperCase("pt-BR");
  if (!expected) return false;
  return typed.trim().toLocaleUpperCase("pt-BR") === expected;
}

export interface ConfirmState {
  variant: ConfirmVariant;
  pending: boolean;
  typed: string;
  confirmWord: string;
  reason: string;
  minReasonLength: number;
}

export function canConfirm(state: ConfirmState): boolean {
  if (state.pending) return false;
  if (state.variant === "typed") return typedWordMatches(state.typed, state.confirmWord);
  if (state.variant === "reason") return state.reason.trim().length >= state.minReasonLength;
  return true;
}
