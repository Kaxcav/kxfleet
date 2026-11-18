import { describe, expect, it } from "vitest";
import { informedAverage, isInformed } from "./portal-distribuidor-utils";

describe("dados informados no cadastro do distribuidor", () => {
  it("zero de fábrica não conta como informado", () => {
    expect(isInformed(0)).toBe(false);
    expect(isInformed(undefined)).toBe(false);
    expect(isInformed(Number.NaN)).toBe(false);
    expect(isInformed(-1)).toBe(false);
    expect(isInformed(0.1)).toBe(true);
    expect(isInformed(95)).toBe(true);
  });
  it("a média usa só quem informou", () => {
    expect(informedAverage([0, 0, 0])).toBeUndefined();
    expect(informedAverage([])).toBeUndefined();
    expect(informedAverage([0, 4, 6])).toBe(5);
    expect(informedAverage([90, undefined, 80])).toBe(85);
  });
});
