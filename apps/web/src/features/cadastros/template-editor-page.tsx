import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { ClipboardList } from "lucide-react";
import { toast } from "sonner";
import { Button, EmptyState } from "ui";
import { api } from "../../lib/api";
import { opsApi } from "../../lib/ops-api";
import { unwrap, useBusinessContext } from "../shared/api";
import { ErrorState, PageHeader, PageSkeleton } from "../shared/states";
import { EditorWorkspace } from "./template-editor/editor-workspace";
import type { CustomFieldOption } from "./template-editor/types";

export function TemplateEditorPage() {
  const { id } = useParams({ from: "/_authenticated/cadastros/templates/$id" });
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const reference = useQuery({ queryKey: ["reference", tenantId], queryFn: () => unwrap(api.GET("/sync/reference", { params: { query: {} } })) });
  const categories = useQuery({ queryKey: ["nc-categories", tenantId], queryFn: () => unwrap(api.GET("/nc-categories")) });
  // Campos customizados reais do tenant (mesma chamada da tela de Dados da Operação). Se falhar,
  // o editor segue só com "Não atualizar" e "Odômetro oficial".
  const registries = useQuery({ queryKey: ["ops-registries", tenantId], queryFn: () => opsApi.listRegistries(), retry: false, staleTime: 60_000 });
  const draft = useQuery({ queryKey: ["template-draft", id], queryFn: () => unwrap(api.POST("/templates/{id}/versions", { params: { path: { id } } })), staleTime: Infinity, retry: false, refetchOnWindowFocus: false });
  const createNext = useMutation({
    mutationFn: () => unwrap(api.POST("/templates/{id}/versions", { params: { path: { id } } })),
    onSuccess: (version) => queryClient.setQueryData(["template-draft", id], version),
    onError: (error) => toast.error(error.message),
  });
  const customFields = useMemo<CustomFieldOption[] | undefined>(
    () => registries.data?.custom_fields.filter((field) => field.entity === "vehicle").map((field) => ({ code: field.code, label: field.label })),
    [registries.data],
  );
  if (reference.isPending || categories.isPending || draft.isPending || registries.isPending) return <PageSkeleton cards={2} />;
  if (reference.error) return <><PageHeader title="Editor de template" /><ErrorState error={reference.error} onRetry={() => void reference.refetch()} /></>;
  if (categories.error) return <><PageHeader title="Editor de template" /><ErrorState title="Não foi possível carregar as categorias de NC" error={categories.error} onRetry={() => void categories.refetch()} /></>;
  if (draft.error) return <><PageHeader title="Editor de template" /><ErrorState title="Não foi possível preparar o rascunho" error={draft.error} onRetry={() => void draft.refetch()} /></>;
  const template = reference.data.templates.find((item) => item.template.id === id)?.template;
  if (!template) return <><PageHeader title="Editor de template" /><EmptyState icon={ClipboardList} title="Template não encontrado" description="O template pode ter sido removido do seu acesso ou o endereço está incorreto." action={<Button asChild><Link to="/cadastros/templates">Voltar para templates</Link></Button>} /></>;
  return <EditorWorkspace key={draft.data.id} templateId={id} templateName={template.name} draft={draft.data} categories={categories.data.items} customFields={customFields} creatingNext={createNext.isPending} onNewDraft={() => createNext.mutate()} />;
}
