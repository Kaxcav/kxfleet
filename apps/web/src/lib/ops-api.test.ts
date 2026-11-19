import { describe, expect, it } from "vitest";
import { MODULE_DISABLED_MESSAGE } from "./module-disabled";
import { opsErrorMessage } from "./ops-api";

describe("motivo do erro das rotas /ops", () => {
  it("lê o formato das rotas do pacote ops", () => {
    expect(opsErrorMessage(400, { error: "Ainda não há cotação com preço para levar à aprovação." }))
      .toBe("Ainda não há cotação com preço para levar à aprovação.");
  });
  it("lê o formato padrão do servidor (detail, depois title)", () => {
    expect(opsErrorMessage(403, { type: "urn:kxfleet:forbidden", title: "Acesso negado", status: 403, detail: "apenas gestores" }))
      .toBe("apenas gestores");
    expect(opsErrorMessage(409, { type: "urn:kxfleet:conflict", title: "Conflito", status: 409 })).toBe("Conflito");
  });
  it("função desligada na Central de controle vira a mensagem própria (era \"HTTP 403\")", () => {
    expect(opsErrorMessage(403, { type: "urn:kxfleet:module_disabled", title: "Módulo desligado", status: 403 }))
      .toBe(MODULE_DISABLED_MESSAGE);
  });
  it("sem corpo útil, mantém o código HTTP", () => {
    expect(opsErrorMessage(500, null)).toBe("HTTP 500");
    expect(opsErrorMessage(502, { error: "  " })).toBe("HTTP 502");
  });
});
