import createClient, { type Middleware } from "openapi-fetch";
import type { components, paths } from "contracts/gen/ts/types";
import { applyBranding, cacheBranding } from "./branding";
import {
  entraStartErrorMessage,
  isEntraRedirect,
  parseRetryAfter,
  rateLimitMessage,
} from "./login-messages";
import { isModuleDisabledProblem, MODULE_DISABLED_MESSAGE } from "./module-disabled";

export type Bootstrap = components["schemas"]["Bootstrap"];
export type LoginResponse = components["schemas"]["LoginResponse"];
export type Problem = components["schemas"]["Problem"];
export type RUMSample = components["schemas"]["RUMSample"];

const configuredOrigin = (import.meta.env.VITE_API_URL as string | undefined) ?? "http://localhost:8080";
export const API_URL = `${configuredOrigin.replace(/\/$/, "")}${configuredOrigin.replace(/\/$/, "").endsWith("/v1") ? "" : "/v1"}`;
export function apiBaseUrl(): string { return API_URL; }

const ACTIVE_TENANT_STORAGE_KEY = "hyperfleet:active-tenant";

let csrfToken: string | undefined;
let activeTenantId: string | undefined;
let unauthorizedListener: (() => void) | undefined;

function readStoredTenant(): string | undefined {
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return undefined;
    return window.sessionStorage.getItem(ACTIVE_TENANT_STORAGE_KEY)?.trim() || undefined;
  } catch {
    return undefined;
  }
}

function writeStoredTenant(tenantId: string | undefined): void {
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return;
    if (tenantId) window.sessionStorage.setItem(ACTIVE_TENANT_STORAGE_KEY, tenantId);
    else window.sessionStorage.removeItem(ACTIVE_TENANT_STORAGE_KEY);
  } catch {
    // Ambientes sem sessionStorage seguem só com a variável em memória.
    return;
  }
}

function readUrlTenant(): string | undefined {
  try {
    if (typeof window === "undefined" || !window.location?.search) return undefined;
    return new URLSearchParams(window.location.search).get("tenant")?.trim() || undefined;
  } catch {
    return undefined;
  }
}

function isUnscopedPublicUrl(url: string): boolean {
  return url.includes("/auth/") || url.includes("/public/");
}

/** Resolve qual empresa deve acompanhar um pedido HTTP ao servidor. */
export function resolveRequestTenant(url: string, headers?: Headers): string | undefined {
  if (isUnscopedPublicUrl(url)) return undefined;
  const fromHeader = headers?.get("X-Tenant-Id")?.trim();
  if (fromHeader) return fromHeader;
  try {
    const fromQuery = new URL(url, "http://localhost").searchParams.get("tenant")?.trim();
    if (fromQuery) return fromQuery;
  } catch {
    // endereço que não dá para ler: vale a empresa ativa
    return getActiveTenant();
  }
  return getActiveTenant();
}

/** Monta cabeçalhos já com `X-Tenant-Id` da empresa escolhida (para downloads, PDF e clientes fora do OpenAPI). */
export function withActiveTenantHeaders(initHeaders?: HeadersInit, url = ""): Headers {
  const headers = new Headers(initHeaders);
  const tenant = resolveRequestTenant(url, headers);
  if (tenant) headers.set("X-Tenant-Id", tenant);
  return headers;
}

export class ApiError extends Error {
  public readonly retryAfterSeconds?: number;

  constructor(public readonly status: number, public readonly problem?: Problem, retryAfter?: number | string | null) {
    super(isModuleDisabledProblem(problem) ? MODULE_DISABLED_MESSAGE : problem?.detail ?? problem?.title ?? `Falha na API (${status})`);
    this.name = "ApiError";
    this.retryAfterSeconds = parseRetryAfter(retryAfter);
  }

  /** Função desligada pela Central de controle (403 com code `module_disabled`). */
  get moduleDisabled(): boolean { return isModuleDisabledProblem(this.problem); }
}

