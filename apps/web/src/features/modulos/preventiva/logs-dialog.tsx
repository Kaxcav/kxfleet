import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, EmptyState, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "ui";
import { preventiveApi, type Calculator, type RunStatus } from "../../../lib/ops/preventive-api";
import { ErrorState } from "../../shared/states";
import { formatKm, formatLast, formatNext, formatRemainingDays, formatRunDate, formatRunTime, logOriginLabel, logRuleText, RUN_STATUS_LABELS, runLabel, runOriginLabel } from "./logic";
import { ListSkeleton, selectClass, StatusPill } from "./shared";

const STATUS_FILTERS: { value: RunStatus | ""; label: string }[] = [
  { value: "", label: "Todos" }, { value: "success", label: "Sucesso" }, { value: "error", label: "Erro" }, { value: "running", label: "Executando" },
];

function LogsBody({ calculator }: { calculator: Calculator }) {
  const [runId, setRunId] = useState("");
  const [status, setStatus] = useState<RunStatus | "">("");
  const runs = useQuery({ queryKey: ["preventiva-execucoes", calculator.id], queryFn: () => preventiveApi.listRuns(calculator.id) });
  const logs = useQuery({
    queryKey: ["preventiva-logs", calculator.id, runId, status],
    queryFn: () => preventiveApi.listLogs(calculator.id, { runId, status }),
  });
  const refresh = () => { void runs.refetch(); void logs.refetch(); };
  const shownRuns = (runs.data?.items ?? []).filter((run) => status === "" || run.status === status);
  const activeRun = runId ? runs.data?.items.find((run) => run.id === runId) ?? null : shownRuns[0] ?? null;

  const table = () => {
    if (logs.isPending) return <ListSkeleton label="Carregando os logs" />;
    if (logs.isError) return <ErrorState error={logs.error} onRetry={() => void logs.refetch()} />;
    if (logs.data.items.length === 0) {
      return <EmptyState title="Nenhum registro de execução" description="Este calculador ainda não foi executado, ou nada combina com o filtro escolhido." />;
    }
    return (
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              {["DATA", "HORÁRIO", "ORIGEM", "FILTRO", "ID/ATIVO", "ÚLTIMA PREVENTIVA", "INTERVALO MANUTENÇÃO", "PRÓXIMA", "KM ATUAL", "KM RESTANTES", "SITUAÇÃO", "REGRA APLICADA"].map((label) => <TableHead key={label}>{label}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>
            {logs.data.items.map((log) => {
              const matchedRun = runs.data?.items.find((run) => run.id === log.run_id) ?? activeRun;
              return (
                <TableRow key={log.id}>
                  <TableCell>{formatRunDate(log.run_at)}</TableCell>
                  <TableCell>{formatRunTime(log.run_at)}</TableCell>
                  <TableCell>{logOriginLabel(log, matchedRun)}</TableCell>
                  <TableCell>{log.filter_text || "—"}</TableCell>
                  <TableCell>{log.vehicle_plate}{log.fleet_number ? ` · ${log.fleet_number}` : ""}</TableCell>
                  <TableCell>{formatLast(log.last_done_date, log.last_done_km)}</TableCell>
                  <TableCell>{log.interval_text || "—"}</TableCell>
                  <TableCell>{formatNext(log.next_km, log.next_date)}</TableCell>
                  <TableCell>{formatKm(log.current_km)}</TableCell>
                  <TableCell>{log.remaining_km !== null ? formatKm(log.remaining_km) : formatRemainingDays(log.remaining_days) || "—"}</TableCell>
                  <TableCell><StatusPill status={log.status} /></TableCell>
                  <TableCell>{logRuleText(log)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <label htmlFor="log-exec" className="text-sm font-medium">Execução</label>
          <select id="log-exec" className={`${selectClass} min-w-72`} value={runId} onChange={(event) => setRunId(event.target.value)} disabled={runs.isPending || runs.isError}>
            <option value="">{shownRuns[0] ? `Última execução (${runLabel(shownRuns[0])})` : "Última execução"}</option>
            {shownRuns.map((run) => <option key={run.id} value={run.id}>{runLabel(run)}</option>)}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="log-status" className="text-sm font-medium">Situação da execução</label>
          <select id="log-status" className={`${selectClass} w-40`} value={status} onChange={(event) => { setStatus(event.target.value as RunStatus | ""); setRunId(""); }}>
            {STATUS_FILTERS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </div>
        <Button type="button" variant="outline" onClick={refresh} disabled={logs.isFetching}><RefreshCw aria-hidden="true" />Atualizar logs</Button>
      </div>
      {runs.isError ? <p role="alert" className="text-sm text-destructive">Não foi possível carregar a lista de execuções.</p> : null}
      {runs.data && runs.data.items.length > 0 ? (
        <p className="text-xs text-muted-foreground">
          {runs.data.items.length === 1 ? "1 execução guardada" : `${runs.data.items.length} execuções guardadas`}
          {runs.data.items[0]?.error ? ` · Última com erro: ${runs.data.items[0].error}` : ""}
          {runs.data.items[0] ? ` · Última: ${runOriginLabel(runs.data.items[0])} · ${RUN_STATUS_LABELS[runs.data.items[0].status]}` : ""}
        </p>
      ) : null}
      {table()}
    </div>
  );
}

export function LogsDialog({ calculator, onClose }: { calculator: Calculator | null; onClose(): void }) {
  return (
    <Dialog open={calculator !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-6xl">
        <DialogHeader>
          <DialogTitle>Logs de Execução</DialogTitle>
          <DialogDescription>{calculator ? `Calculador ${calculator.name}` : ""}</DialogDescription>
        </DialogHeader>
        {calculator ? <LogsBody calculator={calculator} /> : null}
      </DialogContent>
    </Dialog>
  );
}
