import { describe, expect, it } from "vitest";
import { canConfirm, typedWordMatches, type ConfirmState } from "./confirm-rules";

const base: ConfirmState = { variant: "simple", pending: false, typed: "", confirmWord: "EXCLUIR", reason: "", minReasonLength: 3 };

describe("regras do ConfirmDialog", () => {
  it("simples: habilitado, exceto enquanto roda", () => {
    expect(canConfirm(base)).toBe(true);
    expect(canConfirm({ ...base, pending: true })).toBe(false);
  });
  it("digitar: só habilita com a palavra, sem diferenciar maiúsculas", () => {
    const typed = { ...base, variant: "typed" as const };
    expect(canConfirm(typed)).toBe(false);
    expect(canConfirm({ ...typed, typed: "exclu" })).toBe(false);
    expect(canConfirm({ ...typed, typed: " excluir " })).toBe(true);
    expect(canConfirm({ ...typed, typed: "EXCLUIR", pending: true })).toBe(false);
    expect(typedWordMatches("desativar", "DESATIVAR")).toBe(true);
    expect(typedWordMatches("Marcos Antunes", "marcos antunes")).toBe(true);
    expect(typedWordMatches("", "")).toBe(false);
  });
  it("motivo: exige o tamanho mínimo sem contar espaços", () => {
    const reason = { ...base, variant: "reason" as const };
    expect(canConfirm(reason)).toBe(false);
    expect(canConfirm({ ...reason, reason: "  ab  " })).toBe(false);
    expect(canConfirm({ ...reason, reason: "Freio" })).toBe(true);
  });
});