export function errorFrom(status: number, error: unknown, retryAfter?: string | number | null): ApiError {
  if (typeof error === "object" && error !== null) return new ApiError(status, error as Problem, retryAfter);
  return new ApiError(status, undefined, retryAfter);
}

/**
 * Códigos de 401 que NÃO significam sessão encerrada: a pessoa continua logada, só errou (ou deixou em
 * branco) a senha que confirma uma ação, como publicar na Central de controle. Tratar esses como
 * sessão caída mandava a pessoa para a tela de entrada sem nenhuma explicação.
 */
const CONFIRMATION_CODES = new Set(["invalid_credentials", "reauth_required"]);

/** Um 401 derruba a sessão na tela só quando o servidor não reconhece quem chama. */
export async function sessionEnded(response: Response): Promise<boolean> {
  if (response.status !== 401 || response.url.includes("/auth/login")) return false;
  try {
    // O servidor manda o código no fim de `type` ("urn:kxfleet:invalid_credentials"); não há campo `code`.
    const problem = await response.clone().json() as { type?: unknown } | null;
    const code = typeof problem?.type === "string" ? problem.type.slice(problem.type.lastIndexOf(":") + 1) : "";
    return !CONFIRMATION_CODES.has(code);
  } catch {
    return true; // 401 sem corpo legível: trata como sessão encerrada, que é o caso comum
  }
}

export async function notifyIfSessionEnded(response: Response): Promise<void> {
  if (await sessionEnded(response)) unauthorizedListener?.();
}

const middleware: Middleware = {
  onRequest({ request }) {
    const tenant = resolveRequestTenant(request.url, request.headers);
    if (tenant) request.headers.set("X-Tenant-Id", tenant);
    if (csrfToken && request.method !== "GET" && request.method !== "HEAD") request.headers.set("X-CSRF-Token", csrfToken);
    return request;
  },
  async onResponse({ response }) {
    await notifyIfSessionEnded(response);
    return response;
  },
};

export const api = createClient<paths>({ baseUrl: API_URL, credentials: "include" });
api.use(middleware);

export function setCsrfToken(token: string | undefined): void { csrfToken = token; }
export function getCsrfToken(): string | undefined { return csrfToken; }
export function setActiveTenant(tenantId: string | undefined): void {
  const normalized = tenantId?.trim() || undefined;
  activeTenantId = normalized;
  writeStoredTenant(normalized);
}
export function getActiveTenant(): string | undefined {
  const urlTenant = readUrlTenant();
  if (urlTenant) {
    if (activeTenantId !== urlTenant) {
      activeTenantId = urlTenant;
      writeStoredTenant(urlTenant);
    }
    return urlTenant;
  }
  if (!activeTenantId) {
    activeTenantId = readStoredTenant();
  }
  return activeTenantId;
}
export function setUnauthorizedListener(listener: (() => void) | undefined): void { unauthorizedListener = listener; }

export async function getBootstrap(tenant?: string): Promise<Bootstrap> {
  const explicitTenant = tenant?.trim() || undefined;
  const requestedTenant = explicitTenant ?? getActiveTenant();
  if (explicitTenant) setActiveTenant(explicitTenant);
  let { data, error, response } = await api.GET("/bootstrap", { params: { query: { tenant: requestedTenant } } });
  // Se a empresa guardada da aba pertencia a outra sessão sem acesso aqui, limpa e pede a empresa padrão.
  if (error && response.status === 403 && !explicitTenant && requestedTenant) {
    setActiveTenant(undefined);
    ({ data, error, response } = await api.GET("/bootstrap", { params: { query: {} } }));
  }
  if (error) throw errorFrom(response.status, error, response.headers.get("Retry-After"));
  if (!data) throw new ApiError(500);
  setCsrfToken(data.csrf_token);
  setActiveTenant(data.active_tenant.id);
  cacheBranding(data.active_tenant.id, data.active_tenant.branding);
  applyBranding(data.active_tenant.branding, document.documentElement);
  return data;
}

