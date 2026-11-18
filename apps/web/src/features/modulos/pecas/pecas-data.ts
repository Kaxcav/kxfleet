import { useQuery } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { bootstrapQueryOptions } from "../../../lib/auth";
import { useBusinessContext } from "../../shared/api";
import { useOsAccess } from "../os/os-data";

/** Quem está usando a tela: empresa, usuário (para guardar a escolha de colunas) e se pode operar. */
export function usePartsContext(): { tenantId: string; userId: string; canOperate: boolean } {
  const search = useSearch({ strict: false });
  const bootstrap = useQuery(bootstrapQueryOptions(search.tenant));
  const { tenantId } = useBusinessContext();
  const { canOperate } = useOsAccess();
  return { tenantId, userId: bootstrap.data?.user.id ?? "anonimo", canOperate };
}

export const partsKey = (tenantId: string) => ["pecas", tenantId] as const;
