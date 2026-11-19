import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../lib/api";
import { OpsHttpError } from "../../lib/ops-api";
import { ERROR_MESSAGES } from "./errors";

const toastMock = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: toastMock }));

import { NOTIFY_TITLES, notify } from "./notify";

describe("notify", () => {
  beforeEach(() => {
    toastMock.success.mockReset();
    toastMock.error.mockReset();
    toastMock.warning.mockReset();
  });

  it("mostra o motivo do servidor em 400/409/422 em vez do texto genérico da ação", () => {
    notify.error(new OpsHttpError("Ainda não há cotação com preço para levar à aprovação.", 400), "Não foi possível enviar a cotação.");
    expect(toastMock.error).toHaveBeenCalledWith(NOTIFY_TITLES.error, expect.objectContaining({
      description: "Ainda não há cotação com preço para levar à aprovação.",
    }));

    notify.error(
      new ApiError(422, { type: "urn:kxfleet:validation_failed", title: "Erro", status: 422, errors: [{ field: "plate", message: "Placa inválida." }] }),
      "Não foi possível salvar.",
    );
    expect(toastMock.error).toHaveBeenLastCalledWith(NOTIFY_TITLES.error, expect.objectContaining({
      description: `${ERROR_MESSAGES.validation} Placa inválida.`,
    }));
  });

  it("usa a mensagem padrão para erro 500 e o fallback para erro sem classificação", () => {
    notify.error(new OpsHttpError("ops: erro interno", 500), "Não foi possível enviar a cotação.");
    expect(toastMock.error).toHaveBeenCalledWith(NOTIFY_TITLES.error, expect.objectContaining({
      description: ERROR_MESSAGES.server,
    }));

    notify.error(new Error("falha local"), "Não foi possível enviar a cotação.");
    expect(toastMock.error).toHaveBeenLastCalledWith(NOTIFY_TITLES.error, expect.objectContaining({
      description: "Não foi possível enviar a cotação.",
    }));
  });
});
