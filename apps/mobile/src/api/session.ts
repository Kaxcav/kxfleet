import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { v7 as uuidv7 } from "uuid";

import type { SessionUser, StoredSession } from "../types";
import { api, apiError, deviceInput, requireApiUrl } from "./client";

const SESSION_KEY = "kxfleet.session.v1";
const PIN_KEY = "kxfleet.pin.v1";
let currentSession: StoredSession | undefined;
let refreshPromise: Promise<StoredSession | undefined> | undefined;

interface StoredPin { salt: string; hash: string }

export function getSession(): StoredSession | undefined {
  return currentSession;
}

export async function restoreSession(): Promise<StoredSession | undefined> {
  const value = await SecureStore.getItemAsync(SESSION_KEY);
  if (!value) return undefined;
  try {
    currentSession = JSON.parse(value) as StoredSession;
    return currentSession;
  } catch {
    await SecureStore.deleteItemAsync(SESSION_KEY);
    return undefined;
  }
}

async function persistSession(session: StoredSession): Promise<void> {
  currentSession = session;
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
    user,
  };
  const registered = await api.POST("/devices", { body: deviceInput() });
  if (registered.error || !registered.data) {
    currentSession = undefined;
    throw apiError(registered.error, "Não foi possível registrar este dispositivo.");
  }
  const session: StoredSession = { ...currentSession, deviceId: registered.data.id };
  await SecureStore.deleteItemAsync(PIN_KEY);
  await persistSession(session);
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

export async function setPin(pin: string): Promise<void> {
  if (!/^\d{4,6}$/.test(pin)) throw new Error("O PIN deve ter de 4 a 6 dígitos.");
  const salt = uuidv7();
  const hash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${salt}:${pin}`);
  const stored: StoredPin = { salt, hash };
  await SecureStore.setItemAsync(PIN_KEY, JSON.stringify(stored));
}

export async function hasPin(): Promise<boolean> {
  return Boolean(await SecureStore.getItemAsync(PIN_KEY));
}

export async function verifyPin(pin: string): Promise<boolean> {
  const stored = await SecureStore.getItemAsync(PIN_KEY);
  if (!stored) return false;
  try {
    const parsed = JSON.parse(stored) as StoredPin;
    const hash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${parsed.salt}:${pin}`);
    if (hash.length !== parsed.hash.length) return false;
    let difference = 0;
    for (let index = 0; index < hash.length; index += 1) difference |= hash.charCodeAt(index) ^ parsed.hash.charCodeAt(index);
    return difference === 0;
  } catch {
    return false;
  }
}

export async function clearSession(): Promise<void> {
  currentSession = undefined;
  await SecureStore.deleteItemAsync(SESSION_KEY);
}

export async function logout(): Promise<void> {
  try { await api.POST("/auth/logout"); } catch { /* a sessão local sempre é removida */ }
  await clearSession();
}
