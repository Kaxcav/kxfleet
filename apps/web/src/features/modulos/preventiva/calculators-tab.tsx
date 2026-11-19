import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Calculator as CalculatorIcon, Copy, History, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { Button, EmptyState, Input, Switch, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "ui";
import { preventiveApi, type Calculator } from "../../../lib/ops/preventive-api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { notify } from "../../shared/notify";
import { ErrorState, formatDateTime } from "../../shared/states";
import { errorText, filterCalculators, formatFilter, RUN_STATUS_LABELS, runOriginLabel, rulesText } from "./logic";
import { CALCULATORS_KEY, ListSkeleton } from "./shared";
import { CalculatorFormDialog } from "./calculator-form";
import { LogsDialog } from "./logs-dialog";

export function CalculatorsTab({ canOperate }: { canOperate: boolean }) {
  const queryClient = useQueryClient();
  const calculators = useQuery({ queryKey: [CALCULATORS_KEY], queryFn: preventiveApi.listCalculators });
  const [search, setSearch] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Calculator | null>(null);
  const [deleting, setDeleting] = useState<Calculator | null>(null);
  const [running, setRunning] = useState<Calculator | null>(null);
  const [logsFor, setLogsFor] = useState<Calculator | null>(null);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: [CALCULATORS_KEY] });

  const toggle = useMutation({
    mutationFn: (input: { calculator: Calculator; enabled: boolean }) => preventiveApi.setCalculatorEnabled(input.calculator.id, input.enabled),
    onSuccess: (calculator) => { notify.success(`Calculador ${calculator.name} ${calculator.enabled ? "ativado" : "desativado"}.`); refresh(); },
    onError: (error) => notify.errorText(errorText(error, "Não foi possível mudar a situação do calculador.")),
  });
  const duplicate = useMutation({
    mutationFn: (calculator: Calculator) => preventiveApi.duplicateCalculator(calculator.id),
    onSuccess: (calculator) => { notify.success(`Calculador ${calculator.name} criado.`); refresh(); },
    onError: (error) => notify.errorText(errorText(error, "Não foi possível duplicar o calculador.")),
  });
  const remove = useMutation({
    mutationFn: (calculator: Calculator) => preventiveApi.deleteCalculator(calculator.id).then(() => calculator),
    onSuccess: (calculator) => { setDeleting(null); notify.success(`Calculador ${calculator.name} excluído.`); refresh(); },
    onError: (error) => { setDeleting(null); notify.errorText(errorText(error, "Não foi possível excluir o calculador.")); },
  });
  const execute = useMutation({
    mutationFn: (calculator: Calculator) => preventiveApi.executeCalculator(calculator.id).then((result) => ({ calculator, result })),
    onSuccess: ({ calculator, result }) => {
      setRunning(null);
      if (result.run.status === "error") notify.errorText(`O calculador ${calculator.name} terminou com erro${result.run.error ? `: ${result.run.error}` : "."}`);
      else notify.success(`Calculador ${calculator.name} executado: ${result.run.evaluated} analisados, ${result.generated_orders} O.S. geradas.`);
      refresh();
      void queryClient.invalidateQueries({ queryKey: ["preventiva-visao"] });
      void queryClient.invalidateQueries({ queryKey: ["preventiva-execucoes", calculator.id] });
      void queryClient.invalidateQueries({ queryKey: ["preventiva-logs", calculator.id] });
    },
    onError: (error) => { setRunning(null); notify.errorText(errorText(error, "Não foi possível executar o calculador.")); },
  });
  const busy = toggle.isPending || duplicate.isPending;
  const openForm = (calculator: Calculator | null) => { setEditing(calculator); setFormOpen(true); };

  const content = () => {
    if (calculators.isPending) return <ListSkeleton label="Carregando os calculadores" />;
    if (calculators.isError) return <ErrorState error={calculators.error} onRetry={() => void calculators.refetch()} />;
    if (calculators.data.items.length === 0) {
      return (
        <EmptyState icon={CalculatorIcon} title="Nenhum calculador cadastrado" description="Um calculador analisa os ativos e diz quais estão com a preventiva em dia, perto de vencer ou vencida."
          action={canOperate ? <Button type="button" onClick={() => openForm(null)}><Plus aria-hidden="true" />Novo Calculador de Preventiva</Button> : undefined} />
      );
    }
    const items = filterCalculators(calculators.data.items, search);
    if (items.length === 0) return <EmptyState icon={CalculatorIcon} title="Nenhum calculador nesta busca" description="Troque o texto da busca." />;
    return (
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nome</TableHead><TableHead>Última atualização</TableHead><TableHead>Horário de Ativação</TableHead>
              <TableHead>Filtros</TableHead><TableHead>Regras</TableHead><TableHead>Status</TableHead><TableHead>Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((calculator) => (
              <TableRow key={calculator.id}>
                <TableCell className="font-medium">
                  {calculator.name}
                  {calculator.last_run ? <span className="block text-xs font-normal text-muted-foreground">Última execução: {runOriginLabel(calculator.last_run)} · {RUN_STATUS_LABELS[calculator.last_run.status]}, {formatDateTime(calculator.last_run.started_at)}</span> : null}
                </TableCell>
                <TableCell>{formatDateTime(calculator.updated_at)}</TableCell>
                <TableCell>{calculator.run_time ?? "Só manual"}</TableCell>
                <TableCell>{calculator.filters.length > 0 ? calculator.filters.map(formatFilter).join("; ") : "Todos os ativos"}</TableCell>
                <TableCell>{rulesText(calculator)}</TableCell>
                <TableCell>
                  <label className="flex items-center gap-2 text-sm">
                    <Switch checked={calculator.enabled} disabled={!canOperate || busy} aria-label={`Calculador ${calculator.name} ${calculator.enabled ? "ativo" : "inativo"}`}
                      onCheckedChange={(enabled) => toggle.mutate({ calculator, enabled })} />
                    {calculator.enabled ? "Ativo" : "Inativo"}
                  </label>
                </TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1">
                    {canOperate ? (
                      <>
                        <Button type="button" size="sm" variant="outline" onClick={() => openForm(calculator)}><Pencil aria-hidden="true" />Editar</Button>
                        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => duplicate.mutate(calculator)}><Copy aria-hidden="true" />Duplicar</Button>
                        <Button type="button" size="sm" variant="outline" onClick={() => setRunning(calculator)}><Play aria-hidden="true" />Executar agora</Button>
                      </>
                    ) : null}
                    <Button type="button" size="sm" variant="outline" onClick={() => setLogsFor(calculator)}><History aria-hidden="true" />Logs de Execução</Button>
                    {canOperate ? <Button type="button" size="sm" variant="outline" onClick={() => setDeleting(calculator)}><Trash2 aria-hidden="true" />Excluir</Button> : null}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor="calc-busca" className="sr-only">Buscar calculador por nome</label>
        <Input id="calc-busca" className="max-w-xs" placeholder="Buscar calculador por nome" value={search} onChange={(event) => setSearch(event.target.value)} />
        {canOperate ? <Button type="button" className="ml-auto" onClick={() => openForm(null)}><Plus aria-hidden="true" />Novo Calculador de Preventiva</Button> : null}
      </div>
      {content()}
      <CalculatorFormDialog open={formOpen} calculator={editing} onClose={() => setFormOpen(false)} />
      <LogsDialog calculator={logsFor} onClose={() => setLogsFor(null)} />
      <ConfirmDialog open={deleting !== null} onOpenChange={(open) => { if (!open) setDeleting(null); }} variant="typed" confirmWord="EXCLUIR" pending={remove.isPending}
        title="Excluir calculador" description={`${deleting ? `O calculador ${deleting.name} e os logs de execução dele serão apagados. ` : ""}Isto não pode ser desfeito.`}
        confirmLabel="Excluir" onConfirm={() => { if (deleting) remove.mutate(deleting); }} />
      <ConfirmDialog open={running !== null} onOpenChange={(open) => { if (!open) setRunning(null); }} tone="default" pending={execute.isPending}
        title="Executar agora?" description={running ? `O calculador ${running.name} vai analisar os ativos agora${running.auto_open_orders ? " e abrir O.S. de preventiva para os vencidos" : ""}.` : ""}
        confirmLabel="Executar" onConfirm={() => { if (running) execute.mutate(running); }} />
    </div>
  );
}