export async function login(email: string, password: string): Promise<LoginResponse> {
  setActiveTenant(undefined);
  const { data, error, response } = await api.POST("/auth/login", { params: { query: { client: "web" } }, body: { email, password } });
  if (error) throw errorFrom(response.status, error, response.headers.get("Retry-After"));
  if (!data) throw new ApiError(500);
  setCsrfToken(data.csrf_token);
  return data;
}

export async function acceptInvite(token: string, name: string, password: string): Promise<LoginResponse> {
  setActiveTenant(undefined);
  const { data, error, response } = await api.POST("/auth/invite/{token}", { params: { path: { token } }, body: { name, password } });
  if (error) throw errorFrom(response.status, error, response.headers.get("Retry-After"));
  if (!data) throw new ApiError(500);
  setCsrfToken(data.csrf_token);
  return data;
}

export async function getInvite(token: string) {
  const { data, error, response } = await api.GET("/auth/invite/{token}", { params: { path: { token } } });
  if (error) throw errorFrom(response.status, error, response.headers.get("Retry-After"));
  return data;
}

export async function forgotPassword(email: string): Promise<void> {
  const { error, response } = await api.POST("/auth/forgot", { body: { email }, parseAs: "text" });
  if (error) throw errorFrom(response.status, error, response.headers.get("Retry-After"));
}

export async function resetPassword(token: string, password: string): Promise<void> {
  const { error, response } = await api.POST("/auth/reset", { body: { token, password } });
  if (error) throw errorFrom(response.status, error, response.headers.get("Retry-After"));
}

export async function logout(): Promise<void> {
  const { error, response } = await api.POST("/auth/logout");
  if (error && response.status !== 401) throw errorFrom(response.status, error, response.headers.get("Retry-After"));
  setCsrfToken(undefined);
  setActiveTenant(undefined);
}

export async function postRum(sample: RUMSample, keepalive = false): Promise<void> {
  const { error } = await api.POST("/rum", { body: sample, keepalive, parseAs: "text" });
  if (error) throw new ApiError(400, error as Problem);
}

export type EntraStartCheck =
  | { ok: true; redirectUrl: string }
  | { ok: false; message: string };

/**
 * Consulta `/auth/entra/start` sem tirar a pessoa da tela de entrada (`redirect: "manual"`):
 * só libera a navegação quando o servidor responde com redirecionamento para a Microsoft.
 */
export async function checkEntraStart(tenant: string): Promise<EntraStartCheck> {
  const url = `${API_URL}/auth/entra/start?tenant=${encodeURIComponent(tenant.trim())}`;
  try {
    const response = await fetch(url, { credentials: "include", redirect: "manual" });
    if (isEntraRedirect(response)) {
      return { ok: true, redirectUrl: url };
    }
    let problem: unknown;
    try {
      problem = await response.json();
    } catch {
      problem = undefined;
    }
    return {
      ok: false,
      message: entraStartErrorMessage(response.status, response.headers.get("Retry-After"), problem),
    };
  } catch {
    return {
      ok: false,
      message: "Não foi possível falar com o servidor. Verifique sua conexão e tente de novo.",
    };
  }
}

export function authErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return "E-mail ou senha incorretos. Confira e tente de novo, ou clique em \"Esqueci minha senha\".";
    if (error.status === 410) return "Este link expirou ou já foi utilizado. Solicite um novo link.";
    if (error.status === 429) return rateLimitMessage(error.retryAfterSeconds, error.problem?.detail);
    if (error.status === 403) return "Você não tem permissão para concluir esta ação.";
    return "Algo deu errado. Tente de novo; se continuar, avise o suporte.";
  }
  return "Não foi possível falar com o servidor. Verifique sua conexão e tente de novo.";
}
