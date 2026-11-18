import { describe, expect, it } from "vitest";
import { fileProblem, limitHint, shouldShrink } from "./rules";

const MIB = 1024 * 1024;
const file = (type: string, name: string, size: number) => ({ type, name, size });

describe("fileProblem", () => {
  it("aceita foto até 5 MB e recusa acima", () => {
    expect(fileProblem("evidence", file("image/jpeg", "a.jpg", 5 * MIB))).toBeUndefined();
    expect(fileProblem("evidence", file("image/jpeg", "a.jpg", 5 * MIB + 1))).toContain("5 MB");
  });
  it("NF aceita PDF e XML até 15 MB, e recusa outro formato", () => {
    expect(fileProblem("nf_parts", file("application/pdf", "nf.pdf", 15 * MIB))).toBeUndefined();
    expect(fileProblem("nf_services", file("text/xml", "nf.xml", 10))).toBeUndefined();
    expect(fileProblem("boleto", file("application/zip", "x.zip", 10))).toContain("formato");
    expect(fileProblem("nf_parts", file("application/pdf", "nf.pdf", 15 * MIB + 1))).toContain("15 MB");
  });
  it("evidência não aceita PDF; assinatura só PNG até 2 MB", () => {
    expect(fileProblem("evidence", file("application/pdf", "a.pdf", 10))).toContain("foto");
    expect(fileProblem("signature", file("image/jpeg", "s.jpg", 10))).toContain("PNG");
    expect(fileProblem("signature", file("image/png", "s.png", 2 * MIB + 1))).toContain("2 MB");
    expect(fileProblem("signature", file("image/png", "s.png", 100))).toBeUndefined();
  });
  it("arquivo vazio é recusado e o tipo vem da extensão quando o sistema não informa", () => {
    expect(fileProblem("evidence", file("image/png", "a.png", 0))).toContain("vazio");
    expect(fileProblem("nf_parts", file("", "nota.pdf", 10))).toBeUndefined();
  });
});

describe("shouldShrink e aviso", () => {
  it("só foto grande é refeita menor", () => {
    expect(shouldShrink("evidence", file("image/jpeg", "a.jpg", 6 * MIB))).toBe(true);
    expect(shouldShrink("evidence", file("image/jpeg", "a.jpg", MIB))).toBe(false);
    expect(shouldShrink("nf_parts", file("image/jpeg", "a.jpg", 20 * MIB))).toBe(false);
  });
  it("avisa o limite antes de escolher", () => {
    expect(limitHint("evidence")).toBe("foto, até 5 MB");
    expect(limitHint("nf_parts")).toBe("PDF, foto ou XML, até 15 MB");
  });
});
