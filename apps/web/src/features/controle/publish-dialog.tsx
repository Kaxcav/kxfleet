import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, TriangleAlert } from "lucide-react";
import {
  Alert, AlertDescription, AlertTitle, Button, Dialog, DialogContent, DialogDescription,
  DialogFooter, DialogHeader, DialogTitle, Input, Label,
} from "ui";
import { api } from "../../lib/api";
import { ACCESS_ME_KEY } from "../../lib/access-projection";
import { unwrap } from "../shared/api";
import { notify } from "../shared/notify";
import { ChangeList } from "./change-list";
import type { Change, Toggle } from "./policy";
import { classifyPublishError, type PublishFailure } from "./publish-errors";
import { POLICY_KEY, VERSIONS_KEY, type PolicyState } from "./queries";

interface PublishDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  catalog: readonly Toggle[];
  draft: NonNullable<PolicyState["draft"]>;
  /** Mudanças que o rascunho faz (do servidor). */
  changes: readonly Change[];
  /** Recarrega o rascunho depois de um conflito. */
  onReload(): void;
}

const textareaClass = "min-h-20 w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50";

function FailureAlert({ failure, onReload }: { failure: PublishFailure; onReload(): void }) {
  return (
    <Alert variant="destructive" role="alert">
      <TriangleAlert aria-hidden="true" />
      <AlertTitle>{failure.message}</AlertTitle>
      {failure.details.length > 0 ? (
        <AlertDescription>
          <ul className="list-disc space-y-1 pl-4">{failure.details.map((detail) => <li key={detail}>{detail}</li>)}</ul>
        </AlertDescription>
      ) : null}
      {failure.kind === "conflict" ? (
        <AlertDescription className="mt-2">
          <Button type="button" size="sm" variant="outline" onClick={onReload}><RefreshCw aria-hidden="true" />Recarregar rascunho</Button>
        </AlertDescription>
      ) : null}
    </Alert>
  );
}

/** Resumo em linguagem comum + nota obrigatória + senha. Erros ficam no diálogo sem perder o que foi digitado. */
export function PublishDialog({ open, onOpenChange, catalog, draft, changes, onReload }: PublishDialogProps) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState("");
  const [password, setPassword] = useState("");
  const [failure, setFailure] = useState<PublishFailure | null>(null);

  const publish = useMutation({
    mutationFn: () => unwrap(api.POST("/access/policy/draft/publish", {
      body: { note: note.trim(), password: password || undefined, expected_updated_at: draft.updated_at },
    })),
    onSuccess: (state) => {
      queryClient.setQueryData(POLICY_KEY, state);
      void queryClient.invalidateQueries({ queryKey: VERSIONS_KEY });
      void queryClient.invalidateQueries({ queryKey: [ACCESS_ME_KEY] });
      notify.success(`Mudanças publicadas (versão ${state.published.version}). Já valem para todos os usuários da empresa.`);
      setNote("");
      setPassword("");
      setFailure(null);
      onOpenChange(false);
    },
    onError: (error) => {
      const classified = classifyPublishError(error);
      setFailure(classified);
      if (classified.kind === "identity") setPassword("");
    },
  });

  const handleReload = () => {
    setFailure(null);
    onReload();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (note.trim().length === 0 || publish.isPending) return;
    setFailure(null);
    publish.mutate();
  };
  const turnsOffCount = changes.filter((change) => !change.to).length;

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!publish.isPending) onOpenChange(next); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <form onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Publicar mudanças</DialogTitle>
            <DialogDescription>
              Confira o que vai mudar. Depois de publicar, vale para todos os usuários da empresa, inclusive no aplicativo. Os dados continuam guardados.
            </DialogDescription>
          </DialogHeader>

          {changes.length === 0
            ? <p className="text-sm text-muted-foreground">Este rascunho não muda nada em relação ao que já está valendo.</p>
            : <ChangeList changes={changes} catalog={catalog} />}

          {turnsOffCount > 0 ? (
            <p className="text-sm text-muted-foreground">Quem estiver usando uma função desligada vai vê-la sumir; o trabalho já registrado não se perde.</p>
          ) : null}

          <div className="grid gap-2">
            <Label htmlFor="publicar-nota">Por que você está fazendo esta mudança? <span className="text-status-fail" aria-hidden="true">*</span></Label>
            <textarea id="publicar-nota" required className={textareaClass} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Ex.: o laudo em PDF saiu diferente da plataforma anterior" aria-required="true" />
            <p className="text-xs text-muted-foreground">Fica registrada no histórico, com o seu nome.</p>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="publicar-senha">Sua senha</Label>
            <Input id="publicar-senha" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} aria-invalid={failure?.kind === "identity"} />
            <p className="text-xs text-muted-foreground">Pedimos a senha para confirmar que é você. Se sua conta entra por login único, deixe em branco.</p>
          </div>

          {failure ? <FailureAlert failure={failure} onReload={handleReload} /> : null}

          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={publish.isPending}>Voltar</Button>
            <Button type="submit" disabled={publish.isPending || note.trim().length === 0 || changes.length === 0 || failure?.kind === "conflict"}>
              {publish.isPending ? "Publicando…" : "Publicar agora"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
