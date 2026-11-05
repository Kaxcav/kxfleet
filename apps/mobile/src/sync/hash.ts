import canonicalize from "canonicalize";
import * as Crypto from "expo-crypto";

import type { ChecklistPayload, SyncChecklist } from "../types";

export type Digest = (value: string) => Promise<string>;

export function canonicalizeChecklist(payload: ChecklistPayload | SyncChecklist): string {
  const copy: Record<string, unknown> = { ...payload };
  delete copy.payload_hash;
  const canonical = canonicalize(copy);
  if (!canonical) {
    throw new Error("Não foi possível canonicalizar o checklist.");
  }
  return canonical;
}

const expoDigest: Digest = async (value) => Crypto.digestStringAsync(
  Crypto.CryptoDigestAlgorithm.SHA256,
  value,
);

export async function checklistHash(
  payload: ChecklistPayload | SyncChecklist,
  digest: Digest = expoDigest,
): Promise<string> {
  return digest(canonicalizeChecklist(payload));
}

export async function withPayloadHash(payload: ChecklistPayload): Promise<SyncChecklist> {
  return { ...payload, payload_hash: await checklistHash(payload) };
}
