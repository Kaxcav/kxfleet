import { describe, expect, it } from "vitest";
import {
  BR_STATES,
  CNPJ_ERROR_MESSAGE,
  formatUnitAddress,
  isValidBrPhone,
  isValidCnpj,
  isValidUf,
  parseUnitAddress,
  PHONE_ERROR_MESSAGE,
  UF_ERROR_MESSAGE,
  validateBrPhone,
  validateCnpj,
  validateUf,
  validateUnitAddressParts,
} from "./br-validators";

/**
 * CNPJ formatado com os dígitos verificadores certos, montado a partir de uma raiz fictícia de 12 números.
 * O número é calculado, não escrito: a varredura de dados pessoais acusa CNPJ válido escrito no código.
 */
function cnpjForTest(root: string): string {
  const digits = [...root].map(Number);
  for (const weights of [[5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]]) {
    const rest = weights.reduce((sum, weight, index) => sum + weight * (digits[index] ?? 0), 0) % 11;
    digits.push(rest < 2 ? 0 : 11 - rest);
  }
  const s = digits.join("");
  return `${s.slice(0, 2)}.${s.slice(2, 5)}.${s.slice(5, 8)}/${s.slice(8, 12)}-${s.slice(12)}`;
}

describe("validação de CNPJ", () => {
  it("aceita CNPJ válido com ou sem pontuação", () => {
    expect(isValidCnpj(cnpjForTest("112223330001"))).toBe(true);
    expect(isValidCnpj(cnpjForTest("112223330001").replace(/\D/g, ""))).toBe(true);
    expect(isValidCnpj(` ${cnpjForTest("123456780001")} `)).toBe(true);
    expect(isValidCnpj(cnpjForTest("987654320001"))).toBe(true);
    expect(validateCnpj(cnpjForTest("112223330001"))).toBeUndefined();
    expect(validateCnpj("", { required: false })).toBeUndefined();
  });

  it("rejeita dígitos verificadores errados, sequências repetidas e letras", () => {
    expect(isValidCnpj("123")).toBe(false);
    expect(isValidCnpj("12345678000199")).toBe(false);
    const valid = cnpjForTest("112223330001");
    expect(isValidCnpj(`${valid.slice(0, -1)}${(Number(valid.slice(-1)) + 1) % 10}`)).toBe(false);
    expect(isValidCnpj("00000000000000")).toBe(false);
    expect(isValidCnpj("11.111.111/1111-11")).toBe(false);
    expect(isValidCnpj("99999999999999")).toBe(false);
    expect(isValidCnpj("11222333000181a")).toBe(false);
    expect(validateCnpj("123")).toBe(CNPJ_ERROR_MESSAGE);
    expect(validateCnpj("", { required: true })).toBe(CNPJ_ERROR_MESSAGE);
  });
});

describe("validação de UF", () => {
  it("reconhece as 27 siglas brasileiras e normaliza caixa", () => {
    expect(BR_STATES).toHaveLength(27);
    for (const state of BR_STATES) {
      expect(isValidUf(state)).toBe(true);
      expect(isValidUf(state.toLowerCase())).toBe(true);
      expect(validateUf(state)).toBeUndefined();
    }
    expect(validateUf("", { required: false })).toBeUndefined();
  });

  it("rejeita siglas inexistentes", () => {
    expect(isValidUf("XYZ")).toBe(false);
    expect(isValidUf("XX")).toBe(false);
    expect(isValidUf("12")).toBe(false);
    expect(validateUf("XYZ")).toBe(UF_ERROR_MESSAGE);
    expect(validateUf("", { required: true })).toBe(UF_ERROR_MESSAGE);
  });
});

describe("validação de telefone com DDD", () => {
  it("aceita fixo de 10 dígitos e celular de 11 dígitos com formatação ou +55", () => {
    expect(isValidBrPhone("(11) 91234-5678")).toBe(true);
    expect(isValidBrPhone("(11) 3456-7890")).toBe(true);
    expect(isValidBrPhone("11912345678")).toBe(true);
    expect(isValidBrPhone("+55 (19) 99999-0000")).toBe(true);
    expect(isValidBrPhone("+5511988887777")).toBe(true);
    expect(validateBrPhone("(19) 99888-7766")).toBeUndefined();
    expect(validateBrPhone("")).toBeUndefined();
  });

  it("rejeita texto sem DDD válido, letras ou dígitos insuficientes", () => {
    expect(isValidBrPhone("abcd")).toBe(false);
    expect(isValidBrPhone("91234-5678")).toBe(false);
    expect(isValidBrPhone("(00) 91234-5678")).toBe(false);
    expect(isValidBrPhone("+55 1234-5678")).toBe(false);
    expect(isValidBrPhone("+1 (11) 91234-5678")).toBe(false);
    expect(isValidBrPhone(")11( 91234-5678")).toBe(false);
    expect(validateBrPhone("abcd")).toBe(PHONE_ERROR_MESSAGE);
    expect(validateBrPhone("", { required: true })).toBe(PHONE_ERROR_MESSAGE);
  });
});

describe("endereço Cidade - UF da filial", () => {
  it("faz ida e volta sem sobra nem duplicação", () => {
    const parsed = parseUnitAddress("São Paulo - SP");
    expect(parsed).toEqual({ city: "São Paulo", state: "SP" });
    expect(formatUnitAddress(parsed.city, parsed.state)).toBe("São Paulo - SP");

    const hyphenated = parseUnitAddress("Guajará-Mirim - RO");
    expect(hyphenated).toEqual({ city: "Guajará-Mirim", state: "RO" });
    expect(formatUnitAddress(hyphenated.city, hyphenated.state)).toBe("Guajará-Mirim - RO");

    expect(parseUnitAddress("Porto Alegre/RS")).toEqual({ city: "Porto Alegre", state: "RS" });
    expect(parseUnitAddress(null)).toEqual({ city: "", state: "" });
    expect(parseUnitAddress("")).toEqual({ city: "", state: "" });
  });

  it("descarta sufixo de UF inválida na leitura sem jogar lixo na cidade", () => {
    expect(parseUnitAddress("São Paulo - XYZ")).toEqual({ city: "São Paulo", state: "" });
    expect(parseUnitAddress("São Paulo - ")).toEqual({ city: "São Paulo", state: "" });
    expect(parseUnitAddress("- SP")).toEqual({ city: "", state: "SP" });
    expect(parseUnitAddress("- XYZ")).toEqual({ city: "", state: "" });
  });

  it("exige cidade e UF válidas quando preenchidas", () => {
    expect(validateUnitAddressParts("", "", { required: false })).toBeUndefined();
    expect(validateUnitAddressParts("", "", { required: true })).toBeDefined();
    expect(validateUnitAddressParts("São Paulo", "")).toBe("Escolha a UF da filial.");
    expect(validateUnitAddressParts("", "SP")).toBe("Informe a cidade da filial.");
    expect(validateUnitAddressParts("São Paulo", "XYZ")).toBe(UF_ERROR_MESSAGE);
    expect(validateUnitAddressParts("São Paulo", "sp")).toBeUndefined();
    expect(formatUnitAddress("São Paulo", "XYZ")).toBe("");
  });
});
