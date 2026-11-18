import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { acquisitionApi, type AcqDetail, type BoardQuery } from "../../../lib/ops/acquisition-api";
import { bootstrapQueryOptions } from "../../../lib/auth";
import { useBusinessContext } from "../../shared/api";
import { notify } from "../../shared/notify";

export function useBoard(query: BoardQuery) {
  const { tenantId } = useBusinessContext();
  return useQuery({ queryKey: ["acq-board", tenantId, query], queryFn: () => acquisitionApi.board(query), placeholderData: (previous) => previous });
}

export function useDetail(id: string) {
  const { tenantId } = useBusinessContext();
  return useQuery({ queryKey: ["acq-detail", tenantId, id], queryFn: () => acquisitionApi.detail(id), enabled: id !== "" });
}

export function useResponsibles(enabled: boolean) {
  const { tenantId } = useBusinessContext();
  return useQuery({ queryKey: ["acq-responsibles", tenantId], queryFn: () => acquisitionApi.responsibles(), enabled, staleTime: 60_000 });
}

export function usePaymentTerms(enabled: boolean) {
  const { tenantId } = useBusinessContext();
  return useQuery({ queryKey: ["acq-payment-terms", tenantId], queryFn: () => acquisitionApi.paymentTerms(), enabled, staleTime: 60_000, retry: false });
}

export function useInvites(id: string, enabled: boolean) {
  const { tenantId } = useBusinessContext();
  return useQuery({ queryKey: ["acq-invites", tenantId, id], queryFn: () => acquisitionApi.invites(id), enabled });
}

export function useAuthorName(): string {
  const search = useSearch({ strict: false });
  const bootstrap = useQuery(bootstrapQueryOptions(search.tenant));
  return bootstrap.data?.user.name ?? "Equipe";
}

/** Atualiza o detalhe e o quadro depois de uma ação. `result` é o detalhe novo quando o servidor o devolve. */
export function useRefreshAcquisition(id: string): (result?: unknown) => void {
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  return (result) => {
    const maybe = result as Partial<AcqDetail> | undefined;
    if (maybe && typeof maybe.id === "string" && Array.isArray(maybe.map)) {
      queryClient.setQueryData(["acq-detail", tenantId, id], maybe);
    } else {
      void queryClient.invalidateQueries({ queryKey: ["acq-detail", tenantId, id] });
    }
    void queryClient.invalidateQueries({ queryKey: ["acq-board"] });
  };
}

/** Ação sobre a cotação: mostra o aviso de sucesso/erro e atualiza o cache. */
export function useAcqAction<V>(id: string, run: (variables: V) => Promise<unknown>, messages: { success: string | ((variables: V) => string); error: string }, after?: () => void) {
  const refresh = useRefreshAcquisition(id);
  return useMutation({
    mutationFn: run,
    onSuccess: (result, variables) => {
      refresh(result);
      const text = typeof messages.success === "function" ? messages.success(variables) : messages.success;
      if (text) notify.success(text);
      after?.();
    },
    onError: (error) => notify.error(error, messages.error),
  });
}
