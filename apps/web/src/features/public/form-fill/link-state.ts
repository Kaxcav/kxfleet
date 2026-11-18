import { NetworkError, PublicApiError } from "./problem";
import type { OpenResponse, PublicReadyForm, TerminalSituation } from "./types";

// Decisão do estado do link: o que a tela mostra para cada resposta (ou falha) de `GET /public/forms/{token}`.
// Texto sempre em português claro, sem jargão e sem erro técnico.

export type TerminalView = {
  kind: "terminal";
  situation: Exclude<TerminalSituation, "unavailable">;
  title: string;
  message: string;
};

export type LinkView =
  | { kind: "ready"; form: PublicReadyForm }
  | { kind: "code_required"; hint: string }
  | TerminalView
  /** Link desconhecido para o formulário: pode ser o portal antigo (QR do ativo) ou um link inválido. */
  | { kind: "unknown" }
  | { kind: "retry"; message: string };

export const TERMINAL_TEXTS: Record<Exclude<TerminalSituation, "unavailable">, { title: string; message: string }> = {
  answered: {
    title: "Esse formulário já foi preenchido!",
    message: "Obrigado! A resposta já foi recebida. Não é preciso responder de novo.",
  },
  expired: {
    title: "Este link venceu",
    message: "O prazo para responder terminou. Peça um novo link a quem enviou este.",
  },
  cancelled: {
    title: "Este link foi cancelado",
    message: "Quem enviou o link cancelou este formulário. Peça um novo link se ainda precisar responder.",
  },
  disabled: {
    title: "Este formulário não está disponível agora",
    message: "O envio por link está desligado pela empresa. Fale com quem enviou o link.",
  },
};

export const INVALID_LINK_TEXT = {
  title: "Esse link não funciona",
  message: "O endereço não está correto ou não vale mais. Confira se você copiou o link inteiro ou peça um novo a quem enviou.",
};

/** Espera em português: "30 segundos", "1 minuto", "5 minutos", "2 horas". */
export function waitText(seconds: number): string {
  const total = Math.max(1, Math.ceil(seconds));
  if (total < 60) return total === 1 ? "1 segundo" : `${total} segundos`;
  const minutes = Math.ceil(total / 60);
  if (minutes < 60) return minutes === 1 ? "1 minuto" : `${minutes} minutos`;
  const hours = Math.ceil(minutes / 60);
  return hours === 1 ? "1 hora" : `${hours} horas`;
}

export const OFFLINE_MESSAGE = "Sem conexão com a internet. Confira sua rede e tente de novo.";
export const SERVER_PROBLEM_MESSAGE = "O sistema está com problema agora. Tente de novo em instantes.";

export function rateLimitMessage(retryAfter?: number): string {
  return retryAfter ? `Muitas tentativas em pouco tempo. Aguarde ${waitText(retryAfter)} e tente de novo.` : "Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente de novo.";
}

/** O que mostrar para a resposta do servidor ao abrir o link. */
export function viewForOpen(response: OpenResponse): LinkView {
  switch (response.situation) {
    case "ready":
      return { kind: "ready", form: response };
    case "code_required":
      return { kind: "code_required", hint: response.recipient_hint };
    case "unavailable":
      return { kind: "unknown" };
    default: {
      const texts = TERMINAL_TEXTS[response.situation];
      return { kind: "terminal", situation: response.situation, ...texts };
    }
  }
}

/** O que mostrar quando abrir o link falhou (rede, limite, erro do servidor). */
export function viewForOpenError(error: unknown): LinkView {
  if (error instanceof NetworkError) return { kind: "retry", message: OFFLINE_MESSAGE };
  if (error instanceof PublicApiError) {
    if (error.status === 429) return { kind: "retry", message: rateLimitMessage(error.retryAfter) };
    if (error.code === "module_disabled") return { kind: "terminal", situation: "disabled", ...TERMINAL_TEXTS.disabled };
    if (error.status === 404) return { kind: "unknown" };
  }
  return { kind: "retry", message: SERVER_PROBLEM_MESSAGE };
}

// --- Código por e-mail ---

export type CodeProblem =
  | { kind: "format"; message: string }
  | { kind: "invalid"; message: string }
  | { kind: "blocked"; message: string; retryAfter?: number }
  | { kind: "other"; message: string };

export const CODE_FORMAT_MESSAGE = "Digite os 6 números do código que chegou no e-mail.";
export const CODE_INVALID_MESSAGE = "Código inválido ou expirado. Confira os números ou peça um novo e-mail.";

export function validCodeFormat(code: string): boolean {
  return /^\d{6}$/.test(code);
}

/** Só dígitos, no máximo 6 (o campo do código). */
export function sanitizeCode(input: string): string {
  return input.replace(/\D/g, "").slice(0, 6);
}

export function codeProblem(error: unknown): CodeProblem {
  if (error instanceof NetworkError) return { kind: "other", message: OFFLINE_MESSAGE };
  if (error instanceof PublicApiError) {
    if (error.code === "invalid_code") return { kind: "invalid", message: CODE_INVALID_MESSAGE };
    if (error.code === "validation_failed" || error.status === 400) return { kind: "format", message: CODE_FORMAT_MESSAGE };
    if (error.status === 429) {
      const wait = error.retryAfter;
      return {
        kind: "blocked",
        retryAfter: wait,
        message: wait ? `Muitas tentativas erradas. Por segurança, aguarde ${waitText(wait)} para tentar de novo.` : "Muitas tentativas erradas. Por segurança, aguarde alguns minutos para tentar de novo.",
      };
    }
    if (error.code === "module_disabled") return { kind: "other", message: TERMINAL_TEXTS.disabled.message };
  }
  return { kind: "other", message: SERVER_PROBLEM_MESSAGE };
}

export function requestCodeMessage(error: unknown): string {
  if (error instanceof NetworkError) return OFFLINE_MESSAGE;
  if (error instanceof PublicApiError && error.status === 429) {
    return error.retryAfter
      ? `Já enviamos e-mails demais para este link. Aguarde ${waitText(error.retryAfter)} para pedir outro.`
      : "Já enviamos e-mails demais para este link. Aguarde alguns minutos para pedir outro.";
  }
  return "Não foi possível enviar o e-mail agora. Tente de novo em instantes.";
}
