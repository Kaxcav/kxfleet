import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { CheckCircle2, FlaskConical } from "lucide-react";
import { Alert, AlertDescription, AlertTitle, Badge } from "ui";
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

export function ModuleHeader({ slug, title, description, actions }: { slug: string; title: string; description: string; actions?: ReactNode }) {
  const mode = useModuleMode(slug);
  const preview = mode === "preview";
  return <>
    <PageHeader
      title={title}
      description={description}
      actions={<>
        {preview ? (
          <Badge variant="secondary" title="Integração com eventos de vistoria e ordens de serviço">
            <FlaskConical aria-hidden="true" />Prévia operacional
          </Badge>
        ) : (
          <Badge variant="outline" title="Módulo operacional conectado ao motor v3+">
            <CheckCircle2 className="text-status-ok" aria-hidden="true" />Operação ao vivo
          </Badge>
        )}
        {actions}
      </>}
    />
    {preview ? (
      <Alert className="mb-6" role="status">
        <FlaskConical aria-hidden="true" />
        <AlertTitle>Prévia conectada à operação</AlertTitle>
        <AlertDescription>
          A evolução deste módulo acompanha os eventos de vistoria e ordens de serviço. Informações ilustrativas estão identificadas; veículos, unidades, vistorias e NCs vêm da API quando disponíveis.
        </AlertDescription>
      </Alert>
    ) : null}
  </>;
}
