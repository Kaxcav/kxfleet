/** Consultas e ganchos compartilhados pelas telas de O.S. (quadro, Serviços, detalhe). */
import { useEffect, useState } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { api } from "../../../lib/api";
import { bootstrapQueryOptions } from "../../../lib/auth";
import { isCompanyAdmin } from "../../../lib/access-projection";
import { unwrap, useBusinessContext } from "../../shared/api";
import { canOperateOrders, osIdFromTab, osTabValue } from "./os-logic";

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

/** Categorias de não conformidade da empresa, usadas como categoria dos apontamentos. */
export function useOsCategories(enabled = true) {
  const { tenantId } = useBusinessContext();
  return useQuery({
    queryKey: ["nc-categories", tenantId],
    enabled,
    staleTime: 60_000,
    queryFn: async () => (await unwrap(api.GET("/nc-categories"))).items.map((item) => ({ id: item.id, label: item.label })),
  });
}

/** Qualquer mudança em uma O.S. atualiza detalhe, quadro, lista de Serviços e ficha do ativo. */
export function invalidateOrders(queryClient: QueryClient): void {
  for (const key of ["os-detail", "ops-boards", "servicos", "os-by-vehicle", "os-by-checklist"]) {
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
