import { describe, expect, it, vi } from "vitest";

import vectors from "../../../packages/contracts/testdata/hash-vectors.json";
import { canonicalizeChecklist, checklistHash } from "../src/sync/hash";
import type { ChecklistPayload } from "../src/types";

vi.mock("expo-crypto", () => ({
  CryptoDigestAlgorithm: { SHA256: "SHA-256" },
  CryptoEncoding: { UTF8: "UTF8" },
  digestStringAsync: vi.fn(),
}));

describe("hash JCS + SHA-256", () => {
  it("contém os cinco vetores compartilhados", () => {
    expect(vectors.vectors).toHaveLength(5);
  });

  for (const vector of vectors.vectors) {
    it(vector.name, async () => {
      const canonical = canonicalizeChecklist(vector.payload as ChecklistPayload);
      expect(canonical).toBe(vector.jcs);
      const digest = vi.fn(async (value: string) => {
        expect(value).toBe(vector.jcs);
        return vector.sha256;
      });
      await expect(checklistHash(vector.payload as ChecklistPayload, digest)).resolves.toBe(vector.sha256);
      const withHash = { ...vector.payload, payload_hash: "valor que não entra no JCS" };
      expect(canonicalizeChecklist(withHash as ChecklistPayload)).toBe(vector.jcs);
    });
  }
});
