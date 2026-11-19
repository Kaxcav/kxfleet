import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label, Skeleton } from "ui";
import { api } from "../../../lib/api";
import { unwrap, useBusinessContext, type Schema } from "../../shared/api";
import { friendlyError } from "../../shared/errors";
import { buildFormOptions, filterFormOptions, type FormOption } from "../../shared/form-options";
import { notify } from "../../shared/notify";
import { accessModeLabels, buildAccessBody, needsEmptySelectionConfirmation, normalizeMode, toggleId, type AccessMode } from "./template-access";

export const templateAccessKey = (tenantId: string, userId: string) => ["user-template-access", tenantId, userId] as const;

const accessModes: readonly AccessMode[] = ["all_templates", "selected_templates", "no_templates"];

/** Painel "Formulários do app": define quais formulários o usuário recebe no app. Só lista formulários
 * publicados, com distinção visível quando dois têm o mesmo nome (buildFormOptions). */
export function TemplateAccessDialog({ user, onClose }: { user: { id: string; name: string } | undefined; onClose(): void }) {
  const { tenantId, timeZone } = useBusinessContext();
  const userId = user?.id ?? "";
  const open = user !== undefined;
  const access = useQuery({
    queryKey: templateAccessKey(tenantId, userId),
    queryFn: () => unwrap(api.GET("/users/{id}/template-access", { params: { path: { id: userId } } })),
    enabled: open,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const templates = useQuery({
    queryKey: ["templates", tenantId, "published-for-access"],
    queryFn: async () => {
      const all: Schema["Template"][] = [];
      let cur: string | undefined;
      for (let pageIndex = 0; pageIndex < 20; pageIndex += 1) {
        const pageData = await unwrap(api.GET("/templates", { params: { query: { status: "active", cursor: cur, limit: 100 } } }));
        all.push(...pageData.items);
        if (!pageData.next_cursor) break;
        cur = pageData.next_cursor;
      }
      return all;
    },
    enabled: open,
  });

  const options = useMemo(() => buildFormOptions(templates.data ?? [], { timeZone }), [templates.data, timeZone]);
  const loading = access.isFetching || templates.isPending;
  const failure = access.error ?? templates.error;

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Formulários do app</DialogTitle>
          <DialogDescription>Escolha quais formulários {user?.name ?? "o usuário"} recebe no aplicativo. Administradores e gestores sempre veem todos.</DialogDescription>
        </DialogHeader>
        {failure ? (
          <div role="alert" className="rounded-md border border-status-fail/40 p-3 text-sm">
            <p>{friendlyError(failure, { fallback: "Não foi possível carregar os formulários." })}</p>
            <Button className="mt-2" size="sm" variant="outline" onClick={() => { void access.refetch(); void templates.refetch(); }}>Tentar novamente</Button>
          </div>
        ) : loading || !access.data || !user ? (
          <div className="space-y-2" aria-label="Carregando formulários">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : (
          <TemplateAccessForm
            key={`${userId}:${access.dataUpdatedAt}`}
            user={user}
            tenantId={tenantId}
            initialMode={normalizeMode(access.data.mode)}
            initialIds={access.data.template_ids ?? []}
            options={options}
            onClose={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

interface TemplateAccessFormProps {
  user: { id: string; name: string };
  tenantId: string;
  initialMode: AccessMode;
  initialIds: readonly string[];
  options: readonly FormOption[];
  onClose(): void;
}

function TemplateAccessForm({ user, tenantId, initialMode, initialIds, options, onClose }: TemplateAccessFormProps) {
  const queryClient = useQueryClient();
  const userId = user.id;
  const knownIds = useMemo(() => new Set(options.map((option) => option.value)), [options]);
  const [mode, setMode] = useState<AccessMode>(initialMode);
  const [ids, setIds] = useState<string[]>(() => initialIds.filter((id) => knownIds.has(id)));
  const [term, setTerm] = useState("");
  const [confirmEmpty, setConfirmEmpty] = useState(false);

  const checkedIds = useMemo(() => ids.filter((id) => knownIds.has(id)), [ids, knownIds]);
  const visible = useMemo(() => filterFormOptions(options, term), [options, term]);

  const save = useMutation({
    mutationFn: () => unwrap(api.PUT("/users/{id}/template-access", { params: { path: { id: userId } }, body: buildAccessBody(mode, checkedIds) })),
    onSuccess: (saved) => {
      queryClient.setQueryData(templateAccessKey(tenantId, userId), saved);
      notify.success(`Formulários de ${user.name} atualizados. O aplicativo recebe a lista nova quando tiver internet.`);
      onClose();
    },
    onError: (error) => notify.error(error, "Não foi possível salvar os formulários."),
  });

  const submit = () => {
    if (needsEmptySelectionConfirmation(mode, checkedIds)) {
      setConfirmEmpty(true);
      return;
    }
    save.mutate();
  };

  return (
    <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); submit(); }}>
      <fieldset>
        <legend className="text-sm font-medium">Acesso</legend>
        <div className="mt-2 space-y-2">
          {accessModes.map((value) => (
            <div key={value} className="flex items-center gap-2">
              <input id={`access-${value}`} type="radio" name="template-access-mode" className="size-4 accent-primary" checked={mode === value} onChange={() => { setMode(value); setConfirmEmpty(false); }} />
              <Label htmlFor={`access-${value}`}>{accessModeLabels[value]}</Label>
            </div>
          ))}
        </div>
      </fieldset>
      {mode === "selected_templates" ? (
        <div>
          <div className="relative">
            <Label htmlFor="access-search" className="sr-only">Buscar formulário por nome</Label>
            <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" aria-hidden="true" />
            <Input id="access-search" className="pl-9" value={term} onChange={(event) => setTerm(event.target.value)} placeholder="Buscar formulário por nome" />
          </div>
          <p className="mt-2 text-xs text-muted-foreground" role="status">{checkedIds.length} de {options.length} marcados</p>
          {options.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">Nenhum formulário publicado na empresa.</p>
          ) : visible.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">Nenhum formulário encontrado para a busca.</p>
          ) : (
            <ul className="mt-2 max-h-64 divide-y overflow-y-auto rounded-md border">
              {visible.map((option) => (
                <li key={option.value} className="flex items-center gap-2 px-3 py-2">
                  <input
                    id={`access-tpl-${option.value}`}
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={checkedIds.includes(option.value)}
                    onChange={(event) => setIds((current) => toggleId(current, option.value, event.target.checked))}
                  />
                  <Label htmlFor={`access-tpl-${option.value}`} className="flex-1 cursor-pointer font-normal">{option.label}</Label>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
      {confirmEmpty ? (
        <div role="alert" className="rounded-md border border-status-warn/50 p-3 text-sm">
          <p>Nenhum formulário foi marcado: o usuário ficará sem formulário no aplicativo. Para esse efeito, o mais claro é escolher "Nenhum".</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => { setMode("no_templates"); setConfirmEmpty(false); }}>Usar "Nenhum"</Button>
            <Button type="button" size="sm" disabled={save.isPending} onClick={() => save.mutate()}>Salvar mesmo assim</Button>
          </div>
        </div>
      ) : null}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
        <Button type="submit" disabled={save.isPending}>{save.isPending ? "Salvando…" : "Salvar"}</Button>
      </DialogFooter>
    </form>
  );
}
