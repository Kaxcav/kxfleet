import { describe, expect, it } from "vitest";
import { parseNodeSlaMinutes } from "./orquestrador-page";

describe("prazo da etapa do Orquestrador", () => {
  it("recusa negativo, zero, vazio e fração com o motivo, sem trocar por 1", () => {
    expect(parseNodeSlaMinutes("-15")).toEqual({ ok: false, message: "O prazo da etapa deve ser de pelo menos 1 minuto." });
    expect(parseNodeSlaMinutes("0")).toMatchObject({ ok: false });
    expect(parseNodeSlaMinutes("  ")).toEqual({ ok: false, message: "Informe o prazo da etapa (mínimo de 1 minuto)." });
    expect(parseNodeSlaMinutes("2,5")).toMatchObject({ ok: false });
    expect(parseNodeSlaMinutes("", true)).toMatchObject({ ok: false });
  });

  it("aceita minutos inteiros a partir de 1", () => {
    expect(parseNodeSlaMinutes("1")).toEqual({ ok: true, minutes: 1 });
    expect(parseNodeSlaMinutes(" 45 ")).toEqual({ ok: true, minutes: 45 });
  });
});
