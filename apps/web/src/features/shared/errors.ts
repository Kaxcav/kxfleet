/**
 * Mapa de mensagens de erro (regra 6 da SPEC: erro em português dizendo o que fazer).
 *
 * Como usar:
 *   - `friendlyError(error)` devolve a frase pronta para mostrar ao usuário (nunca o texto cru do servidor).
 *   - `friendlyError(error, { fallback: "Não foi possível bloquear o veículo." })` troca a frase genérica.
 *   - `friendlyError(error, { keepDetail: true })` acrescenta o detalhe do servidor (só para erro de validação
 *     em que o servidor explica qual campo está errado).
 *   - `new UserError("Informe o nome da oficina.")` para erro de regra da própria tela: a mensagem é mostrada como está.
 *   - `errorKind(error)` classifica (offline | session | forbidden | not_found | conflict | validation | module_disabled | rate_limit | server | unknown).
 * `ErrorState` e `notify.error` já usam esta função.
 */
import { ApiError } from "../../lib/api";

export type ErrorKind =
  | "offline"
  | "session"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "validation"
  | "module_disabled"
  | "rate_limit"
  | "policy_unavailable"
  | "server"
  | "unknown";

/** Erro de regra da tela cuja mensagem já está escrita para o usuário. */
export class UserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserError";
  }
}

export const ERROR_MESSAGES: Record<ErrorKind, string> = {
  offline: "Sem conexão com a internet. Confira sua rede e tente de novo.",
  session: "Sua sessão terminou. Entre de novo para continuar.",
  forbidden: "Você não tem permissão para fazer isso. Peça a um administrador da sua empresa.",
  not_found: "Não encontramos o que você procurou. Pode ter sido removido; volte e atualize a lista.",
  conflict: "Outra pessoa alterou isto agora há pouco. Atualize a tela e tente de novo.",
  validation: "Alguns dados não estão certos. Confira os campos e tente de novo.",
  module_disabled: "Esta função foi desligada pela administração da sua empresa. Fale com o administrador se precisar dela.",
  policy_unavailable: "Não foi possível confirmar as permissões agora. Tente de novo em instantes.",
  rate_limit: "Muitas tentativas seguidas. Espere alguns minutos e tente de novo.",
  server: "O sistema está com problema agora. Tente de novo em instantes; se continuar, avise o suporte.",
  unknown: "Algo deu errado. Tente de novo; se continuar, avise o suporte.",
};

function isNetworkFailure(error: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  return error instanceof TypeError && /fetch|network|load failed/i.test(error.message);
}

/** Classifica o erro sem depender do texto vindo do servidor. */
export function errorKind(error: unknown): ErrorKind {
  if (error instanceof ApiError) {
    if (error.moduleDisabled) return "module_disabled";
    if (error.problem?.type?.endsWith("policy_unavailable")) return "policy_unavailable";
    if (error.status === 401) return "session";
    if (error.status === 403) return "forbidden";
    if (error.status === 404 || error.status === 410) return "not_found";
    if (error.status === 409) return "conflict";
    if (error.status === 400 || error.status === 422) return "validation";
    if (error.status === 429) return "rate_limit";
    if (error.status >= 500) return "server";
    return "unknown";
  }
  if (isNetworkFailure(error)) return "offline";
  return "unknown";
}

export interface FriendlyErrorOptions {
  /** Frase usada quando não há mapa específico (erro desconhecido). */
  fallback?: string;
  /** Acrescenta o detalhe do servidor ao erro de validação. */
  keepDetail?: boolean;
}

/** Frase em português, com o que fazer, para qualquer erro. Nunca devolve texto técnico cru. */
export function friendlyError(error: unknown, options: FriendlyErrorOptions = {}): string {
  if (error instanceof UserError) return error.message;
  const kind = errorKind(error);
  if (kind === "unknown" && options.fallback) return options.fallback;
  const base = ERROR_MESSAGES[kind];
  if (kind === "validation" && options.keepDetail && error instanceof ApiError) {
    const details = (error.problem?.errors ?? []).map((item) => item.message).filter((text) => text.length > 0);
    const extra = details.length > 0 ? details.join(" ") : error.problem?.detail;
    if (extra) return `${base} ${extra}`;
  }
  return base;
}
