import { describe, expect, it, vi } from "vitest";

vi.mock("expo-crypto", () => ({ CryptoDigestAlgorithm: { SHA256: "SHA-256" }, digest: vi.fn() }));

import { IMAGE_LONG_EDGE_PX, IMAGE_QUALITY, IMAGE_RECOMPRESS_ABOVE_BYTES, planImageCompression } from "../src/lib/binary";

describe("plano de compressão da imagem anexada", () => {
  it("foto de 12 MP (4000x3000) reduz o lado maior a 1600 px e recomprime", () => {
    expect(planImageCompression({ width: 4000, height: 3000, bytes: 1_900_000, isPng: false }))
      .toEqual({ recompress: true, resize: { width: IMAGE_LONG_EDGE_PX }, compress: IMAGE_QUALITY });
  });
  it("foto em pé reduz pela altura", () => {
    expect(planImageCompression({ width: 3000, height: 4000, bytes: 900_000, isPng: false }).resize).toEqual({ height: IMAGE_LONG_EDGE_PX });
  });
  it("imagem pequena e leve passa direto, sem perder qualidade", () => {
    expect(planImageCompression({ width: 1280, height: 720, bytes: 300_000, isPng: false }).recompress).toBe(false);
  });
  it("imagem dentro de 1600 px mas pesada (acima de 700 KB) só recomprime, sem redimensionar", () => {
    const plan = planImageCompression({ width: 1600, height: 1200, bytes: IMAGE_RECOMPRESS_ABOVE_BYTES + 1, isPng: false });
    expect(plan.recompress).toBe(true);
    expect(plan.resize).toBeUndefined();
  });
  it("PNG sempre vira JPEG; sem dimensões conhecidas não redimensiona", () => {
    expect(planImageCompression({ width: 100, height: 100, bytes: 1000, isPng: true }).recompress).toBe(true);
    expect(planImageCompression({ bytes: 3_000_000, isPng: false })).toEqual({ recompress: true, compress: IMAGE_QUALITY });
  });
});
