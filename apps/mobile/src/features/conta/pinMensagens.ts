// Textos do PIN. Funções PURAS.

export const PIN_FORMAT_ERROR = "O PIN deve ter de 4 a 6 números.";
export const PIN_WRONG = "PIN incorreto. Tente novamente.";
export const PIN_MISMATCH = "A confirmação do PIN não confere.";

/** Contagem regressiva visível durante o bloqueio por tentativas. */
export function pinLockMessage(remainingMs: number): string {
  const seconds = Math.max(1, Math.ceil(remainingMs / 1000));
  if (seconds < 60) return `Muitas tentativas. Aguarde ${seconds} s para tentar de novo.`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `Muitas tentativas. Aguarde ${minutes} min ${String(rest).padStart(2, "0")} s para tentar de novo.`;
}

export const FORGOT_PIN_TITLE = "Esqueci meu PIN";
export const FORGOT_PIN_TEXT = "Para criar um novo PIN, entre de novo com e-mail e senha. Os checklists que estão no aparelho continuam salvos.";
export const FORGOT_PIN_ACTION = "Entrar com e-mail e senha";
export const FORGOT_PIN_OFFLINE = "Para entrar de novo é preciso estar com internet. Enquanto isso, seus checklists continuam salvos neste aparelho.";
