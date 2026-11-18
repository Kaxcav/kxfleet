import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { FlaskConical } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "ui";
import { bootstrapQueryOptions } from "../../lib/auth";
import type { Bootstrap } from "../../lib/api";
import { PageHeader } from "../shared/states";

type TenantSettings = NonNullable<Bootstrap["active_tenant"]["settings"]> & {
  features?: { modules?: Record<string, { mode?: "preview" | "live" }> };
};

export function useModuleMode(slug: string): "preview" | "live" {
  const search = useSearch({ strict: false });
  const { data: bootstrap } = useQuery(bootstrapQueryOptions(search.tenant));
  const settings = bootstrap?.active_tenant.settings as TenantSettings | undefined;
  return settings?.features?.modules?.[slug]?.mode ?? "live";
}

/**
 * Cabeçalho padrão dos módulos. Sem selos decorativos: só o aviso de "em teste" aparece, e apenas
 * quando a administração da empresa deixou este módulo em modo de teste.
 */
export function ModuleHeader({ slug, title, description, actions }: { slug: string; title: string; description: string; actions?: ReactNode }) {
  const preview = useModuleMode(slug) === "preview";
  return <>
    <PageHeader title={title} description={description} actions={actions} />
    {preview ? (
      <Alert className="mb-6" role="status">
        <FlaskConical aria-hidden="true" />
        <AlertTitle>Este módulo está em teste na sua empresa</AlertTitle>
        <AlertDescription>
          Alguns recursos ainda podem mudar. Os registros que você vê aqui são os da sua operação.
        </AlertDescription>
      </Alert>
    ) : null}
  </>;
}
