import { useQuery, useQueryClient } from "@tanstack/react-query";
import { stockApi } from "../../../lib/ops/stock-api";
import { useBusinessContext } from "../../shared/api";

/** Consultas do Almoxarifado. Todas começam por ["almoxarifado", empresa] para invalidar de uma vez. */
export function useStockKeys() {
  const { tenantId } = useBusinessContext();
  const queryClient = useQueryClient();
  return {
    tenantId,
    kanban: ["almoxarifado", tenantId, "kanban"] as const,
    inventory: ["almoxarifado", tenantId, "inventory"] as const,
    history: ["almoxarifado", tenantId, "history"] as const,
    /** Depois de qualquer mudança de saldo: recarrega quadro, inventário e histórico. */
    refreshAll: () => queryClient.invalidateQueries({ queryKey: ["almoxarifado", tenantId] }),
  };
}

export function useStockLookups() {
  const { tenantId } = useBusinessContext();
  return useQuery({ queryKey: ["almoxarifado", tenantId, "lookups"], queryFn: () => stockApi.lookups(), staleTime: 30_000 });
}
