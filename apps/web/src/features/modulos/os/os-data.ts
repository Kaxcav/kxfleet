/** Consultas e ganchos compartilhados pelas telas de O.S. (quadro, Serviços, detalhe). */
import { useEffect, useState } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { api } from "../../../lib/api";
import { bootstrapQueryOptions } from "../../../lib/auth";
import { isCompanyAdmin } from "../../../lib/access-projection";
import { ignore } from "../../../lib/ignore";
import { setupApi } from "../../../lib/ops/setup-api";
import { unwrap, useBusinessContext, type Nonconformity } from "../../shared/api";
import { canOperateOrders, osIdFromTab, osTabValue } from "./os-logic";
import { configuredCategoryOptions } from "./os-workshop-logic";

/** Papel do usuário nas telas de O.S.: só administrador e gestor operam; quem só consulta não vê botões de ação. */
export function useOsAccess(): { canOperate: boolean; isAdmin: boolean; loading: boolean } {
  const search = useSearch({ strict: false });
  const bootstrap = useQuery(bootstrapQueryOptions(search.tenant));
  return {
    canOperate: canOperateOrders(bootstrap.data?.memberships),
    isAdmin: isCompanyAdmin(bootstrap.data),
    loading: bootstrap.isPending,
  };
}

/** Nome da empresa ativa (campo "Cliente" da folha impressa). */
export function useActiveTenantName(): string | undefined {
  const search = useSearch({ strict: false });
  const bootstrap = useQuery(bootstrapQueryOptions(search.tenant));
  return bootstrap.data?.active_tenant.name;
}

/** Usuários ativos da empresa, para Responsável e Executor. */
export function useActiveUsers(enabled = true) {
  const { tenantId } = useBusinessContext();
  return useQuery({
    queryKey: ["os-people", tenantId],
    enabled,
    staleTime: 60_000,
    retry: false,
    queryFn: async () => {
      const result = await unwrap(api.GET("/users", { params: { query: { limit: 200 } } }));
      return result.items
        .filter((item) => item.user.status === "active")
        .map((item) => ({ id: item.user.id, name: item.user.name }))
        .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    },
  });
}

/**
 * Categorias dos apontamentos: a lista configurada pela empresa (Configurações > Ordem de Serviço, só as ativas)
 * quando existir; sem configuração, as categorias de não conformidade, como antes.
 */
export function useOsCategories(enabled = true) {
  const { tenantId } = useBusinessContext();
  return useQuery({
    queryKey: ["os-categories", tenantId],
    enabled,
    staleTime: 60_000,
    queryFn: async (): Promise<{ id: string; label: string; color?: string }[]> => {
      try {
        const configured = configuredCategoryOptions((await setupApi.categories(true)).items);
        if (configured.length > 0) return configured;
      } catch (error) {
        ignore(error); // sem acesso à configuração: mantém o comportamento atual
      }
      return (await unwrap(api.GET("/nc-categories"))).items.map((item) => ({ id: item.id, label: item.label }));
    },
  });
}

/** Nome e cor de prioridade e complexidade configurados pela empresa (ausentes = rótulos padrão). */
export function useOsLevels() {
  const { tenantId } = useBusinessContext();
  return useQuery({
    queryKey: ["os-levels", tenantId],
    staleTime: 60_000,
    retry: false,
    queryFn: async () => {
      try {
        return await setupApi.levels();
      } catch (error) {
        ignore(error); // sem configuração legível: telas usam os rótulos padrão
        return { criticalities: [], complexities: [] };
      }
    },
  });
}

const NC_PAGE_LIMIT = 200;
const NC_MAX_PAGES = 5;

/** Não conformidades abertas do ativo escolhido, filtradas direto na rota `/nonconformities`. */
export function useOpenVehicleNcs(vehicleId: string | undefined) {
  const { tenantId } = useBusinessContext();
  return useQuery({
    queryKey: ["os-vehicle-ncs", tenantId, vehicleId],
    enabled: Boolean(vehicleId),
    staleTime: 30_000,
    queryFn: async (): Promise<Nonconformity[]> => {
      if (!vehicleId) return [];
      const items: Nonconformity[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < NC_MAX_PAGES; page += 1) {
        const result = await unwrap(
          api.GET("/nonconformities", {
            params: { query: { vehicle_id: vehicleId, status: "open", limit: NC_PAGE_LIMIT, cursor } },
          }),
        );
        items.push(...result.items);
        if (!result.next_cursor) break;
        cursor = result.next_cursor;
      }
      return items;
    },
  });
}

/** Qualquer mudança em uma O.S. atualiza detalhe, quadro, lista de Serviços e ficha do ativo. */
export function invalidateOrders(queryClient: QueryClient): void {
  for (const key of ["os-detail", "os-workshop", "ops-boards", "servicos", "os-by-vehicle", "os-by-checklist", "os-vehicle-ncs"]) {
    void queryClient.invalidateQueries({ queryKey: [key] });
  }
}

/** O detalhe da O.S. tem endereço próprio: abre pelo link e fecha pelo botão voltar do navegador. */
export function useOsDetailRoute(): { osId: string | undefined; open(id: string): void; close(): void } {
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  return {
    osId: osIdFromTab(search.tab),
    open: (id) => void navigate({ to: ".", search: (previous: Record<string, unknown>) => ({ ...previous, tab: osTabValue(id) }) }),
    close: () => void navigate({ to: ".", search: (previous: Record<string, unknown>) => ({ ...previous, tab: undefined }), replace: true }),
  };
}

export function useInvalidateOrders(): () => void {
  const queryClient = useQueryClient();
  return () => invalidateOrders(queryClient);
}

/** Valor que só muda depois de `delayMs` sem novas digitações (para a busca não consultar a cada tecla). */
export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}
