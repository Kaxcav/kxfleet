import { useEffect, useMemo, useState } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label, Skeleton } from "ui";
import type { Schema } from "../../shared/api";
import { api } from "../../../lib/api";
import { friendlyError } from "../../shared/errors";
import { notify } from "../../shared/notify";
import { unwrap, useBusinessContext } from "../../shared/api";
import { accessModeLabels, buildAccessBody, filterTemplates, needsEmptySelectionConfirmation, normalizeMode, toggleId, type AccessMode } from "./template-access";

type Template = Schema["Template"];

export const templateAccessKey = (tenantId: string, userId: string) => ["user-template-access", tenantId, userId] as const;

const modes: AccessMode[] = ["all_templates", "selected_templates", "no_templates"];

/** Painel "Formulários do app": define quais formulários o usuário recebe no app. */
export function TemplateAccessDialog({ user, onClose }: { user: { id: string; name: string } | undefined; onClose(): void }) {
  const { tenantId } = useBusinessContext();
  const userId = user?.id ?? "";
  const open = user !== undefined;
  const access = useQuery({
    queryKey: templateAccessKey(tenantId, userId),
    queryFn: () => unwrap(api.GET("/users/{id}/template-access", { params: { path: { id: userId } } })),
    enabled: open,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const templates = useInfiniteQuery({
    queryKey: ["templates", tenantId, "active-for-access"],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET("/templates", { params: { query: { status: "active", cursor: pageParam, limit: 100 } } })),
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    enabled: open,
  });
  // Carrega todas as páginas: a seleção precisa enxergar todos os templates ativos.
  useEffect(() => {
    if (templates.hasNextPage && !templates.isFetchingNextPage) void templates.fetchNextPage();
  }, [templates]);

  const all = useMemo(() => templates.data?.pages.flatMap((page) => page.items) ?? [], [templates.data]);
  const loading = access.isFetching || templates.isPending || templates.hasNextPage;
  const failure = access.error ?? templates.error;

  return <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
      <DialogHeader><DialogTitle>Formulários do app</DialogTitle><DialogDescription>Escolha quais formulários {user?.name ?? "o usuário"} recebe no aplicativo. Administradores e gestores sempre veem todos.</DialogDescription></DialogHeader>
      {failure ? <div role="alert" className="rounded-md border border-status-fail/40 p-3 text-sm"><p>{friendlyError(failure, { fallback: "Não foi possível carregar os formulários." })}</p><Button className="mt-2" size="sm" variant="outline" onClick={() => { void access.refetch(); void templates.refetch(); }}>Tentar novamente</Button></div>
        : loading || !access.data || !user ? <div className="space-y-2" aria-label="Carregando formulários"><Skeleton className="h-8 w-full" /><Skeleton className="h-8 w-full" /><Skeleton className="h-24 w-full" /></div>
        : <AccessForm key={`${userId}:${access.dataUpdatedAt}`} user={user} tenantId={tenantId} initialMode={normalizeMode(access.data.mode)} initialIds={access.data.template_ids ?? []} all={all} onClose={onClose} />}
    </DialogContent>
  </Dialog>;
}

interface AccessFormProps { user: { id: string; name: string }; tenantId: string; initialMode: AccessMode; initialIds: string[]; all: Template[]; onClose(): void }

function AccessForm({ user, tenantId, initialMode, initialIds, all, onClose }: AccessFormProps) {
  const queryClient = useQueryClient();
  const userId = user.id;
  const [mode, setMode] = useState<AccessMode>(initialMode);
  const [ids, setIds] = useState<string[]>(initialIds);
  const [term, setTerm] = useState("");
  const [confirmEmpty, setConfirmEmpty] = useState(false);

  const save = useMutation({
    mutationFn: () => unwrap(api.PUT("/users/{id}/template-access", { params: { path: { id: userId } }, body: buildAccessBody(mode, ids) })),
    onSuccess: (saved) => {
      queryClient.setQueryData(templateAccessKey(tenantId, userId), saved);
      notify.success(`Formulários de ${user.name} atualizados. O aplicativo recebe a lista nova quando tiver internet.`);
      onClose();
    },
    onError: (error) => notify.error(error, "Não foi possível salvar os formulários."),
  });

  const visible = useMemo(() => filterTemplates(all, term), [all, term]);
  const knownIds = useMemo(() => new Set(all.map((template) => template.id)), [all]);
  const checkedCount = ids.filter((id) => knownIds.has(id)).length;

  const submit = () => {
    if (needsEmptySelectionConfirmation(mode, ids)) { setConfirmEmpty(true); return; }
    save.mutate();
  };

  return <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); submit(); }}>
  <fieldset><legend className="text-sm font-medium">Acesso</legend><div className="mt-2 space-y-2">{modes.map((value) => <div key={value} className="flex items-center gap-2"><input id={`access-${value}`} type="radio" name="template-access-mode" className="size-4 accent-primary" checked={mode === value} onChange={() => { setMode(value); setConfirmEmpty(false); }} /><Label htmlFor={`access-${value}`}>{accessModeLabels[value]}</Label></div>)}</div></fieldset>
  {mode === "selected_templates" ? <div>
    <div className="relative"><Label htmlFor="access-search" className="sr-only">Buscar formulário por nome</Label><Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" aria-hidden="true" /><Input id="access-search" className="pl-9" value={term} onChange={(event) => setTerm(event.target.value)} placeholder="Buscar formulário por nome" /></div>
    <p className="mt-2 text-xs text-muted-foreground" role="status">{checkedCount} de {all.length} marcados</p>
    {all.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Nenhum formulário ativo na empresa.</p>
      : visible.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Nenhum formulário encontrado para a busca.</p>
      : <ul className="mt-2 max-h-64 divide-y overflow-y-auto rounded-md border">{visible.map((template) => <li key={template.id} className="flex items-center gap-2 px-3 py-2"><input id={`access-tpl-${template.id}`} type="checkbox" className="size-4 accent-primary" checked={ids.includes(template.id)} onChange={(event) => setIds((current) => toggleId(current, template.id, event.target.checked))} /><Label htmlFor={`access-tpl-${template.id}`} className="flex-1 cursor-pointer font-normal">{template.name}</Label></li>)}</ul>}
  </div> : null}
  {confirmEmpty ? <div role="alert" className="rounded-md border border-status-warn/50 p-3 text-sm"><p>Nenhum formulário foi marcado: o usuário ficará sem formulário no aplicativo. Para esse efeito, o mais claro é escolher "Nenhum".</p><div className="mt-2 flex flex-wrap gap-2"><Button type="button" size="sm" variant="outline" onClick={() => { setMode("no_templates"); setConfirmEmpty(false); }}>Usar "Nenhum"</Button><Button type="button" size="sm" disabled={save.isPending} onClick={() => save.mutate()}>Salvar mesmo assim</Button></div></div> : null}
  <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancelar</Button><Button type="submit" disabled={save.isPending}>{save.isPending ? "Salvando…" : "Salvar"}</Button></DialogFooter>
</form>;
}
