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
import { isModuleDisabledProblem } from "../../lib/module-disabled";
import { OpsHttpError } from "../../lib/ops-api";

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

const BUSINESS_STATUSES = new Set([400, 409, 422]);
const OPS_VALIDATION_PREFIX = /^ops:\s*requisi[çc][ãa]o inv[áa]lida:\s*/i;
const TECHNICAL_PATTERNS: readonly RegExp[] = [
  /^ops:/i,
  /^http\s+\d+$/i,
  /^falha na api\s*\(\d+\)$/i,
  /urn:kxfleet:/i,
  /\b[a-z0-9]+_[a-z0-9_]+\b/i,
  /\b(pq:|pgx:|sql:|sqlstate|violates|constraint|foreign key|unique constraint|unmarshal|invalid character|invalid input|syntax error|deadlock|nil pointer|panic:|goroutine|eof|p2p|name|bad request|validation failed|invalid request|unprocessable entity|internal server error)\b/i,
];

function isNetworkFailure(error: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  return error instanceof TypeError && /fetch|network|load failed/i.test(error.message);
}

function kindFromStatus(status: number): ErrorKind {
  if (status === 401) return "session";
  if (status === 403) return "forbidden";
  if (status === 404 || status === 410) return "not_found";
  if (status === 409) return "conflict";
  if (status === 400 || status === 422) return "validation";
  if (status === 429) return "rate_limit";
  if (status >= 500) return "server";
  return "unknown";
}

/**
 * Reconhece função desligada na Central de controle tanto em `ApiError` (`moduleDisabled`) quanto em
 * `OpsHttpError` (`requestOpsStrict` lê só `body.error`, então o RFC 7807 de `module_disabled` vira
 * `"HTTP 403"`, enquanto falta de permissão em `/v1/ops` traz `{"error": "Seu perfil..."}`).
 */
export function isModuleDisabledError(error: unknown): boolean {
  if (error instanceof ApiError) return error.moduleDisabled;
  if (isModuleDisabledProblem(error)) return true;
  if (error instanceof OpsHttpError && error.status === 403) {
    return error.message === "HTTP 403" || /module_disabled|Central de controle|fun[çc][ãa]o.*desligada/i.test(error.message);
  }
  return false;
}

/**
 * Limpa e valida o motivo enviado pelo servidor em respostas de regra de negócio/validação (400/409/422).
 * Devolve `undefined` quando o texto está vazio ou contém jargão técnico, SQL ou identificador interno.
 */
export function sanitizeUserDetail(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const stripped = trimmed.replace(OPS_VALIDATION_PREFIX, "").trim();
  if (!stripped) return undefined;
  if (TECHNICAL_PATTERNS.some((pattern) => pattern.test(stripped))) return undefined;
  const first = stripped.charAt(0);
  return first === first.toLowerCase() && first !== first.toUpperCase()
    ? `${first.toUpperCase()}${stripped.slice(1)}`
    : stripped;
}

function businessErrorDetail(error: unknown): string | undefined {
  if (error instanceof ApiError && BUSINESS_STATUSES.has(error.status)) {
    return sanitizeUserDetail(error.problem?.detail);
  }
  if (error instanceof OpsHttpError && BUSINESS_STATUSES.has(error.status)) {
    return sanitizeUserDetail(error.message);
  }
  return undefined;
}

/** Classifica o erro sem depender do texto vindo do servidor. */
export function errorKind(error: unknown): ErrorKind {
  if (isModuleDisabledError(error)) return "module_disabled";
  if (error instanceof ApiError) {
    if (error.problem?.type?.endsWith("policy_unavailable")) return "policy_unavailable";
    return kindFromStatus(error.status);
  }
  if (error instanceof OpsHttpError) {
    if (error.status === 503 && /pol[ií]tica.*indispon[ií]vel|policy_unavailable/i.test(error.message)) {
      return "policy_unavailable";
    }
    return kindFromStatus(error.status);
  }
  if (isNetworkFailure(error)) return "offline";
  return "unknown";
}

export interface FriendlyErrorOptions {
  /** Frase usada quando não há mapa específico (erro desconhecido). */
  fallback?: string;
  /** Acrescenta o detalhe de campo do servidor ao erro de validação sem `detail` principal. */
  keepDetail?: boolean;
}

/** Frase em português, com o que fazer, para qualquer erro. Nunca devolve texto técnico cru. */
export function friendlyError(error: unknown, options: FriendlyErrorOptions = {}): string {
  if (error instanceof UserError) return error.message;
  const detail = businessErrorDetail(error);
  if (detail) return detail;
  const kind = errorKind(error);
  if (kind === "unknown" && options.fallback) return options.fallback;
  const base = ERROR_MESSAGES[kind];
  if (kind === "validation" && options.keepDetail && error instanceof ApiError) {
    const details = (error.problem?.errors ?? [])
      .map((item) => sanitizeUserDetail(item.message))
      .filter((text): text is string => Boolean(text));
    if (details.length > 0) return `${base} ${details.join(" ")}`;
  }
  return base;
}
