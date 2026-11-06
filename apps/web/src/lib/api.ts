import createClient, { type Middleware } from "openapi-fetch";
import type { components, paths } from "contracts/gen/ts/types";
import { applyBranding, cacheBranding, normalizeSadaBranding } from "./branding";
import { cloudResilientFetch } from "./cloud-fallback";

export type Bootstrap = components["schemas"]["Bootstrap"];
export type LoginResponse = components["schemas"]["LoginResponse"];
export type Problem = components["schemas"]["Problem"];
export type RUMSample = components["schemas"]["RUMSample"];

const configuredOrigin = (import.meta.env.VITE_API_URL as string | undefined) ?? "http://localhost:8080";
export const API_URL = `${configuredOrigin.replace(/\/$/, "")}${configuredOrigin.replace(/\/$/, "").endsWith("/v1") ? "" : "/v1"}`;
export function apiBaseUrl(): string { return API_URL; }

let csrfToken: string | undefined;
let activeTenantId: string | undefined;
let unauthorizedListener: (() => void) | undefined;

export class ApiError extends Error {
  constructor(public readonly status: number, public readonly problem?: Problem) {
    super(problem?.detail ?? problem?.title ?? `Falha na API (${status})`);
    this.name = "ApiError";
  }
}

export function errorFrom(status: number, error: unknown): ApiError {
  if (typeof error === "object" && error !== null) return new ApiError(status, error as Problem);
  return new ApiError(status);
}

const middleware: Middleware = {
  onRequest({ request }) {
    if (activeTenantId && !request.url.includes("/auth/")) request.headers.set("X-Tenant-Id", activeTenantId);
    if (csrfToken && request.method !== "GET" && request.method !== "HEAD") request.headers.set("X-CSRF-Token", csrfToken);
    return request;
  },
  onResponse({ response }) {
    if (response.status === 401 && !response.url.includes("/auth/login")) unauthorizedListener?.();
    return response;
  },
};

export const api = createClient<paths>({ baseUrl: API_URL, credentials: "include", fetch: cloudResilientFetch });
api.use(middleware);

export function setCsrfToken(token: string | undefined): void { csrfToken = token; }
export function getCsrfToken(): string | undefined { return csrfToken; }
export function setActiveTenant(tenantId: string | undefined): void { activeTenantId = tenantId; }
export function getActiveTenant(): string | undefined { return activeTenantId; }
export function setUnauthorizedListener(listener: (() => void) | undefined): void { unauthorizedListener = listener; }

export async function getBootstrap(tenant?: string): Promise<Bootstrap> {
  const { data, error, response } = await api.GET("/bootstrap", { params: { query: { tenant } } });
  if (error) throw errorFrom(response.status, error);
  if (!data) throw new ApiError(500);
  data.active_tenant.name = data.active_tenant.name.toLowerCase().includes("logsul")
    ? "SADA Logística & Pátios"
    : "SADA Transportes";
  data.active_tenant.branding = normalizeSadaBranding(data.active_tenant.branding) ?? data.active_tenant.branding;
  data.tenants = data.tenants.map((t) => ({
    ...t,
    name: t.name.toLowerCase().includes("logsul") ? "SADA Logística & Pátios" : "SADA Transportes",
    branding: normalizeSadaBranding(t.branding) ?? t.branding,
  }));
  setCsrfToken(data.csrf_token);
  setActiveTenant(data.active_tenant.id);
  cacheBranding(data.active_tenant.id, data.active_tenant.branding);
  applyBranding(data.active_tenant.branding, document.documentElement);
  return data;
}

export async function login(email: string, password: string): Promise<LoginResponse> {
  const { data, error, response } = await api.POST("/auth/login", { params: { query: { client: "web" } }, body: { email, password } });
  if (error) throw errorFrom(response.status, error);
  if (!data) throw new ApiError(500);
  setCsrfToken(data.csrf_token);
  return data;
}

export async function acceptInvite(token: string, name: string, password: string): Promise<LoginResponse> {
  const { data, error, response } = await api.POST("/auth/invite/{token}", { params: { path: { token } }, body: { name, password } });
  if (error) throw errorFrom(response.status, error);
  if (!data) throw new ApiError(500);
  setCsrfToken(data.csrf_token);
  return data;
}

export async function getInvite(token: string) {
  const { data, error, response } = await api.GET("/auth/invite/{token}", { params: { path: { token } } });
  if (error) throw errorFrom(response.status, error);
  return data;
}

export async function forgotPassword(email: string): Promise<void> {
  const { error, response } = await api.POST("/auth/forgot", { body: { email }, parseAs: "text" });
  if (error) throw errorFrom(response.status, error);
}

export async function resetPassword(token: string, password: string): Promise<void> {
  const { error, response } = await api.POST("/auth/reset", { body: { token, password } });
  if (error) throw errorFrom(response.status, error);
}

export async function logout(): Promise<void> {
  const { error, response } = await api.POST("/auth/logout");
  if (error && response.status !== 401) throw errorFrom(response.status, error);
  setCsrfToken(undefined);
  setActiveTenant(undefined);
}

export async function postRum(sample: RUMSample, keepalive = false): Promise<void> {
  const { error } = await api.POST("/rum", { body: sample, keepalive, parseAs: "text" });
  if (error) throw new ApiError(400, error as Problem);
}

export function authErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return "E-mail ou senha incorretos. Confira os dados e tente novamente.";
    if (error.status === 410) return "Este link expirou ou já foi utilizado. Solicite um novo link.";
    if (error.status === 429) return "Muitas tentativas. Aguarde alguns minutos antes de tentar novamente.";
    if (error.status === 403) return "Você não tem permissão para concluir esta ação.";
    return error.message;
  }
  return "Não foi possível falar com o servidor. Verifique sua conexão e tente novamente.";
}
