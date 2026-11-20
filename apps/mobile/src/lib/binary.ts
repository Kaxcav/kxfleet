// Import estático: o import tardio fazia o app recarregar no modo de teste (Expo Go) ao tirar foto.
import { CryptoDigestAlgorithm, digest } from "expo-crypto";

export function base64ToBytes(value: string): Uint8Array {
  const normalized = value.replace(/^data:[^;]+;base64,/, "").replace(/\s/g, "");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(normalized) || normalized.length % 4 !== 0) {
    throw new Error("Conteúdo base64 inválido.");
  }
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const outputLength = normalized.length === 0
    ? 0
    : (normalized.length / 4) * 3 - (normalized.endsWith("==") ? 2 : normalized.endsWith("=") ? 1 : 0);
  const output = new Uint8Array(outputLength);
  let offset = 0;
  for (let index = 0; index < normalized.length; index += 4) {
    const a = alphabet.indexOf(normalized[index] ?? "");
    const b = alphabet.indexOf(normalized[index + 1] ?? "");
    const cChar = normalized[index + 2] ?? "=";
    const dChar = normalized[index + 3] ?? "=";
    const c = cChar === "=" ? 0 : alphabet.indexOf(cChar);
    const d = dChar === "=" ? 0 : alphabet.indexOf(dChar);
    const chunk = (a << 18) | (b << 12) | (c << 6) | d;
    if (offset < outputLength) output[offset++] = (chunk >> 16) & 255;
    if (offset < outputLength) output[offset++] = (chunk >> 8) & 255;
    if (offset < outputLength) output[offset++] = chunk & 255;
  }
  return output;
}

export async function sha256Bytes(bytes: Uint8Array): Promise<string> {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const hashed = new Uint8Array(await digest(CryptoDigestAlgorithm.SHA256, buffer));
  return Array.from(hashed, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
