import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { ClipboardList, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button, EmptyState } from "ui";
import { api } from "../../lib/api";
import { opsApi } from "../../lib/ops-api";
import { unwrap, useBusinessContext, type Schema } from "../shared/api";
import { ErrorState, PageHeader, PageSkeleton } from "../shared/states";
import { EditorWorkspace } from "./template-editor/editor-workspace";
import { decideOpen } from "./template-editor/open-version";
import type { CustomFieldOption } from "./template-editor/types";

/** O contrato não tem GET de template por id: percorre a listagem paginada até achar. */
async function findTemplate(id: string): Promise<Schema["Template"] | undefined> {
  let cursor: string | undefined;
  for (;;) {
    const page = await unwrap(api.GET("/templates", { params: { query: { cursor, limit: 100 } } }));
    const found = page.items.find((item) => item.id === id);
    if (found) return found;
    if (!page.next_cursor) return undefined;
    cursor = page.next_cursor;
  }
}

export function TemplateEditorPage() {
  const { id } = useParams({ from: "/_authenticated/cadastros/templates/$id" });
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const template = useQuery({ queryKey: ["templates", "lookup", tenantId, id], queryFn: () => findTemplate(id), retry: false, refetchOnWindowFocus: false });
  const categories = useQuery({ queryKey: ["nc-categories", tenantId], queryFn: () => unwrap(api.GET("/nc-categories")) });
  // Campos customizados reais do tenant (mesma chamada da tela de Dados da Operação). Se falhar,
  // o editor segue só com "Não atualizar" e "Odômetro oficial".
  const registries = useQuery({ queryKey: ["ops-registries", tenantId], queryFn: () => opsApi.listRegistries(), retry: false, staleTime: 60_000 });
  const versions = useQuery({ queryKey: ["template-versions", id], queryFn: () => unwrap(api.GET("/templates/{id}/versions", { params: { path: { id } } })), retry: false, refetchOnWindowFocus: false });
  // Criar rascunho só por ação explícita do usuário (nunca ao abrir o editor).
  const createNext = useMutation({
    mutationFn: () => unwrap(api.POST("/templates/{id}/versions", { params: { path: { id } } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["template-versions", id] }),
    onError: (error) => toast.error(error.message),
  });
  const customFields = useMemo<CustomFieldOption[] | undefined>(
    () => registries.data?.custom_fields.filter((field) => field.entity === "vehicle").map((field) => ({ code: field.code, label: field.label })),
    [registries.data],
  );
  if (template.isPending || categories.isPending || versions.isPending || registries.isPending) return <PageSkeleton cards={2} />;
  if (template.error) return <><PageHeader title="Editor de template" /><ErrorState error={template.error} onRetry={() => void template.refetch()} /></>;
  if (categories.error) return <><PageHeader title="Editor de template" /><ErrorState title="Não foi possível carregar as categorias de NC" error={categories.error} onRetry={() => void categories.refetch()} /></>;
  if (versions.error) return <><PageHeader title="Editor de template" /><ErrorState title="Não foi possível carregar as versões do template" error={versions.error} onRetry={() => void versions.refetch()} /></>;
  const decision = decideOpen(template.data, versions.data.items);
  if (decision.kind === "not_found") return <><PageHeader title="Editor de template" /><EmptyState icon={ClipboardList} title="Template não encontrado" description="O template pode ter sido removido do seu acesso ou o endereço está incorreto." action={<Button asChild><Link to="/cadastros/templates">Voltar para templates</Link></Button>} /></>;
  const name = template.data?.name ?? "Template";
  if (decision.kind === "empty") {
    return <><PageHeader title={name} description="Este template ainda não tem nenhuma versão." /><EmptyState icon={ClipboardList} title="Nenhuma versão criada" description={decision.canCreateDraft ? "Crie o primeiro rascunho para começar a montar as seções e os itens." : "Template arquivado: não é possível criar versões."} action={decision.canCreateDraft ? <Button disabled={createNext.isPending} onClick={() => createNext.mutate()}><Plus aria-hidden="true" />{createNext.isPending ? "Criando…" : "Criar primeiro rascunho"}</Button> : undefined} /></>;
  }
  const readOnly = decision.kind === "readonly";
  return <EditorWorkspace key={`${decision.version.id}:${decision.version.status}:${readOnly ? "r" : "w"}`} templateId={id} templateName={name} draft={decision.version} readOnly={readOnly} categories={categories.data.items} customFields={customFields} canCreateDraft={readOnly && decision.canCreateDraft} creatingNext={createNext.isPending} onNewDraft={() => createNext.mutate()} />;
}
