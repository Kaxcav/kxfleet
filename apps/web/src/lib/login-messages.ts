import { isModuleDisabledProblem, MODULE_DISABLED_MESSAGE } from "./module-disabled";

export const DEFAULT_RATE_LIMIT_MESSAGE =
  "Muitas tentativas. Aguarde alguns minutos antes de tentar novamente.";

export const SSO_NOT_CONFIGURED_MESSAGE =
  "Esta empresa não tem login Microsoft configurado. Entre com e-mail e senha ou fale com quem administra o sistema.";

export const SSO_UNAVAILABLE_MESSAGE =
  "Não foi possível entrar com a conta Microsoft agora. Tente de novo ou entre com e-mail e senha.";

/** Lê o cabeçalho Retry-After (segundos ou data HTTP) e devolve segundos inteiros positivos. */
export function parseRetryAfter(
  header: string | number | null | undefined,
  nowMs = Date.now(),
): number | undefined {
  if (typeof header === "number") {
    return Number.isFinite(header) && header > 0 ? Math.ceil(header) : undefined;
  }
  if (typeof header !== "string") return undefined;
  const trimmed = header.trim();
  if (trimmed === "") return undefined;
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : undefined;
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    const seconds = Math.ceil((dateMs - nowMs) / 1000);
    return seconds > 0 ? seconds : undefined;
  }
  return undefined;
}

/** Extrai o tempo de espera em segundos do campo `detail` devolvido pela API. */
export function parseRetrySecondsFromDetail(detail: string | null | undefined): number | undefined {
  if (typeof detail !== "string" || detail.trim() === "") return undefined;
  const secMatch = /(\d+)\s*segundos?\b/i.exec(detail);
  if (secMatch?.[1] !== undefined) {
    const seconds = Number(secMatch[1]);
    return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
  }
  const minMatch = /(\d+)\s*minutos?\b/i.exec(detail);
  if (minMatch?.[1] !== undefined) {
    const minutes = Number(minMatch[1]);
    return Number.isFinite(minutes) && minutes > 0 ? minutes * 60 : undefined;
  }
  return undefined;
}

/** Resolve os segundos restantes pelo cabeçalho `Retry-After` ou pelo texto de `detail`. */
export function resolveRetryAfterSeconds(
  retryAfterSeconds?: number,
  detail?: string | null,
): number | undefined {
  if (typeof retryAfterSeconds === "number" && Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0) {
    return Math.ceil(retryAfterSeconds);
  }
  return parseRetrySecondsFromDetail(detail);
}

/** Monta a mensagem de bloqueio por tentativas com o tempo arredondado para cima em minutos. */
export function rateLimitMessage(retryAfterSeconds?: number, detail?: string | null): string {
  const seconds = resolveRetryAfterSeconds(retryAfterSeconds, detail);
  if (seconds === undefined || seconds <= 0) {
    return DEFAULT_RATE_LIMIT_MESSAGE;
  }
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  if (minutes === 1) {
    return "Muitas tentativas. Tente de novo em 1 minuto.";
  }
  return `Muitas tentativas. Tente de novo em ${minutes} minutos.`;
}

/** Verdadeiro quando `fetch(..., { redirect: "manual" })` indica redirecionamento para o login Microsoft. */
export function isEntraRedirect(response: Pick<Response, "type" | "status">): boolean {
  return response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400);
}

/** Traduz a resposta sem redirecionamento de `/auth/entra/start` em mensagem clara para a pessoa. */
export function entraStartErrorMessage(
  status: number,
  retryAfterHeader?: string | null,
  problem?: unknown,
): string {
  if (isModuleDisabledProblem(problem)) {
    return MODULE_DISABLED_MESSAGE;
  }
  if (status === 404) {
    return SSO_NOT_CONFIGURED_MESSAGE;
  }
  if (status === 429) {
    const detail =
      typeof problem === "object" &&
      problem !== null &&
      typeof (problem as { detail?: unknown }).detail === "string"
        ? (problem as { detail: string }).detail
        : undefined;
    return rateLimitMessage(parseRetryAfter(retryAfterHeader), detail);
  }
  return SSO_UNAVAILABLE_MESSAGE;
}
