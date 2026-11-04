import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import canonicalize from "canonicalize";
import { describe, expect, it } from "vitest";

interface HashVector {
  name: string;
  payload: Record<string, unknown>;
  jcs: string;
  sha256: string;
}

interface HashVectorsFile {
  description: string;
  algorithm: string;
  vectors: HashVector[];
}

// Vetores compartilhados com o teste Go
// (apps/api/internal/checklist/hash_test.go) — Parte 8.3: os dois lados
// precisam produzir bytes idênticos.
const vectorsPath = fileURLToPath(
  new URL("../testdata/hash-vectors.json", import.meta.url),
);
const data = JSON.parse(readFileSync(vectorsPath, "utf8")) as HashVectorsFile;

describe("hash-vectors (JCS RFC 8785 + SHA-256)", () => {
  it("contém exatamente 5 vetores", () => {
    expect(data.vectors).toHaveLength(5);
  });

  for (const vector of data.vectors) {
    it(vector.name, () => {
      const canon = canonicalize(vector.payload);
      expect(canon).toBeDefined();
      expect(canon).toBe(vector.jcs);
      const hex = createHash("sha256").update(canon ?? "", "utf8").digest("hex");
      expect(hex).toBe(vector.sha256);
      // o campo payload_hash nunca entra no cálculo (Parte 3.4)
      const withHash: Record<string, unknown> = {
        ...vector.payload,
        payload_hash: vector.sha256,
      };
      delete withHash["payload_hash"];
      expect(canonicalize(withHash)).toBe(vector.jcs);
    });
  }
});
