import { describe, expect, it } from "vitest";
import { MODULE_DISABLED_MESSAGE } from "./module-disabled";
import {
  DEFAULT_RATE_LIMIT_MESSAGE,
  entraStartErrorMessage,
  isEntraRedirect,
  parseRetryAfter,
  parseRetrySecondsFromDetail,
  rateLimitMessage,
  SSO_NOT_CONFIGURED_MESSAGE,
  SSO_UNAVAILABLE_MESSAGE,
} from "./login-messages";

describe("parseRetryAfter", () => {
  it("lê segundos numéricos em texto ou número", () => {
    expect(parseRetryAfter("60")).toBe(60);
    expect(parseRetryAfter(" 125 ")).toBe(125);
    expect(parseRetryAfter(45)).toBe(45);
    expect(parseRetryAfter(12.2)).toBe(13);
  });

  it("lê data HTTP futura e ignora datas passadas ou valores inválidos", () => {
    const now = Date.UTC(2026, 10, 18, 21, 0, 0);
    expect(parseRetryAfter("Wed, 18 Nov 2026 21:02:00 GMT", now)).toBe(120);
    expect(parseRetryAfter("Wed, 18 Nov 2026 20:59:00 GMT", now)).toBeUndefined();
    expect(parseRetryAfter("0")).toBeUndefined();
    expect(parseRetryAfter(-10)).toBeUndefined();
    expect(parseRetryAfter("")).toBeUndefined();
    expect(parseRetryAfter("invalido")).toBeUndefined();
    expect(parseRetryAfter(null)).toBeUndefined();
    expect(parseRetryAfter(undefined)).toBeUndefined();
  });
});

describe("parseRetrySecondsFromDetail", () => {
  it("extrai segundos ou minutos do texto enviado pelo servidor", () => {
    expect(parseRetrySecondsFromDetail("Tente novamente em 60 segundos")).toBe(60);
    expect(parseRetrySecondsFromDetail("Tente novamente em 1 segundo")).toBe(1);
    expect(parseRetrySecondsFromDetail("Tente novamente em 5 minutos")).toBe(300);
  });

  it("devolve undefined quando o texto não traz duração", () => {
    expect(parseRetrySecondsFromDetail("Limite de tentativas de login excedido")).toBeUndefined();
    expect(parseRetrySecondsFromDetail("")).toBeUndefined();
    expect(parseRetrySecondsFromDetail(undefined)).toBeUndefined();
  });
});

describe("rateLimitMessage", () => {
  it("arredonda para cima em minutos no singular e no plural", () => {
    expect(rateLimitMessage(1)).toBe("Muitas tentativas. Tente de novo em 1 minuto.");
    expect(rateLimitMessage(59)).toBe("Muitas tentativas. Tente de novo em 1 minuto.");
    expect(rateLimitMessage(60)).toBe("Muitas tentativas. Tente de novo em 1 minuto.");
    expect(rateLimitMessage(61)).toBe("Muitas tentativas. Tente de novo em 2 minutos.");
    expect(rateLimitMessage(120)).toBe("Muitas tentativas. Tente de novo em 2 minutos.");
    expect(rateLimitMessage(121)).toBe("Muitas tentativas. Tente de novo em 3 minutos.");
    expect(rateLimitMessage(180)).toBe("Muitas tentativas. Tente de novo em 3 minutos.");
    expect(rateLimitMessage(300)).toBe("Muitas tentativas. Tente de novo em 5 minutos.");
    expect(rateLimitMessage(900)).toBe("Muitas tentativas. Tente de novo em 15 minutos.");
  });

  it("usa o detail quando o cabeçalho não está presente", () => {
    expect(rateLimitMessage(undefined, "Tente novamente em 60 segundos")).toBe(
      "Muitas tentativas. Tente de novo em 1 minuto.",
    );
    expect(rateLimitMessage(undefined, "Tente novamente em 150 segundos")).toBe(
      "Muitas tentativas. Tente de novo em 3 minutos.",
    );
  });

  it("mantém a mensagem padrão quando não há informação de tempo", () => {
    expect(rateLimitMessage()).toBe(DEFAULT_RATE_LIMIT_MESSAGE);
    expect(rateLimitMessage(0)).toBe(DEFAULT_RATE_LIMIT_MESSAGE);
    expect(rateLimitMessage(undefined, "Limite de tentativas de login excedido")).toBe(
      DEFAULT_RATE_LIMIT_MESSAGE,
    );
  });
});

describe("entrada com Microsoft (D-001)", () => {
  it("reconhece redirecionamento opaco do navegador e código 3xx", () => {
    expect(isEntraRedirect({ type: "opaqueredirect", status: 0 })).toBe(true);
    expect(isEntraRedirect({ type: "default", status: 302 })).toBe(true);
    expect(isEntraRedirect({ type: "cors", status: 404 })).toBe(false);
    expect(isEntraRedirect({ type: "basic", status: 500 })).toBe(false);
  });

  it("mostra aviso claro quando a empresa não tem login Microsoft ou ocorre outro erro", () => {
    expect(entraStartErrorMessage(404, null, { status: 404, title: "SSO não configurado" })).toBe(
      SSO_NOT_CONFIGURED_MESSAGE,
    );
    expect(entraStartErrorMessage(429, "180", null)).toBe(
      "Muitas tentativas. Tente de novo em 3 minutos.",
    );
    expect(
      entraStartErrorMessage(403, null, { type: "urn:kxfleet:module_disabled", status: 403 }),
    ).toBe(MODULE_DISABLED_MESSAGE);
    expect(entraStartErrorMessage(500, null, null)).toBe(SSO_UNAVAILABLE_MESSAGE);
  });
});
