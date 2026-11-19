/**
 * Regras puras de não conformidades: enunciado da questão (com fallback para o código),
 * título padrão da O.S., elegibilidade para abrir O.S. e tratamento de conflito 409.
 */
import { ApiError } from "../../lib/api";
import type { Nonconformity } from "../shared/api";
import { friendlyError } from "../shared/errors";
import { humanizeCode } from "../shared/labels";

/** Enunciado da questão no formulário respondido; só cai no código humanizado quando vier vazio. */
export function ncItemLabel(nc: Pick<Nonconformity, "item_code" | "item_label">): string {
  const label = nc.item_label?.trim();
  return label ? label : humanizeCode(nc.item_code);
}

/** Título da O.S. criada a partir da não conformidade ("Correção de Freio de serviço OK? · BNT0W75"). */
export function ncWorkOrderTitle(
  nc: Pick<Nonconformity, "item_code" | "item_label" | "vehicle_plate" | "vehicle_id">,
  plateOverride?: string,
): string {
  const plate = plateOverride?.trim() || nc.vehicle_plate?.trim() || nc.vehicle_id;
  return `Correção de ${ncItemLabel(nc)} · ${plate}`;
}

/** Só não conformidades abertas e ainda sem O.S. ligada podem ganhar nova O.S. pela tela. */
export function ncCanCreateWorkOrder(nc: Pick<Nonconformity, "status" | "work_order_id">): boolean {
  return nc.status === "open" && !nc.work_order_id;
}

/** 409 ao criar O.S. pela não conformidade: ela já tem O.S. (ou já não está aberta). */
export function isNcWorkOrderConflict(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409;
}

export const NC_WORK_ORDER_CONFLICT_MESSAGE =
  "Esta não conformidade já tem uma O.S. (ou já não está aberta). A lista foi atualizada — procure a O.S. no quadro.";

/** Mensagem amigável ao falhar a abertura de O.S. pela não conformidade. */
export function ncWorkOrderErrorMessage(error: unknown): string {
  if (isNcWorkOrderConflict(error)) return NC_WORK_ORDER_CONFLICT_MESSAGE;
  return friendlyError(error, { fallback: "Não foi possível criar a O.S." });
}
