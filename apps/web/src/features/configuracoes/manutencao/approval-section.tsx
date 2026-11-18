import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "ui";
import { setupApi, type ApprovalFlow, type ApprovalLevel } from "../../../lib/ops/setup-api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { notify } from "../../shared/notify";
import { ErrorState } from "../../shared/states";
import { ApprovalLevelsEditor } from "./approval-levels-editor";
import { reportSetupError } from "./report-error";
import { removeLevel, validateApprovalLevels } from "./setup-logic";

/** Bloco "Definir Níveis de Aprovação" com o próprio botão Salvar. */
export function ApprovalSection({ flow, canEdit, intro }: { flow: ApprovalFlow; canEdit: boolean; intro: string }) {
  const queryClient = useQueryClient();
  const key = ["setup-approval", flow] as const;
  const query = useQuery({ queryKey: key, queryFn: () => setupApi.approval(flow) });
  const [draft, setLevels] = useState<ApprovalLevel[] | null>(null);
  const levels = draft ?? query.data?.levels ?? [];
  const [removeIndex, setRemoveIndex] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: () => setupApi.saveApproval(flow, levels),
    onSuccess: (result) => {
      queryClient.setQueryData(key, result);
      setLevels(null);
      notify.success("Configuração salva com sucesso!");
    },
    onError: (error) => reportSetupError(error, "Erro ao salvar configuração. Tente novamente."),
  });

  const submit = () => {
    const message = validateApprovalLevels(levels);
    setProblem(message);
    if (!message) save.mutate();
  };

  if (query.isPending) return <p className="text-sm text-muted-foreground">Carregando níveis…</p>;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <section className="space-y-4" aria-labelledby={`aprovacao-${flow}`}>
      <div>
        <h2 id={`aprovacao-${flow}`} className="text-lg font-semibold">Definir Níveis de Aprovação</h2>
        <p className="text-sm text-muted-foreground">{intro}</p>
      </div>
      <ApprovalLevelsEditor levels={levels} disabled={!canEdit} onChange={setLevels} onRemoveLevel={setRemoveIndex} />
      {problem ? <p role="alert" className="text-sm text-destructive">{problem}</p> : null}
      {canEdit ? <Button type="button" disabled={save.isPending} onClick={submit}>{save.isPending ? "Salvando…" : "Salvar níveis"}</Button> : null}
      <ConfirmDialog
        open={removeIndex !== null}
        onOpenChange={(open) => { if (!open) setRemoveIndex(null); }}
        title={`Tem certeza que deseja remover o nível ${removeIndex === null ? "" : removeIndex + 1}?`}
        description="Os contatos deste nível saem da lista. A mudança só vale depois de clicar em Salvar níveis."
        confirmLabel="Remover"
        onConfirm={() => {
          if (removeIndex !== null) setLevels(removeLevel(levels, removeIndex));
          setRemoveIndex(null);
        }}
      />
    </section>
  );
}
