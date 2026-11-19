import { describe, expect, it } from "vitest";
import { ApiError } from "../../lib/api";
import { OpsHttpError } from "../../lib/ops-api";
import { ERROR_MESSAGES, UserError, errorKind, friendlyError, isModuleDisabledError, sanitizeUserDetail } from "./errors";

const problem = (status: number, type: string, extra: object = {}) => new ApiError(status, { type, title: "Texto técnico do servidor", status, ...extra });

describe("mapa de mensagens de erro", () => {
  it("classifica por status em ApiError e OpsHttpError", () => {
    expect(errorKind(problem(401, "urn:kxfleet:unauthorized"))).toBe("session");
    expect(errorKind(problem(403, "urn:kxfleet:forbidden"))).toBe("forbidden");
    expect(errorKind(problem(404, "urn:kxfleet:not_found"))).toBe("not_found");
    expect(errorKind(problem(409, "urn:kxfleet:conflict"))).toBe("conflict");
    expect(errorKind(problem(422, "urn:kxfleet:validation_failed"))).toBe("validation");
    expect(errorKind(problem(429, "urn:kxfleet:rate"))).toBe("rate_limit");
    expect(errorKind(problem(500, "urn:kxfleet:internal"))).toBe("server");
    expect(errorKind(new OpsHttpError("ops: registro não encontrado", 404))).toBe("not_found");
    expect(errorKind(new OpsHttpError("Seu perfil não permite esta ação.", 403))).toBe("forbidden");
    expect(errorKind(new OpsHttpError("ops: erro interno", 500))).toBe("server");
    expect(errorKind(new Error("x"))).toBe("unknown");
  });
  it("função desligada e política indisponível", () => {
    const disabled = problem(403, "urn:kxfleet:module_disabled", { errors: [{ field: "toggle_id", message: "mod.financeiro" }] });
    expect(errorKind(disabled)).toBe("module_disabled");
    expect(isModuleDisabledError(disabled)).toBe(true);
    expect(friendlyError(disabled)).toContain("foi desligada pela administração da sua empresa");

    const opsDisabled = new OpsHttpError("HTTP 403", 403);
    expect(isModuleDisabledError(opsDisabled)).toBe(true);
    expect(errorKind(opsDisabled)).toBe("module_disabled");
    expect(isModuleDisabledError(new OpsHttpError("Seu perfil não permite esta ação.", 403))).toBe(false);

    const unavailable = problem(503, "urn:kxfleet:policy_unavailable");
    expect(errorKind(unavailable)).toBe("policy_unavailable");
    expect(friendlyError(unavailable)).toBe("Não foi possível confirmar as permissões agora. Tente de novo em instantes.");
    expect(errorKind(new OpsHttpError("política da Central de controle indisponível", 503))).toBe("policy_unavailable");
  });
  it("nunca mostra o texto cru do servidor em erro 500 ou técnico", () => {
    expect(friendlyError(problem(500, "urn:kxfleet:internal", { detail: "pq: deadlock detected" }))).toBe(ERROR_MESSAGES.server);
    expect(friendlyError(problem(500, "urn:kxfleet:internal"))).not.toContain("técnico");
    expect(friendlyError(new OpsHttpError("ops: erro interno", 500), { fallback: "Falha." })).toBe(ERROR_MESSAGES.server);
    expect(friendlyError(new OpsHttpError("ops: JSON inválido", 400), { fallback: "Falha." })).toBe(ERROR_MESSAGES.validation);
    expect(friendlyError(new OpsHttpError("HTTP 400", 400))).toBe(ERROR_MESSAGES.validation);
    expect(friendlyError(problem(400, "urn:kxfleet:validation_failed", { detail: "pq: duplicate key value violates unique constraint" }))).toBe(ERROR_MESSAGES.validation);
    expect(sanitizeUserDetail("ops: requisição inválida: part_id é obrigatório")).toBeUndefined();
  });
  it("mostra o motivo do servidor em 400, 409 e 422 quando escrito para a pessoa", () => {
    const quoteErr = new OpsHttpError("Ainda não há cotação com preço para levar à aprovação.", 400);
    expect(friendlyError(quoteErr, { fallback: "Não foi possível enviar a cotação." })).toBe("Ainda não há cotação com preço para levar à aprovação.");

    const nlqErr = new OpsHttpError("ops: requisição inválida: não entendi a métrica: pergunte por taxa de reprovação, não conformidades, valor médio ou total de itens", 400);
    expect(friendlyError(nlqErr, { fallback: "Não foi possível responder a pergunta." })).toBe(
      "Não entendi a métrica: pergunte por taxa de reprovação, não conformidades, valor médio ou total de itens",
    );

    const api400 = problem(400, "urn:kxfleet:validation_failed", { detail: "Ainda não há cotação com preço para levar à aprovação." });
    expect(friendlyError(api400, { fallback: "Não foi possível enviar a cotação." })).toBe("Ainda não há cotação com preço para levar à aprovação.");

    const api409 = problem(409, "urn:kxfleet:conflict", { detail: "Já existe uma etiqueta com esse nome." });
    expect(friendlyError(api409)).toBe("Já existe uma etiqueta com esse nome.");
    expect(friendlyError(problem(409, "urn:kxfleet:conflict"))).toBe(ERROR_MESSAGES.conflict);
  });
  it("erro desconhecido usa a frase da tela; UserError passa como está", () => {
    expect(friendlyError(new Error("boom"), { fallback: "Não foi possível bloquear." })).toBe("Não foi possível bloquear.");
    expect(friendlyError(new Error("boom"))).toBe(ERROR_MESSAGES.unknown);
    expect(friendlyError(new UserError("Informe o nome da oficina."))).toBe("Informe o nome da oficina.");
  });
  it("validação pode acrescentar o detalhe do campo quando não há detail principal", () => {
    const error = problem(422, "urn:kxfleet:validation_failed", { errors: [{ field: "plate", message: "Placa inválida." }] });
    expect(friendlyError(error)).toBe(ERROR_MESSAGES.validation);
    expect(friendlyError(error, { keepDetail: true })).toBe(`${ERROR_MESSAGES.validation} Placa inválida.`);
  });
});
