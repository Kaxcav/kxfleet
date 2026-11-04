import { describe, expect, it } from "vitest";
import { formatInt } from "./format";

describe("format", () => {
  it("formata inteiros em pt-BR", () => {
    expect(formatInt(1234567)).toBe("1.234.567");
  });
});
