import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { v7 as uuidv7 } from "uuid";

import { requireScope, type DataScope } from "../db/scope";

interface StoredPin { salt: string; hash: string }
interface PinAttempts { attempts: number; lockCount: number; lockedUntil: number }

export interface PinVerification {
  ok: boolean;
  lockedUntil?: number;
  remainingMs?: number;
}

const MAX_ATTEMPTS = 5;
const BASE_LOCK_MS = 30_000;
const MAX_LOCK_MS = 15 * 60_000;

function pinKey(scope: DataScope): string {
  return `kxfleet.pin.v2.${scope.userId}.${scope.tenantId}`;
}
function attemptsKey(scope: DataScope): string {
  return `kxfleet.pin-attempts.v2.${scope.userId}.${scope.tenantId}`;
}

async function readAttempts(scope: DataScope): Promise<PinAttempts> {
  const value = await SecureStore.getItemAsync(attemptsKey(scope));
  if (!value) return { attempts: 0, lockCount: 0, lockedUntil: 0 };
  try {
    const parsed = JSON.parse(value) as Partial<PinAttempts>;
    return {
      attempts: Number.isInteger(parsed.attempts) ? Math.max(0, parsed.attempts ?? 0) : 0,
      lockCount: Number.isInteger(parsed.lockCount) ? Math.max(0, parsed.lockCount ?? 0) : 0,
      lockedUntil: typeof parsed.lockedUntil === "number" && Number.isFinite(parsed.lockedUntil) ? Math.max(0, parsed.lockedUntil) : 0,
    };
  } catch {
    return { attempts: 0, lockCount: 0, lockedUntil: 0 };
  }
}

export async function resetPin(scope: DataScope = requireScope()): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(pinKey(scope)),
    SecureStore.deleteItemAsync(attemptsKey(scope)),
  ]);
}

export async function setPin(pin: string, scope: DataScope = requireScope()): Promise<void> {
  if (!/^\d{4,6}$/.test(pin)) throw new Error("O PIN deve ter de 4 a 6 dígitos.");
  const salt = uuidv7();
  const hash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${salt}:${pin}`);
  const stored: StoredPin = { salt, hash };
  await SecureStore.setItemAsync(pinKey(scope), JSON.stringify(stored));
  await SecureStore.deleteItemAsync(attemptsKey(scope));
}

export async function hasPin(scope: DataScope = requireScope()): Promise<boolean> {
  return Boolean(await SecureStore.getItemAsync(pinKey(scope)));
}

export async function verifyPin(pin: string, now = Date.now(), scope: DataScope = requireScope()): Promise<PinVerification> {
  const attempts = await readAttempts(scope);
  if (attempts.lockedUntil > now) {
    return { ok: false, lockedUntil: attempts.lockedUntil, remainingMs: attempts.lockedUntil - now };
  }
  const stored = await SecureStore.getItemAsync(pinKey(scope));
  if (!stored) return { ok: false };
  let matches = false;
  try {
    const parsed = JSON.parse(stored) as StoredPin;
    const hash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${parsed.salt}:${pin}`);
    let difference = hash.length === parsed.hash.length ? 0 : 1;
    const length = Math.min(hash.length, parsed.hash.length);
    for (let index = 0; index < length; index += 1) difference |= hash.charCodeAt(index) ^ parsed.hash.charCodeAt(index);
    matches = difference === 0;
  } catch {
    matches = false;
  }
  if (matches) {
    await SecureStore.deleteItemAsync(attemptsKey(scope));
    return { ok: true };
  }

  const nextAttempts = attempts.attempts + 1;
  let lockCount = attempts.lockCount;
  let lockedUntil = 0;
  if (nextAttempts >= MAX_ATTEMPTS) {
    lockCount += 1;
    const delay = Math.min(MAX_LOCK_MS, BASE_LOCK_MS * 2 ** Math.min(lockCount - 1, 8));
    lockedUntil = now + delay;
  }
  await SecureStore.setItemAsync(attemptsKey(scope), JSON.stringify({
    attempts: nextAttempts,
    lockCount,
    lockedUntil,
  } satisfies PinAttempts));
  return {
    ok: false,
    ...(lockedUntil ? { lockedUntil, remainingMs: lockedUntil - now } : {}),
  };
}
