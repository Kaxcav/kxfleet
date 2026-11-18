import { describe, expect, it } from "vitest";
import { ApiError } from "../../lib/api";
import { ERROR_MESSAGES, UserError, errorKind, friendlyError } from "./errors";

const problem = (status: number, type: string, extra: object = {}) => new ApiError(status, { type, title: "Texto técnico do servidor", status, ...extra });

describe("mapa de mensagens de erro", () => {
  it("classifica por status", () => {
    expect(errorKind(problem(401, "urn:kxfleet:unauthorized"))).toBe("session");
    expect(errorKind(problem(403, "urn:kxfleet:forbidden"))).toBe("forbidden");
    expect(errorKind(problem(404, "urn:kxfleet:not_found"))).toBe("not_found");
    expect(errorKind(problem(409, "urn:kxfleet:conflict"))).toBe("conflict");
    expect(errorKind(problem(422, "urn:kxfleet:validation_failed"))).toBe("validation");
    expect(errorKind(problem(429, "urn:kxfleet:rate"))).toBe("rate_limit");
    expect(errorKind(problem(500, "urn:kxfleet:internal"))).toBe("server");
    expect(errorKind(new Error("x"))).toBe("unknown");
  });
  it("função desligada e política indisponível", () => {
    const disabled = problem(403, "urn:kxfleet:module_disabled", { errors: [{ field: "toggle_id", message: "mod.financeiro" }] });
    expect(errorKind(disabled)).toBe("module_disabled");
    expect(friendlyError(disabled)).toContain("foi desligada pela administração da sua empresa");
    const unavailable = problem(503, "urn:kxfleet:policy_unavailable");
    expect(errorKind(unavailable)).toBe("policy_unavailable");
    expect(friendlyError(unavailable)).toBe("Não foi possível confirmar as permissões agora. Tente de novo em instantes.");
  });
  it("nunca mostra o texto cru do servidor", () => {
    expect(friendlyError(problem(500, "urn:kxfleet:internal"))).toBe(ERROR_MESSAGES.server);
    expect(friendlyError(problem(500, "urn:kxfleet:internal"))).not.toContain("técnico");
  });
  it("erro desconhecido usa a frase da tela; UserError passa como está", () => {
    expect(friendlyError(new Error("boom"), { fallback: "Não foi possível bloquear." })).toBe("Não foi possível bloquear.");
    expect(friendlyError(new Error("boom"))).toBe(ERROR_MESSAGES.unknown);
    expect(friendlyError(new UserError("Informe o nome da oficina."))).toBe("Informe o nome da oficina.");
  });
  it("validação pode acrescentar o detalhe do campo", () => {
    const error = problem(422, "urn:kxfleet:validation_failed", { errors: [{ field: "plate", message: "Placa inválida." }] });
    expect(friendlyError(error)).toBe(ERROR_MESSAGES.validation);
    expect(friendlyError(error, { keepDetail: true })).toBe(`${ERROR_MESSAGES.validation} Placa inválida.`);
  });
});
