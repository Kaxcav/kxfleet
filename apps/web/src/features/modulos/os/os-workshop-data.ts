/** Consultas e ações do fluxo da oficina no detalhe da O.S. (todas devolvem a visão inteira, que substitui a do cache). */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { workshopApi, type WorkshopView } from "../../../lib/ops/workshop-api";
import { useBusinessContext } from "../../shared/api";

export function useWorkshopQueryKey(orderId: string): readonly unknown[] {
  const { tenantId } = useBusinessContext();
  return ["os-workshop", tenantId, orderId];
}

export function useWorkshopView(orderId: string) {
  const key = useWorkshopQueryKey(orderId);
  return useQuery({ queryKey: key, queryFn: () => workshopApi.view(orderId) });
}

/** Guarda a visão nova no cache e avisa o resto (quadro, lista de Serviços) que a O.S. mudou. */
export function useStoreWorkshopView(orderId: string): { store(view: WorkshopView): void; refresh(): void } {
  const queryClient = useQueryClient();
  const key = useWorkshopQueryKey(orderId);
  const touch = () => {
    for (const other of ["os-detail", "ops-boards", "servicos"]) void queryClient.invalidateQueries({ queryKey: [other] });
  };
  return {
    store: (view) => { queryClient.setQueryData(key, view); touch(); },
    refresh: () => { void queryClient.invalidateQueries({ queryKey: key }); touch(); },
  };
}
