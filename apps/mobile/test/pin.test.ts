import { createHash } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { scopeA, scopeB, sessionFor } from "./helpers/fixtures";

const secure = vi.hoisted(() => ({ values: new Map<string, string>() }));
vi.mock("expo-secure-store", () => ({
  getItemAsync: async (key: string) => secure.values.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => { secure.values.set(key, value); },
  deleteItemAsync: async (key: string) => { secure.values.delete(key); },
}));
vi.mock("expo-crypto", () => ({
  CryptoDigestAlgorithm: { SHA256: "SHA-256" },
  digestStringAsync: async (_algorithm: string, value: string) => createHash("sha256").update(value).digest("hex"),
}));

beforeEach(() => {
  vi.resetModules();
  secure.values.clear();
});

async function activate(scope = scopeA) {
  const scopeApi = await import("../src/db/scope");
  scopeApi.setActiveScope(sessionFor(scope));
  return import("../src/api/pin");
}

describe("PIN persistente por conta", () => {
  it("mantém bloqueio após reinício, aplica backoff progressivo e reseta só no sucesso", async () => {
    let pin = await activate();
    await pin.setPin("2468");
    const start = 1_000;
    for (let attempt = 1; attempt < 5; attempt += 1) {
      expect((await pin.verifyPin("0000", start)).remainingMs).toBeUndefined();
    }
    const locked = await pin.verifyPin("0000", start);
    expect(locked).toMatchObject({ ok: false, lockedUntil: 31_000, remainingMs: 30_000 });

    vi.resetModules();
    pin = await activate();
    expect((await pin.verifyPin("2468", 2_000)).remainingMs).toBe(29_000);
    expect((await pin.verifyPin("0000", 31_001)).remainingMs).toBe(60_000);
    expect((await pin.verifyPin("2468", 91_002)).ok).toBe(true);
    expect((await pin.verifyPin("0000", 91_003)).remainingMs).toBeUndefined();
  });

  it("separa PIN e tentativas por usuário+tenant", async () => {
    const pinA = await activate(scopeA);
    await pinA.setPin("2468");
    for (let attempt = 0; attempt < 5; attempt += 1) await pinA.verifyPin("0000", 1_000);
    const pinB = await activate(scopeB);
    expect(await pinB.hasPin()).toBe(false);
    expect((await pinB.verifyPin("0000", 1_001)).remainingMs).toBeUndefined();
    await pinB.setPin("1357");
    expect((await pinB.verifyPin("1357", 1_002)).ok).toBe(true);
    const pinAAgain = await activate(scopeA);
    expect((await pinAAgain.verifyPin("2468", 1_003)).remainingMs).toBeGreaterThan(0);
  });
});
