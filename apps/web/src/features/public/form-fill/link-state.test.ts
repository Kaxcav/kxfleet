import { describe, expect, it } from "vitest";
import {
  codeProblem, INVALID_LINK_TEXT, requestCodeMessage, sanitizeCode, TERMINAL_TEXTS, validCodeFormat, viewForOpen, viewForOpenError, waitText,
} from "./link-state";
import { NetworkError, PublicApiError } from "./problem";
import type { OpenResponse, PublicReadyForm } from "./types";

const ready = { situation: "ready", message: "ok" } as unknown as PublicReadyForm;

describe("estado do link", () => {
  it("pronto, precisa de código e cada situação terminal têm tela própria", () => {
    expect(viewForOpen(ready).kind).toBe("ready");
    expect(viewForOpen({ situation: "code_required", message: "x", recipient_hint: "o***@e.com" })).toEqual({ kind: "code_required", hint: "o***@e.com" });
    for (const situation of ["answered", "expired", "cancelled", "disabled"] as const) {
      const view = viewForOpen({ situation, message: "do servidor" } as OpenResponse);
      expect(view).toMatchObject({ kind: "terminal", situation, title: TERMINAL_TEXTS[situation].title });
    }
    expect(TERMINAL_TEXTS.answered.title).toBe("Esse formulário já foi preenchido!");
  });

  it("desconhecido vai para o portal antigo ou para link inválido (sem erro técnico)", () => {
    expect(viewForOpen({ situation: "unavailable", message: "x" })).toEqual({ kind: "unknown" });
    expect(INVALID_LINK_TEXT.message).not.toMatch(/token|404|erro/i);
  });

  it("falhas ao abrir: rede, limite e servidor viram nova tentativa com texto claro", () => {
    expect(viewForOpenError(new NetworkError())).toMatchObject({ kind: "retry", message: expect.stringContaining("Sem conexão") });
    expect(viewForOpenError(new PublicApiError(429, "rate_limited", "", [], 120))).toMatchObject({ kind: "retry", message: expect.stringContaining("2 minutos") });
    expect(viewForOpenError(new PublicApiError(500, "internal_error", "boom SQL", []))).toMatchObject({ kind: "retry" });
    expect(JSON.stringify(viewForOpenError(new PublicApiError(500, "internal_error", "boom SQL", [])))).not.toContain("SQL");
    expect(viewForOpenError(new PublicApiError(403, "module_disabled", "", []))).toMatchObject({ kind: "terminal", situation: "disabled" });
    expect(viewForOpenError(new PublicApiError(404, "", "", []))).toEqual({ kind: "unknown" });
  });
});

describe("código por e-mail", () => {
  it("espera em português", () => {
    expect(waitText(1)).toBe("1 segundo");
    expect(waitText(30)).toBe("30 segundos");
    expect(waitText(60)).toBe("1 minuto");
    expect(waitText(301)).toBe("6 minutos");
    expect(waitText(7200)).toBe("2 horas");
  });

  it("só 6 dígitos", () => {
    expect(sanitizeCode("12a 34-56789")).toBe("123456");
    expect(validCodeFormat("123456")).toBe(true);
    expect(validCodeFormat("12345")).toBe(false);
  });

  it("código errado deixa tentar de novo; 5 erros bloqueiam com o tempo de espera", () => {
    expect(codeProblem(new PublicApiError(400, "invalid_code", "", []))).toMatchObject({ kind: "invalid", message: "Código inválido ou expirado. Confira os números ou peça um novo e-mail." });
    expect(codeProblem(new PublicApiError(400, "validation_failed", "", []))).toMatchObject({ kind: "format" });
    const blocked = codeProblem(new PublicApiError(429, "too_many_attempts", "", [], 600));
    expect(blocked).toMatchObject({ kind: "blocked", retryAfter: 600 });
    expect(blocked.message).toContain("10 minutos");
    expect(codeProblem(new NetworkError()).kind).toBe("other");
  });

  it("reenvio além do limite explica a espera", () => {
    expect(requestCodeMessage(new PublicApiError(429, "rate_limited", "", [], 900))).toContain("15 minutos");
    expect(requestCodeMessage(new Error("x"))).toContain("Tente de novo");
  });
});
