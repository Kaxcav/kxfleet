import * as SecureStore from "expo-secure-store";

import { clearActiveScope, scopeFromSession, setActiveScope } from "../db/scope";
import { useAppStore } from "../store/app";
import type { SessionUser, StoredSession } from "../types";
import { api, apiError, deviceInput, requireApiUrl } from "./client";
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
    currentSession = parsed;
    setActiveScope(parsed);
    return parsed;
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
  await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session));
}

export async function login(email: string, password: string): Promise<StoredSession> {
  requireApiUrl();
  const { data, error } = await api.POST("/auth/login", {
    params: { query: { client: "mobile" } },
    body: { email: email.trim().toLowerCase(), password, device: deviceInput() },
  });
  if (error || !data?.access_token || !data.refresh_token) {
    throw apiError(error, "E-mail ou senha inválidos.");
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
  const registered = await api.POST("/devices", { body: deviceInput() });
  if (registered.error || !registered.data) {
    currentSession = undefined;
    throw apiError(registered.error, "Não foi possível registrar este dispositivo.");
  }
  const bootstrap = await api.GET("/bootstrap");
  if (bootstrap.error || !bootstrap.data) {
    currentSession = undefined;
    throw apiError(bootstrap.error, "Não foi possível identificar o tenant da sessão.");
  }
  const session: StoredSession = {
    ...currentSession,
    deviceId: registered.data.id,
    tenantId: bootstrap.data.active_tenant.id,
  };
  scopeFromSession(session);
  await persistSession(session);
  await resetPin(scopeFromSession(session));
  return session;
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
