import { getRandomValues } from "expo-crypto";

/**
 * O React Native (Hermes) não tem `crypto.getRandomValues`, e o Expo não o instala. A biblioteca
 * `uuid` (v7, usada no PIN, nas vistorias, fotos e assinaturas) precisa dele e lança "crypto.
 * getRandomValues() not supported" — foi o que travou "Salvar PIN" no primeiro teste em aparelho.
 * Este módulo entrega o gerador seguro do `expo-crypto` no lugar. Importado primeiro em app/_layout.tsx.
 */
type RandomFn = <T extends ArrayBufferView | null>(array: T) => T;

export function installCryptoPolyfill(target: { crypto?: { getRandomValues?: RandomFn } } = globalThis as never): void {
  if (typeof target.crypto?.getRandomValues === "function") return;
  const random: RandomFn = (array) => {
    if (array) getRandomValues(array as unknown as Uint8Array);
    return array;
  };
  if (target.crypto) {
    Object.defineProperty(target.crypto, "getRandomValues", { value: random, configurable: true, writable: true });
  } else {
    Object.defineProperty(target, "crypto", { value: { getRandomValues: random }, configurable: true, writable: true });
  }
}

installCryptoPolyfill();
