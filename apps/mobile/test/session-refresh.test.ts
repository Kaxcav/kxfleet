import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

import { scopeA, sessionFor } from "./helpers/fixtures";

const secure = vi.hoisted(() => ({ values: new Map<string, string>() }));
vi.mock("expo-secure-store", () => ({
  getItemAsync: async (key: string) => secure.values.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => { secure.values.set(key, value); },
  deleteItemAsync: async (key: string) => { secure.values.delete(key); },
}));
vi.mock("expo-constants", () => ({ default: { expoConfig: { version: "1.0.0", extra: { apiUrl: "https://api.test" } } } }));
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-crypto", () => ({ digestStringAsync: vi.fn(), CryptoDigestAlgorithm: { SHA256: "SHA-256" } }));

beforeEach(() => {
  vi.resetModules();
  secure.values.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

async function restore() {
  const stored = sessionFor(scopeA);
  secure.values.set("kxfleet.session.v2", JSON.stringify(stored));
  const session = await import("../src/api/session");
  const store = (await import("../src/store/app")).useAppStore;
  await session.restoreSession();
  store.getState().setAuth("pin", stored);
  return { session, store, stored };
}

describe("adapter de refresh e revogação", () => {
  it("refresh 401 limpa sessão e propaga login uma única vez para chamadas concorrentes", async () => {
    const { session, store } = await restore();
    let finish: ((response: Response) => void) | undefined;
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { finish = resolve; }));
    vi.stubGlobal("fetch", fetchMock);
    const first = session.refreshSession();
    const second = session.refreshSession();
    finish?.(new Response(null, { status: 401 }));
    await expect(first).resolves.toBeUndefined();
    await expect(second).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(session.getSession()).toBeUndefined();
    expect(secure.values.has("kxfleet.session.v2")).toBe(false);
    expect(store.getState().authStatus).toBe("login");
    expect(store.getState().session).toBeUndefined();
  });

  it("falha de rede no refresh preserva sessão, escopo e área autenticada", async () => {
    const { session, store, stored } = await restore();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    await expect(session.refreshSession()).resolves.toBeUndefined();
    expect(session.getSession()).toEqual(stored);
    expect(secure.values.has("kxfleet.session.v2")).toBe(true);
    expect(store.getState().authStatus).toBe("pin");
  });
});
