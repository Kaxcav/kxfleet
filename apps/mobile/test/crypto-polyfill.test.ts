import { randomFillSync } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

vi.mock("expo-crypto", () => ({
  getRandomValues: (array: Uint8Array) => randomFillSync(array),
}));

describe("gerador aleatório no aparelho", () => {
  it("instala crypto.getRandomValues quando o motor não tem (como o Hermes do celular)", async () => {
    const { installCryptoPolyfill } = await import("../src/lib/crypto-polyfill");
    const phone: { crypto?: { getRandomValues?: <T extends ArrayBufferView | null>(array: T) => T } } = {};
    installCryptoPolyfill(phone);
    const bytes = new Uint8Array(16);
    expect(phone.crypto?.getRandomValues?.(bytes)).toBe(bytes);
    expect(bytes.some((b) => b !== 0)).toBe(true);
  });

  it("não troca um gerador que já existe", async () => {
    const { installCryptoPolyfill } = await import("../src/lib/crypto-polyfill");
    const own = <T extends ArrayBufferView | null>(array: T) => array;
    const target = { crypto: { getRandomValues: own } };
    installCryptoPolyfill(target);
    expect(target.crypto.getRandomValues).toBe(own);
  });
});
