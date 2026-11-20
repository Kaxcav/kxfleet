/** Aba "Histórico de atividades": tabela paginada e painel "Ver atividade". */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Badge, Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Skeleton,
} from "ui";
import { robotsApi, type Robot, type RobotActivity } from "../../../lib/ops/robots-api";
import { ErrorState, formatDateTime } from "../../shared/states";
import { SelectField } from "./robot-fields";
import {
  STATUS_CODES, branchLabel, historyQuery, pageInfo, statusLabel, stepStatusLabel, HISTORY_PAGE_SIZE,
} from "./robots-logic";

export const activitiesKey = ["ops", "robots", "activities"] as const;

function statusVariant(status: string): "secondary" | "outline" | "destructive" {
  return status === "attention" ? "destructive" : status === "executed" || status === "done" ? "secondary" : "outline";
}

export function RobotHistory({ robots, robotId, onRobotIdChange }: { robots: Robot[]; robotId: string; onRobotIdChange(id: string): void }) {
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const query = historyQuery({ robotId, status, page });
  const result = useQuery({ queryKey: [...activitiesKey, query], queryFn: () => robotsApi.activities(query) });
  const total = result.data?.total ?? 0;
  const info = pageInfo(total, page);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:max-w-2xl">
        <SelectField label="Robô" value={robotId} onChange={(v) => { onRobotIdChange(v); setPage(0); }} placeholder="Todos os robôs"
          options={robots.map((r) => ({ value: r.id, label: r.name }))} />
        <SelectField label="Situação" value={status} onChange={(v) => { setStatus(v); setPage(0); }} placeholder="Todas"
          options={STATUS_CODES.map((value) => ({ value, label: statusLabel(value) }))} />
      </div>

      {result.isPending ? <div role="status" aria-label="Carregando histórico" className="space-y-2"><Skeleton className="h-8 w-full" /><Skeleton className="h-8 w-full" /><Skeleton className="h-8 w-full" /></div> : null}
      {result.isError ? <ErrorState error={result.error} onRetry={() => void result.refetch()} title="Não foi possível carregar o histórico" /> : null}
      {result.data && result.data.items.length === 0 ? (
        <div className="rounded-lg border border-dashed p-8 text-center">
          <p className="text-sm font-medium">Nenhuma atividade encontrada</p>
          <p className="mt-1 text-sm text-muted-foreground">{robotId || status ? "Tente outros filtros." : "Quando um robô rodar, o que ele fez aparece aqui."}</p>
        </div>
      ) : null}
      {result.data && result.data.items.length > 0 ? (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>ID</TableHead><TableHead>Título</TableHead><TableHead>Gatilho</TableHead><TableHead>Etapas</TableHead>
                <TableHead>Situações</TableHead><TableHead>Data de execução</TableHead><TableHead>Resposta</TableHead><TableHead className="sticky right-0 z-10 bg-background shadow-[-1px_0_0_0_var(--border)]"><span className="sr-only">Ações</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.data.items.map((a: RobotActivity) => (
                <TableRow key={a.id} className="group">
                  <TableCell>{a.seq}</TableCell>
                  <TableCell className="font-medium"><span className="block max-w-48 truncate md:max-w-64" title={a.title}>{a.title}</span></TableCell>
                  <TableCell>{a.trigger_label}</TableCell>
                  <TableCell>{a.steps_total}</TableCell>
                  <TableCell><Badge variant={statusVariant(a.status)}>{a.status_label || statusLabel(a.status)}</Badge></TableCell>
                  <TableCell>{formatDateTime(a.executed_at)}</TableCell>
                  <TableCell><span className="block max-w-48 truncate md:max-w-xs" title={a.response}>{a.response || "-"}</span></TableCell>
                  <TableCell className="sticky right-0 z-10 bg-background shadow-[-1px_0_0_0_var(--border)] group-hover:bg-muted"><Button size="sm" variant="outline" onClick={() => setOpenId(a.id)} aria-label={`Ver atividade ${a.seq}`}>Ver atividade</Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span aria-live="polite">{info.from} a {info.to} de {total}</span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={!info.hasPrev} onClick={() => setPage((p) => p - 1)}>Anterior</Button>
              <Button size="sm" variant="outline" disabled={!info.hasNext} onClick={() => setPage((p) => p + 1)}>Próxima</Button>
            </div>
          </div>
          <p className="sr-only">{HISTORY_PAGE_SIZE} atividades por página.</p>
        </>
      ) : null}
      {openId ? <ActivityDialog id={openId} onClose={() => setOpenId(null)} /> : null}
    </div>
  );
}

function ActivityDialog({ id, onClose }: { id: string; onClose(): void }) {
  const q = useQuery({ queryKey: [...activitiesKey, "one", id], queryFn: () => robotsApi.activity(id) });
  const a = q.data;
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{a ? `Atividade ${a.seq}: ${a.title}` : "Atividade"}</DialogTitle>
          <DialogDescription>O que o robô fez nesta execução, passo a passo.</DialogDescription>
        </DialogHeader>
        {q.isPending ? <div role="status" aria-label="Carregando atividade"><Skeleton className="h-24 w-full" /></div> : null}
        {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Não foi possível carregar a atividade" /> : null}
        {a ? (
          <div className="space-y-4 text-sm">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
              <div><dt className="text-muted-foreground">Situação</dt><dd>{a.status_label || statusLabel(a.status)}</dd></div>
              <div><dt className="text-muted-foreground">Início</dt><dd>{a.started_at ? formatDateTime(a.started_at) : "-"}</dd></div>
              <div><dt className="text-muted-foreground">Final</dt><dd>{a.finished_at ? formatDateTime(a.finished_at) : "-"}</dd></div>
            </dl>
            {a.response ? <p><span className="text-muted-foreground">Resposta: </span>{a.response}</p> : null}
            {(a.steps ?? []).length === 0 ? <p className="text-muted-foreground">Esta atividade não tem passos registrados.</p> : (
              <ol className="space-y-2">
                {(a.steps ?? []).map((s) => (
                  <li key={`${s.index}-${s.node_key}`} className="rounded-md border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{s.index + 1}. {s.label}{branchLabel(s.branch) ? ` (caminho ${branchLabel(s.branch)})` : ""}</span>
                      <Badge variant={s.status === "failed" ? "destructive" : s.status === "ok" ? "secondary" : "outline"}>{stepStatusLabel(s.status)}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {s.started_at ? `Início ${formatDateTime(s.started_at)}` : "Sem início"}{s.finished_at ? ` · Final ${formatDateTime(s.finished_at)}` : ""}
                    </p>
                    {s.response ? <p className="mt-1">{s.response}</p> : null}
                  </li>
                ))}
              </ol>
            )}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
