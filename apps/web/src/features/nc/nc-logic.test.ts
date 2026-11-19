import { describe, expect, it } from "vitest";
import { ApiError } from "../../lib/api";
import {
  isNcWorkOrderConflict, NC_WORK_ORDER_CONFLICT_MESSAGE, ncCanCreateWorkOrder,
  ncItemLabel, ncWorkOrderErrorMessage, ncWorkOrderTitle,
} from "./nc-logic";

describe("enunciado da não conformidade e título da O.S.", () => {
  it("usa item_label preservando acentos e pontuação e só cai em humanizeCode quando vazio", () => {
    expect(ncItemLabel({ item_code: "freio_de_servico_ok", item_label: "Freio de serviço OK?" })).toBe("Freio de serviço OK?");
    expect(ncItemLabel({ item_code: "q_apontos_apontamentos_da_o_s", item_label: "  Apontamentos da O.S.  " })).toBe("Apontamentos da O.S.");
    expect(ncItemLabel({ item_code: "freio_de_servico_ok", item_label: "" })).toBe("Freio de servico ok");
    expect(ncItemLabel({ item_code: "freio_de_servico_ok", item_label: "   " })).toBe("Freio de servico ok");
    expect(ncItemLabel({ item_code: "freio_de_servico_ok" })).toBe("Freio de servico ok");
  });

  it("monta o título da O.S. com o enunciado original e a placa", () => {
    expect(ncWorkOrderTitle({
      item_code: "freio_de_servico_ok",
      item_label: "Freio de serviço OK?",
      vehicle_plate: "BNT0W75",
      vehicle_id: "veh-1",
    })).toBe("Correção de Freio de serviço OK? · BNT0W75");

    expect(ncWorkOrderTitle({
      item_code: "freio_de_servico_ok",
      item_label: "Freio de serviço OK?",
      vehicle_id: "veh-1",
    }, "BNT0W75")).toBe("Correção de Freio de serviço OK? · BNT0W75");

    expect(ncWorkOrderTitle({
      item_code: "freio_de_servico_ok",
      vehicle_id: "veh-1",
    })).toBe("Correção de Freio de servico ok · veh-1");
  });
});

describe("abertura de O.S. e conflito 409", () => {
  it("só permite criar O.S. quando a NC está aberta e sem work_order_id", () => {
    expect(ncCanCreateWorkOrder({ status: "open", work_order_id: null })).toBe(true);
    expect(ncCanCreateWorkOrder({ status: "open" })).toBe(true);
    expect(ncCanCreateWorkOrder({ status: "open", work_order_id: "os-1" })).toBe(false);
    expect(ncCanCreateWorkOrder({ status: "in_progress", work_order_id: null })).toBe(false);
    expect(ncCanCreateWorkOrder({ status: "resolved", work_order_id: null })).toBe(false);
    expect(ncCanCreateWorkOrder({ status: "dismissed", work_order_id: null })).toBe(false);
  });

  it("identifica o 409 de O.S. já existente e informa que a lista foi atualizada", () => {
    expect(isNcWorkOrderConflict(new ApiError(409))).toBe(true);
    expect(isNcWorkOrderConflict(new ApiError(500))).toBe(false);
    expect(isNcWorkOrderConflict(new Error("falha"))).toBe(false);
    expect(ncWorkOrderErrorMessage(new ApiError(409))).toBe(NC_WORK_ORDER_CONFLICT_MESSAGE);
    expect(ncWorkOrderErrorMessage(new ApiError(500))).not.toContain("já tem uma O.S.");
  });
});
