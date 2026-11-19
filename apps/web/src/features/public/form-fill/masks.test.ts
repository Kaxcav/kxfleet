import { describe, expect, it } from "vitest";
import {
  composeDateTime, currencyFieldText, fromInput, maskCurrency, maskDate, maskDateTime, maskTime, parseCurrency, parseDateInput, parseDecimalInput,
  parseIntegerInput, parseTimeInput, sanitizeIntegerInput, splitDateTime, toDisplay, validRfc3339,
} from "./masks";
import { applyEmailDomain, EMAIL_DOMAINS, numberAnswer, numberFieldText, plateText, showEmailDomains } from "./input-answers";

describe("moeda", () => {
  it("entra pelos centavos, como no caixa eletrônico", () => {
    expect(maskCurrency("5")).toBe("R$ 0,05");
    expect(maskCurrency("R$ 0,05" + "7")).toBe("R$ 0,57");
    expect(maskCurrency("123456")).toBe("R$ 1.234,56");
    expect(maskCurrency("R$ 1.234,56")).toBe("R$ 1.234,56");
    expect(maskCurrency("abc")).toBe("");
    expect(maskCurrency("000")).toBe("");
  });
  it("converte de volta para número", () => {
    expect(parseCurrency("R$ 1.234,56")).toBe(1234.56);
    expect(parseCurrency("")).toBeNull();
    expect(currencyFieldText(undefined, 12.5)).toBe("R$ 12,50");
  });
  it("a resposta de moeda guarda a máscara digitada e o número", () => {
    const a = numberAnswer({ type: "currency" }, "123456");
    expect(a.numberInput).toBe("R$ 1.234,56");
    expect(a.valueNumber).toBe(1234.56);
    expect(numberFieldText({ type: "currency" }, a)).toBe("R$ 1.234,56");
  });
});

describe("número com vírgula", () => {
  it("aceita vírgula ou ponto, mas não os dois", () => {
    expect(parseDecimalInput("12,5")).toEqual({ value: 12.5, valid: true });
    expect(parseDecimalInput("12.5")).toEqual({ value: 12.5, valid: true });
    expect(parseDecimalInput("1.234,5").valid).toBe(false);
    expect(parseDecimalInput("abc").valid).toBe(false);
    expect(parseDecimalInput("")).toEqual({ value: null, valid: true });
  });
  it("mantém o texto digitado no campo", () => {
    const a = numberAnswer({ type: "decimal" }, "12,");
    expect(numberFieldText({ type: "decimal" }, a)).toBe("12,");
  });

  it("numérico inteiro não deixa entrar vírgula e recusa decimal, enquanto decimal continua aceitando vírgula", () => {
    expect(sanitizeIntegerInput("2,")).toBe("2");
    expect(sanitizeIntegerInput("2,5")).toBe("25");
    expect(sanitizeIntegerInput("-14.8")).toBe("-148");
    expect(parseIntegerInput("42")).toEqual({ value: 42, valid: true });
    expect(parseIntegerInput("2,5")).toEqual({ value: null, valid: false });
    expect(numberAnswer({ type: "number" }, "2,5").numberInvalid).toBe(true);
    expect(numberAnswer({ type: "decimal" }, "2,5")).toMatchObject({ valueNumber: 2.5, numberInvalid: false });
  });
});

describe("data e hora", () => {
  it("máscaras", () => {
    expect(maskDate("18112026")).toBe("18/11/2026");
    expect(maskDate("181")).toBe("18/1");
    expect(maskTime("1530")).toBe("15:30");
    expect(maskDateTime("181120261530")).toBe("18/11/2026 15:30");
  });
  it("converte para o formato do contrato", () => {
    expect(parseDateInput("18/11/2026")).toBe("2026-11-18");
    expect(parseDateInput("31/02/2026")).toBeUndefined();
    expect(parseTimeInput("24:00")).toBeUndefined();
    expect(fromInput("date_only", "18112026")).toBe("2026-11-18");
    expect(fromInput("date_only", "1811")).toBe("18/11");
    expect(fromInput("time_only", "0930")).toBe("09:30");
    expect(toDisplay("date_only", "2026-11-18")).toBe("18/11/2026");
  });
  it("data e hora ficam em RFC 3339 com fuso e separam de novo sem perder o que foi digitado", () => {
    const value = composeDateTime("18/11/2026", "15:30");
    expect(validRfc3339(value)).toBe(true);
    expect(value.startsWith("2026-11-18T15:30:00")).toBe(true);
    expect(splitDateTime(value)).toEqual({ date: "18/11/2026", time: "15:30" });
    const partial = composeDateTime("18/1", "15");
    expect(splitDateTime(partial)).toEqual({ date: "18/1", time: "15" });
  });
});

describe("e-mail e placa", () => {
  it("atalhos de domínio", () => {
    expect(EMAIL_DOMAINS).toEqual(["@gmail.com", "@hotmail.com", "@outlook.com.br", "@outlook.com"]);
    expect(applyEmailDomain("joao", "@gmail.com")).toBe("joao@gmail.com");
    expect(applyEmailDomain("joao@hot", "@outlook.com")).toBe("joao@outlook.com");
    expect(showEmailDomains("")).toBe(false);
    expect(showEmailDomains("joao")).toBe(true);
    expect(showEmailDomains("joao@gmail.com")).toBe(false);
  });
  it("placa em maiúsculas e sem espaços", () => {
    expect(plateText(" abc 1d23 ")).toBe("ABC1D23");
  });
});
