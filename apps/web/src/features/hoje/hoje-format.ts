/** Formatação e navegação pura da tela Início. */

const intFormat = new Intl.NumberFormat("pt-BR");

/**
 * Complemento do cartão "Checklists feitos hoje":
 * - Com previsão positiva: "de 20 previstos" (cartão lê "14 de 20 previstos").
 * - Sem previsão cadastrada (0 ou ausente): "feitos hoje" (cartão lê "14 feitos hoje").
 */
export function checklistsTodaySuffix(expected: number | null | undefined): string {
  if (typeof expected === "number" && Number.isFinite(expected) && expected > 0) {
    const count = Math.trunc(expected);
    return `de ${intFormat.format(count)} ${count === 1 ? "previsto" : "previstos"}`;
  }
  return "feitos hoje";
}

export type AttentionChecklistTarget =
  | { to: "/checklists/$id"; params: { id: string } }
  | { to: "/veiculos/$id"; params: { id: string } };

/**
 * Destino do botão "Abrir checklist" em "Ativos que precisam de ação agora":
 * - Com `open_nc_checklist_id`: abre direto aquele checklist (`/checklists/$id`).
 * - Sem `open_nc_checklist_id`: abre a ficha do ativo (`/veiculos/$id`), sem forçar período "Hoje".
 */
export function resolveAttentionChecklistTarget(item: {
  vehicle: { id: string };
  open_nc_checklist_id?: string | null;
}): AttentionChecklistTarget {
  const checklistId = item.open_nc_checklist_id?.trim();
  if (checklistId) {
    return { to: "/checklists/$id", params: { id: checklistId } };
  }
  return { to: "/veiculos/$id", params: { id: item.vehicle.id } };
}
