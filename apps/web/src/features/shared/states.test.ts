import { describe, expect, it } from "vitest";
import { elapsedLabel } from "./states";

describe("tempo decorrido em palavras", () => {
  it("nunca mostra segundos", () => {
    expect(elapsedLabel(61)).toBe("há 1 min");
    expect(elapsedLabel(59 * 60)).toBe("há 59 min");
  });
  it("passa para horas e minutos", () => {
    expect(elapsedLabel(3600)).toBe("há 1 h");
    expect(elapsedLabel(9386)).toBe("há 2 h 36 min");
  });
  it("passa para dias", () => {
    expect(elapsedLabel(86400)).toBe("há 1 dia");
    expect(elapsedLabel(3 * 86400 + 500)).toBe("há 3 dias");
  });
});
