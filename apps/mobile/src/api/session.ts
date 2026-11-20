import * as SecureStore from "expo-secure-store";

import { clearActiveScope, scopeFromSession, setActiveScope } from "../db/scope";
import { useAppStore } from "../store/app";
import type { SessionUser, StoredSession } from "../types";
import { normalizeBranding } from "../ui/brand-color";
import { api, apiError, deviceInput, requireApiUrl } from "./client";
import { LoginError, type LoginStep } from "./login-error";
import { resetPin } from "./pin";
import { setSessionTokenProvider } from "./token-provider";

const SESSION_KEY = "kxfleet.session.v2";
let currentSession: StoredSession | undefined;
let refreshPromise: Promise<StoredSession | undefined> | undefined;

export function getSession(): StoredSession | undefined {
  return currentSession;
}

function publishSignedOut(): void {
  clearActiveScope();
  useAppStore.getState().setQueue({ checklists: 0, photos: 0, attention: 0 });
  useAppStore.getState().setAuth("login");
}

function isStoredSession(value: unknown): value is StoredSession {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<StoredSession>;
  if (candidate.tenantName !== undefined && typeof candidate.tenantName !== "string") return false;
  if (candidate.branding !== undefined && (typeof candidate.branding !== "object" || candidate.branding === null || Array.isArray(candidate.branding))) {
    return false;
  }
  return typeof candidate.accessToken === "string"
    && typeof candidate.refreshToken === "string"
    && typeof candidate.expiresAt === "number"
    && typeof candidate.deviceId === "string" && candidate.deviceId.length > 0
    && typeof candidate.tenantId === "string" && candidate.tenantId.length > 0
    && typeof candidate.user?.id === "string"
    && typeof candidate.user.email === "string"
    && typeof candidate.user.name === "string";
}

export async function restoreSession(): Promise<StoredSession | undefined> {
  const value = await SecureStore.getItemAsync(SESSION_KEY);
  if (!value) return undefined;
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!isStoredSession(parsed)) throw new Error("Sessão local sem escopo.");
    const { branding: rawBranding, tenantName: rawTenantName, ...rest } = parsed;
    const branding = normalizeBranding(rawBranding);
    const tenantName = rawTenantName?.trim();
    const restored: StoredSession = {
      ...rest,
      ...(tenantName ? { tenantName } : {}),
      ...(branding ? { branding } : {}),
    };
    currentSession = restored;
    setActiveScope(restored);
    useAppStore.getState().setBrand(restored.branding, restored.tenantName);
    return restored;
  } catch {
    await SecureStore.deleteItemAsync(SESSION_KEY);
    currentSession = undefined;
    publishSignedOut();
    return undefined;
  }
}

async function persistSession(session: StoredSession): Promise<void> {
  currentSession = session;
  setActiveScope(session);
  useAppStore.getState().setBrand(session.branding, session.tenantName);
  await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session));
}

/** Roda uma etapa do login e marca a falha inesperada (rede, armazenamento) com a etapa. */
async function loginStep<T>(step: LoginStep, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof LoginError) throw error;
    throw new LoginError(step, error instanceof Error ? error.message : String(error));
  }
}

export async function login(email: string, password: string): Promise<StoredSession> {
  requireApiUrl();
  const { data, error, response } = await loginStep("conexao", () => api.POST("/auth/login", {
    params: { query: { client: "mobile" } },
    body: { email: email.trim().toLowerCase(), password, device: deviceInput() },
  }));
  if (error || !data?.access_token || !data.refresh_token) {
    throw new LoginError("credenciais", apiError(error, "E-mail ou senha inválidos.").message, response.status);
  }
  const user: SessionUser = { id: data.user.id, email: data.user.email, name: data.user.name };
  currentSession = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + (data.expires_in ?? 900) * 1000,
    deviceId: "",
    tenantId: "",
    user,
  };
  try {
    const registered = await loginStep("aparelho", () => api.POST("/devices", { body: deviceInput() }));
    if (registered.error || !registered.data) {
      throw new LoginError("aparelho", apiError(registered.error, "Não foi possível registrar este dispositivo.").message, registered.response.status);
    }
    const bootstrap = await loginStep("empresa", () => api.GET("/bootstrap"));
    if (bootstrap.error || !bootstrap.data?.active_tenant?.id) {
      throw new LoginError("empresa", apiError(bootstrap.error, "Não foi possível identificar a sua empresa.").message, bootstrap.response.status);
    }
    const activeTenant = bootstrap.data.active_tenant;
    const tenantName = activeTenant.name.trim();
    const branding = normalizeBranding(activeTenant.branding);
    const session: StoredSession = {
      ...currentSession,
      deviceId: registered.data.id,
      tenantId: activeTenant.id,
      ...(tenantName ? { tenantName } : {}),
      ...(branding ? { branding } : {}),
    };
    await loginStep("gravar", async () => {
      scopeFromSession(session);
      await persistSession(session);
      await resetPin(scopeFromSession(session));
    });
    return session;
  } catch (error) {
    currentSession = undefined;
    throw error;
  }
}

async function rotateRefresh(): Promise<StoredSession | undefined> {
  const session = currentSession;
  if (!session?.refreshToken || !session.deviceId) return undefined;
  try {
    const response = await fetch(`${requireApiUrl()}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ refresh_token: session.refreshToken, device_id: session.deviceId }),
    });
    if (!response.ok) {
      if (response.status === 401) await clearSession();
      return undefined;
    }
    const data = await response.json() as { access_token: string; refresh_token: string; expires_in: number };
    const next: StoredSession = {
      ...session,
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: Date.now() + data.expires_in * 1000,
    };
    await persistSession(next);
    return next;
  } catch {
    // Falha de rede não revoga a sessão nem apaga dados locais.
    return undefined;
  }
}

export async function refreshSession(): Promise<StoredSession | undefined> {
  refreshPromise ??= rotateRefresh().finally(() => { refreshPromise = undefined; });
  return refreshPromise;
}

export async function validSession(): Promise<StoredSession | undefined> {
  const session = currentSession ?? await restoreSession();
  if (!session) return undefined;
  if (session.expiresAt - Date.now() < 30_000) return refreshSession();
  return session;
}

export async function clearSession(): Promise<void> {
  currentSession = undefined;
  await SecureStore.deleteItemAsync(SESSION_KEY);
  publishSignedOut();
}

export async function logout(): Promise<void> {
  try { await api.POST("/auth/logout"); } catch (error) { void error; /* a sessão local sempre é removida em clearSession() abaixo */ }
  await clearSession();
}

// Registra o provedor de token para o cliente HTTP sem criar ciclo client <-> session.
setSessionTokenProvider({ getSession, validSession, refreshSession });
