import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { ClipboardList, Plus } from "lucide-react";
import { Button, EmptyState } from "ui";
import { api, ApiError } from "../../lib/api";
import { opsApi } from "../../lib/ops-api";
import { unwrap, useBusinessContext, type Schema } from "../shared/api";
import { notify } from "../shared/notify";
import { ErrorState, PageHeader, PageSkeleton } from "../shared/states";
import { FormLinksButtons } from "./form-links/form-links-button";
import { EditorHeader } from "./template-editor/editor-header";
import { EditorWorkspace } from "./template-editor/editor-workspace";
import { decideOpen } from "./template-editor/open-version";
import { releaseLock, tryAcquireLock } from "./template-editor/single-flight";
import type { CustomFieldOption } from "./template-editor/types";

/** Busca o formulário por id; 404 vira undefined (estado "Formulário não encontrado"). */
async function findTemplate(id: string): Promise<Schema["Template"] | undefined> {
  try {
    return await unwrap(api.GET("/templates/{id}", { params: { path: { id } } }));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return undefined;
    throw error;
  }
}

export function TemplateEditorPage() {
  const { id } = useParams({ from: "/_authenticated/cadastros/templates/$id" });
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const template = useQuery({ queryKey: ["templates", "lookup", tenantId, id], queryFn: () => findTemplate(id), retry: false, refetchOnWindowFocus: false });
  const categories = useQuery({ queryKey: ["nc-categories", tenantId], queryFn: () => unwrap(api.GET("/nc-categories")) });
  // Campos customizados reais da empresa (mesma chamada da tela de Dados da operação). Se falhar,
  // o editor segue só com "Não atualizar" e "Odômetro do ativo".
  const registries = useQuery({ queryKey: ["ops-registries", tenantId], queryFn: () => opsApi.listRegistries(), retry: false, staleTime: 60_000 });
  const versions = useQuery({ queryKey: ["template-versions", id], queryFn: () => unwrap(api.GET("/templates/{id}/versions", { params: { path: { id } } })), retry: false, refetchOnWindowFocus: false });
  // Criar rascunho só por ação explícita do usuário (nunca ao abrir o editor).
  const [creatingDraft, setCreatingDraft] = useState(false);
  const draftLockRef = useRef(false);
  const createNext = useMutation({
    mutationFn: () => unwrap(api.POST("/templates/{id}/versions", { params: { path: { id } } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["template-versions", id] }),
    onError: (error) => notify.error(error, "Não foi possível criar o rascunho. Tente de novo."),
  });
  const triggerCreateDraft = () => {
    if (!tryAcquireLock(draftLockRef)) return;
    setCreatingDraft(true);
    createNext.mutate(undefined, {
      onSettled: () => {
        releaseLock(draftLockRef);
        setCreatingDraft(false);
      },
    });
  };
  const isCreatingDraft = creatingDraft || createNext.isPending;
  const customFields = useMemo<CustomFieldOption[] | undefined>(
    () => registries.data?.custom_fields.filter((field) => field.entity === "vehicle").map((field) => ({ code: field.code, label: field.label })),
    [registries.data],
  );
  if (template.isPending || categories.isPending || versions.isPending || registries.isPending) return <PageSkeleton cards={2} />;
  if (template.error) return <><PageHeader title="Editor de formulário" /><ErrorState error={template.error} onRetry={() => void template.refetch()} /></>;
  if (categories.error) return <><PageHeader title="Editor de formulário" /><ErrorState title="Não foi possível carregar as categorias de não conformidade" error={categories.error} onRetry={() => void categories.refetch()} /></>;
  if (versions.error) return <><PageHeader title="Editor de formulário" /><ErrorState title="Não foi possível carregar as versões do formulário" error={versions.error} onRetry={() => void versions.refetch()} /></>;
  const decision = decideOpen(template.data, versions.data.items);
  if (decision.kind === "not_found") return <><PageHeader title="Editor de formulário" /><EmptyState icon={ClipboardList} title="Formulário não encontrado" description="O formulário pode ter sido removido do seu acesso ou o endereço está incorreto." action={<Button asChild><Link to="/cadastros/templates">Voltar para formulários</Link></Button>} /></>;
  const name = template.data?.name ?? "Formulário";
  if (decision.kind === "empty") {
    return <><EditorHeader templateId={id} canRename={decision.canCreateDraft} title={name} description="Este formulário ainda não tem nenhuma versão." /><EmptyState icon={ClipboardList} title="Nenhuma versão criada" description={decision.canCreateDraft ? "Crie o primeiro rascunho para começar a montar as seções e as questões." : "Formulário arquivado: não é possível criar versões."} action={decision.canCreateDraft ? <Button disabled={isCreatingDraft} onClick={triggerCreateDraft}><Plus aria-hidden="true" />{isCreatingDraft ? "Criando…" : "Criar primeiro rascunho"}</Button> : undefined} /></>;
  }
  const readOnly = decision.kind === "readonly";
  return <EditorWorkspace key={`${decision.version.id}:${decision.version.status}:${readOnly ? "r" : "w"}`} templateId={id} templateName={name} draft={decision.version} readOnly={readOnly} categories={categories.data.items} customFields={customFields} canCreateDraft={readOnly && decision.canCreateDraft} extraActions={template.data ? <FormLinksButtons template={template.data} /> : undefined} creatingNext={isCreatingDraft} onNewDraft={triggerCreateDraft} />;
}
