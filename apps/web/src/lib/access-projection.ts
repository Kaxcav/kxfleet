import { queryOptions, useQuery } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import type { components } from "contracts/gen/ts/types";
import { api, errorFrom, type Bootstrap } from "./api";
import { bootstrapQueryOptions } from "./auth";

export type AccessProjection = components["schemas"]["AccessProjection"];
export type AccessModules = AccessProjection["modules"];

/** Chaves da Central de controle que o restante do site consulta. */
export const ACCESS_KEYS = {
  laudoPdf: "saida.laudo_pdf",
  exportarPlanilha: "saida.exportar_planilha",
  /** Desliga o treinamento na tela para toda a empresa (ausente = ligado). */
  ajudaTreinamento: "ajuda.treinamento",
  /** Portais externos: liga o formulário por link (gerar, abrir e responder). */
  portaisExternos: "saida.portais_externos",
} as const;

/** Sem projeção (carregando, falhou) ou chave desconhecida = ligado: o portão de verdade é o do servidor. */
export function isKeyEnabled(modules: AccessModules | undefined, key: string): boolean {
  return modules?.[key] ?? true;
}

/** Administrador da empresa (mesma regra do servidor: tenant_admin ou partner_admin). */
export function isCompanyAdmin(bootstrap: Pick<Bootstrap, "memberships"> | undefined): boolean {
  return (bootstrap?.memberships ?? []).some((membership) => membership.role === "tenant_admin" || membership.role === "partner_admin");
}

export const REVEAL_CONFIDENTIAL_PERMISSION = "lgpd:reveal_confidential";

export type RevealBootstrapLike = {
  memberships?: readonly Pick<NonNullable<Bootstrap["memberships"]>[number], "role">[] | null;
  permissions?: readonly string[] | null;
  can_reveal_confidential?: boolean | null;
};

/**
 * Informa se a pessoa autenticada pode revelar dados e arquivos protegidos na empresa ativa:
 * administrador da empresa/parceiro ou pessoa com a permissão "Ver dados protegidos".
 */
export function canRevealConfidential(bootstrap: RevealBootstrapLike | undefined): boolean {
  if (!bootstrap) return false;
  if (bootstrap.can_reveal_confidential === true) return true;
  const permissions = bootstrap.permissions ?? [];
  if (permissions.includes("*") || permissions.includes(REVEAL_CONFIDENTIAL_PERMISSION)) {
    return true;
  }
  if (bootstrap.can_reveal_confidential === false) return false;
  return (bootstrap.memberships ?? []).some(
    (membership) => membership.role === "tenant_admin" || membership.role === "partner_admin",
  );
}

export const ACCESS_ME_KEY = "access-me";

export const accessProjectionQueryOptions = (tenant?: string) => queryOptions({
  queryKey: [ACCESS_ME_KEY, tenant ?? "default"] as const,
  queryFn: async (): Promise<AccessProjection> => {
    const { data, error, response } = await api.GET("/me/access");
    if (!response.ok || !data) throw errorFrom(response.status, error);
    return data;
  },
  staleTime: 60_000,
  retry: 1,
});

export interface AccessState {
  /** Valores efetivos por chave; indefinido enquanto carrega ou se a leitura falhou. */
  modules: AccessModules | undefined;
  loading: boolean;
  failed: boolean;
  isAdmin: boolean;
  canRevealConfidential: boolean;
  isEnabled(key: string): boolean;
}

/** Projeção de acesso do usuário atual (GET /me/access) com cache; invalidada ao publicar. */
export function useAccess(): AccessState {
  const search = useSearch({ strict: false });
  const bootstrap = useQuery(bootstrapQueryOptions(search.tenant));
  const projection = useQuery({ ...accessProjectionQueryOptions(search.tenant), enabled: bootstrap.isSuccess });
  const modules = projection.data?.modules;
  return {
    modules,
    loading: projection.isPending && bootstrap.isSuccess,
    failed: projection.isError,
    isAdmin: isCompanyAdmin(bootstrap.data),
    canRevealConfidential: canRevealConfidential(bootstrap.data),
    isEnabled: (key) => isKeyEnabled(modules, key),
  };
}
