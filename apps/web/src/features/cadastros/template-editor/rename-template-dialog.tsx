import { useRef, useState, type FormEvent } from "react";
import { useMutation, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import {
  Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label,
} from "ui";
import { api } from "../../../lib/api";
import { unwrap, useBusinessContext, type Schema } from "../../shared/api";
import { friendlyError } from "../../shared/errors";
import { notify } from "../../shared/notify";
import {
  canSubmitRenameTemplate, MAX_RENAME_NAME_LENGTH, MIN_RENAME_NAME_LENGTH,
  renameNameLength, renameTemplateError,
} from "./rename-template";
import { releaseLock, tryAcquireLock } from "./single-flight";

interface RenameTemplateDialogProps {
  templateId: string;
  currentName: string;
  onClose(): void;
}

/** Diálogo para renomear o formulário na lista ou no cabeçalho do editor, sem recarregar a página. */
export function RenameTemplateDialog({ templateId, currentName, onClose }: RenameTemplateDialogProps) {
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const [name, setName] = useState(currentName);
  const [submitting, setSubmitting] = useState(false);
  const lockRef = useRef(false);

  const rename = useMutation({
    mutationFn: (nextName: string) =>
      unwrap(api.PATCH("/templates/{id}", { params: { path: { id: templateId } }, body: { name: nextName } })),
    onSuccess: (updated) => {
      queryClient.setQueryData<Schema["Template"] | undefined>(
        ["templates", "lookup", tenantId, templateId],
        (previous) => (previous ? { ...previous, name: updated.name, updated_at: updated.updated_at } : updated),
      );
      queryClient.setQueryData<InfiniteData<Schema["TemplatePage"]>>(
        ["templates", tenantId],
        (previous) =>
          previous
            ? {
                ...previous,
                pages: previous.pages.map((page) => ({
                  ...page,
                  items: page.items.map((item) =>
                    item.id === templateId ? { ...item, name: updated.name, updated_at: updated.updated_at } : item,
                  ),
                })),
              }
            : previous,
      );
      void queryClient.invalidateQueries({ queryKey: ["templates"] });
      void queryClient.invalidateQueries({ queryKey: ["reference"] });
      notify.success(`Formulário renomeado para “${updated.name}”.`);
      onClose();
    },
    onError: (error) => {
      notify.errorText(friendlyError(error, { fallback: "Não foi possível renomear o formulário.", keepDetail: true }));
    },
  });

  const isPending = submitting || rename.isPending;
  const count = renameNameLength(name);
  const problem = renameTemplateError(name);
  const overLimit = count > MAX_RENAME_NAME_LENGTH || renameNameLength(name.trim()) > MAX_RENAME_NAME_LENGTH;
  const unchanged = problem === undefined && name.trim() === currentName.trim();
  const canSave = canSubmitRenameTemplate(name, currentName);

  const closeIfIdle = () => {
    if (!isPending) onClose();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (problem) {
      notify.errorText(problem);
      return;
    }
    if (unchanged || !tryAcquireLock(lockRef)) return;
    setSubmitting(true);
    rename.mutate(name.trim(), {
      onSettled: () => {
        releaseLock(lockRef);
        setSubmitting(false);
      },
    });
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) closeIfIdle(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Renomear formulário</DialogTitle>
          <DialogDescription>
            As versões, os links de preenchimento e os checklists já realizados continuam ligados a este formulário.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={submit}>
          <div>
            <Label htmlFor="rename-template-name">Nome do formulário</Label>
            <Input
              id="rename-template-name"
              className="mt-2"
              required
              minLength={MIN_RENAME_NAME_LENGTH}
              autoFocus
              disabled={isPending}
              value={name}
              aria-describedby="rename-template-hint"
              aria-invalid={Boolean(problem) || undefined}
              onChange={(event) => setName(event.target.value)}
              placeholder="Ex.: Checklist diário de cavalo"
            />
            <div id="rename-template-hint" className="mt-1.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span className={problem ? "text-status-fail" : undefined}>
                {problem ?? (unchanged ? "Digite um nome diferente do atual para salvar." : `Até ${MAX_RENAME_NAME_LENGTH} caracteres.`)}
              </span>
              <span className={overLimit ? "font-medium text-status-fail tabular-nums" : "tabular-nums"}>
                {count}/{MAX_RENAME_NAME_LENGTH}
              </span>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={isPending} onClick={closeIfIdle}>
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={isPending || !canSave}
              title={problem ?? (unchanged ? "Digite um nome diferente do atual" : undefined)}
            >
              {isPending ? "Salvando…" : "Salvar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
