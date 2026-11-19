import { describe, expect, it } from "vitest";
import { headerError, headerPayload, INVALID_PHONE_MESSAGE, responderError, validPhone } from "./header";

describe("validPhone e responderError", () => {
  it("aceita vazio no telefone opcional", () => {
    expect(responderError({ name: "Maria", email: "", phone: "" })).toBeUndefined();
    expect(responderError({ name: "Maria", email: "", phone: "   " })).toBeUndefined();
  });

  it.each([
    "(11) 91234-5678",
    "11 91234-5678",
    "11912345678",
    "11999990000",
    "(21) 3234-5678",
    "2132345678",
    "+55 (11) 91234-5678",
    "+55 11 91234-5678",
    "+5511912345678",
    "+55-11-91234-5678",
    "  (85) 98888-7777  ",
  ])("aceita telefone brasileiro válido: %s", (phone) => {
    expect(validPhone(phone)).toBe(true);
    expect(responderError({ name: "Maria", email: "", phone })).toBeUndefined();
  });

  it.each([
    "abcdef",
    "1191234567a",
    "123",
    "91234-5678",
    "3234-5678",
    "119123456789",
    "+1 (212) 555-0199",
    "(00) 91234-5678",
    "(10) 91234-5678",
    "(11) 01234-5678",
    "(11 91234-5678",
    ")11( 91234-5678",
    "11--912345678",
    "-11912345678",
    "9".repeat(31),
  ])("recusa telefone inválido: %s", (phone) => {
    expect(validPhone(phone)).toBe(false);
    expect(responderError({ name: "Maria", email: "", phone })).toEqual({
      field: "phone",
      message: INVALID_PHONE_MESSAGE,
    });
  });

  it("mantém validação de nome e e-mail", () => {
    expect(responderError({ name: "  ", email: "", phone: "" })?.field).toBe("name");
    expect(responderError({ name: "Maria", email: "invalido", phone: "" })?.field).toBe("email");
  });
});

describe("cabeçalho do formulário", () => {
  const fields = [
    { code: "turno", label: "Turno", choice_list: true, required: true, options: ["Manhã", "Noite"] },
    { code: "obra", label: "Obra", choice_list: false, required: false },
  ];

  it("cobra obrigatório e opção válida e monta payload limpo", () => {
    expect(headerError(fields, {})).toEqual({ code: "turno", message: "Preencha “Turno”." });
    expect(headerError(fields, { turno: "Tarde" })).toEqual({ code: "turno", message: "Escolha uma opção válida em “Turno”." });
    expect(headerError(fields, { turno: "Manhã" })).toBeUndefined();
    expect(headerPayload(fields, { turno: " Manhã ", obra: "  " })).toEqual({ turno: "Manhã" });
  });
});
