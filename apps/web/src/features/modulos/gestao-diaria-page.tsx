import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearch } from "@tanstack/react-router";
import { AlertOctagon, BellRing, CheckCircle2, Eye, Unlock, Wrench } from "lucide-react";
import {
  Alert, AlertDescription, AlertTitle, Badge, Button, Card, CardContent, CardDescription,
  CardHeader, CardTitle, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
  EmptyState, KpiTile, Progress, Skeleton, StatusBadge, Table, TableBody, TableCell, TableHead,
  TableHeader, TableRow,
} from "ui";
import { api } from "../../lib/api";
import { bootstrapQueryOptions } from "../../lib/auth";
import { opsApi } from "../../lib/ops-api";
import {
  calendarDate, dateTimeEnd, dateTimeStart, invalidateBusiness, unwrap,
  useBusinessContext, type Nonconformity,
} from "../shared/api";
import { ConfirmDialog } from "../shared/confirm-dialog";
import { friendlyError, UserError } from "../shared/errors";
import { humanizeCode, plural } from "../shared/labels";
import { routeWithSearch } from "../shared/links";
import { notify } from "../shared/notify";
import { ErrorState, formatDate, formatDateTime, FreshnessWarning, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { formatDecimal, formatPercent } from "./module-utils";
import { TOUR } from "../treinamento/tour-ids";
import { invalidateOrders, useOsAccess, useOsDetailRoute } from "./os/os-data";
import { QuadroKanban } from "./quadro/quadro-kanban";
import { OsDetailDialog } from "./os/os-detail";
import { ncNoteHeading, validateNcResolutionNote } from "./os/os-logic";
import { notifyOrderCreated } from "./os/os-notify";
import {
  isNcWorkOrderConflict, NC_WORK_ORDER_CONFLICT_MESSAGE, ncCanCreateWorkOrder,
  ncItemLabel, ncWorkOrderErrorMessage, ncWorkOrderTitle,
} from "../nc/nc-logic";

type NcActionPayload =
  | { nc: Nonconformity; action: "work_order" }
  | { nc: Nonconformity; action: "resolved"; note: string };

type PendingConfirm =
  | { type: "resolve"; nc: Nonconformity }
  | { type: "unblock"; vehicleId: string; plate: string };

export function GestaoDiariaPage() {
  const search = useSearch({ strict: false });
  const queryClient = useQueryClient();
  const { tenantId, timeZone } = useBusinessContext();
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [ncFilter, setNcFilter] = useState<"pending" | "resolved">("pending");
  const [detailNcId, setDetailNcId] = useState<string | undefined>();
  const { canOperate } = useOsAccess();
  const detail = useOsDetailRoute();
  const bootstrapQuery = useQuery(bootstrapQueryOptions(search.tenant));
  const today = calendarDate(new Date(), timeZone);
  const query = useQuery({
    queryKey: ["gestao-diaria", tenantId, search.unit, today],
    queryFn: async () => {
      const period = { from: dateTimeStart(today, timeZone), to: dateTimeEnd(today, timeZone) };
      const [summary, opened, inProgress, resolvedToday, alerts] = await Promise.all([
        unwrap(api.GET("/today", { params: { query: { unit: search.unit } } })),
        unwrap(api.GET("/nonconformities", { params: { query: { ...period, unit_id: search.unit, status: "open", limit: 100 } } })),
        unwrap(api.GET("/nonconformities", { params: { query: { ...period, unit_id: search.unit, status: "in_progress", limit: 100 } } })),
        unwrap(api.GET("/nonconformities", { params: { query: { ...period, unit_id: search.unit, status: "resolved", limit: 100 } } })),
        unwrap(api.GET("/alerts", { params: { query: { unit_id: search.unit, status: "triggered", limit: 50 } } })),
      ]);
      return { summary, opened, inProgress, resolvedToday, alerts };
    },
  });
  const boardsQuery = useQuery({
    queryKey: ["ops-boards", tenantId],
    queryFn: opsApi.listBoards,
  });
  const ncAction = useMutation({
    mutationFn: async (variables: NcActionPayload) => {
      const { nc } = variables;
      if (variables.action === "work_order") {
        const order = await unwrap(api.POST("/nonconformities/{id}/work-order", { params: { path: { id: nc.id } }, body: { title: ncWorkOrderTitle(nc), note: "O.S. aberta pelo quadro da Gestão diária." } }));
        return order.id;
      }
      const noteProblem = validateNcResolutionNote(variables.note);
      if (noteProblem) throw new UserError(noteProblem);
      await unwrap(api.PATCH("/nonconformities/{id}", { params: { path: { id: nc.id } }, body: { status: "resolved", note: variables.note.trim() } }));
      return undefined;
    },
    onSuccess: (orderId, variables) => {
      const label = `${ncItemLabel(variables.nc)} (${variables.nc.vehicle_plate ?? "sem placa"})`;
      if (variables.action === "work_order") notifyOrderCreated(`Ordem de Serviço (O.S.) criada para ${label}. Ela já aparece no quadro.`, orderId ? () => detail.open(orderId) : undefined);
      else notify.success(`Não conformidade resolvida: ${label}.`);
      invalidateBusiness(queryClient);
      invalidateOrders(queryClient);
    },
    onError: (error, variables) => {
      if (variables.action === "work_order" && isNcWorkOrderConflict(error)) {
        invalidateBusiness(queryClient);
        invalidateOrders(queryClient);
        notify.warning(NC_WORK_ORDER_CONFLICT_MESSAGE);
        return;
      }
      notify.errorText(variables.action === "work_order" ? ncWorkOrderErrorMessage(error) : friendlyError(error, { fallback: "Não foi possível concluir a ação." }));
    },
  });
  const unblock = useMutation({
    mutationFn: ({ vehicleId }: { vehicleId: string; plate: string }) => unwrap(api.POST("/vehicles/{id}/unblock", { params: { path: { id: vehicleId } } })),
    onSuccess: (_result, variables) => { notify.success(`Ativo ${variables.plate} liberado para a operação.`); invalidateBusiness(queryClient); },
    onError: (error) => notify.error(error, "Não foi possível liberar o ativo."),
  });
  const renderConfirm = () => {
    const close = (open: boolean) => { if (!open) setPendingConfirm(null); };
    if (pendingConfirm?.type === "resolve") {
      const nc = pendingConfirm.nc;
      const plate = nc.vehicle_plate ?? "o ativo";
      return (
        <ConfirmDialog
          open
          onOpenChange={close}
          variant="reason"
          title={`Resolver a não conformidade de ${plate}?`}
          description={`${ncItemLabel(nc)} será marcada como resolvida. Se o ativo estiver bloqueado por causa dela, ele pode ser liberado.`}
          reasonLabel="Como foi resolvida? *"
          reasonPlaceholder="Descreva o reparo ou a providência realizada"
          confirmLabel="Resolver"
          tone="default"
          pending={ncAction.isPending}
          onConfirm={(reason) => ncAction.mutate({ nc, action: "resolved", note: reason }, { onSettled: () => setPendingConfirm(null) })}
        />
      );
    }
    if (pendingConfirm?.type === "unblock") {
      const { vehicleId, plate } = pendingConfirm;
      return <ConfirmDialog open onOpenChange={close} title={`Liberar o ativo ${plate}?`} description="O bloqueio será retirado e o ativo volta a poder rodar. Confirme que o problema foi resolvido." confirmLabel="Liberar ativo" tone="default" pending={unblock.isPending} onConfirm={() => unblock.mutate({ vehicleId, plate }, { onSettled: () => setPendingConfirm(null) })} />;
    }
    return null;
  };

  if (query.isPending) return <><ModuleHeader slug="gestao-diaria" title="Gestão diária" description="Resumo do dia, quadro de manutenção e fila de não conformidades." /><PageSkeleton cards={4} /></>;
  if (query.error) return <><ModuleHeader slug="gestao-diaria" title="Gestão diária" description="Resumo do dia, quadro de manutenção e fila de não conformidades." /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

  const { summary, opened, inProgress, resolvedToday, alerts } = query.data;
  const data = summary;
  const pendingNcs = [...opened.items, ...inProgress.items].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const resolvedNcs = [...resolvedToday.items].sort((a, b) => (b.resolved_at ?? b.created_at).localeCompare(a.resolved_at ?? a.created_at));
  const visibleNcs = ncFilter === "pending" ? pendingNcs : resolvedNcs;
  const blocked = data.attention.filter((item) => item.vehicle.status === "blocked");
  const cadence = data.summary.expected > 0 ? Math.min(100, (data.summary.checklists_today / data.summary.expected) * 100) : 0;
  const rejectionRate = data.summary.checklists_today > 0 ? (data.summary.rejected_today / data.summary.checklists_today) * 100 : 0;
  const units = (bootstrapQuery.data?.units ?? []).filter((unit) => !search.unit || unit.id === search.unit);
  const selectedUnitName = units.length === 1 ? units[0]?.name : undefined;
  const offenders = (boardsQuery.data?.offenders ?? []).filter((offender) => !selectedUnitName || offender.unit_name === selectedUnitName);

  return <div>
    <ModuleHeader slug="gestao-diaria" title="Gestão diária" description={`Resumo de ${formatDate(today)}, atualizado em ${formatDateTime(data.generated_at)}.`} />
    <FreshnessWarning seconds={data.freshness_s} />
    <section aria-label="Resumo do turno" data-tour={TOUR.gestaoResumo} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTile label="Cadência do turno" value={formatPercent(cadence)} intent="neutral" href={routeWithSearch("/checklists", search, { period: "today", from: undefined, to: undefined })} />
      <KpiTile label="Não conformidades abertas hoje" value={opened.items.length} intent={opened.items.length > 0 ? "fail" : "ok"} href={routeWithSearch("/nao-conformidades", search, { status: "open", period: "today", from: undefined, to: undefined })} />
      <KpiTile label="O.S. em andamento" value={inProgress.items.length} intent={inProgress.items.length > 0 ? "warn" : "ok"} href={routeWithSearch("/nao-conformidades", search, { status: "in_progress", period: "today", from: undefined, to: undefined })} />
      <KpiTile label="Reprovação no dia" value={formatPercent(rejectionRate)} intent="neutral" href={routeWithSearch("/checklists", search, { result: "rejected", period: "today", from: undefined, to: undefined })} />
    </section>

    <QuadroKanban />

    <Card className="mt-6">
      <CardHeader><CardTitle>Ativos com mais não conformidades</CardTitle><CardDescription>Ativos com mais não conformidades registradas e problemas repetidos, com o atraso médio e o tempo médio de reparo.</CardDescription></CardHeader>
      <CardContent>{offenders.length === 0 ? <EmptyState icon={CheckCircle2} title="Nenhum ativo com não conformidades" description="Nenhum ativo tem não conformidade registrada neste recorte." /> : <Table><TableHeader><TableRow><TableHead>Ativo</TableHead><TableHead>Filial</TableHead><TableHead>Categoria</TableHead><TableHead>Não conformidades do ativo</TableHead><TableHead>Atraso médio</TableHead><TableHead>Tempo médio de reparo</TableHead><TableHead>Problemas repetidos</TableHead></TableRow></TableHeader><TableBody>{[...offenders].sort((a, b) => b.nonconformity_count - a.nonconformity_count || b.recurrent_count - a.recurrent_count).map((offender) => <TableRow key={`${offender.subject_id}-${offender.category}`}><TableCell className="font-medium">{offender.subject_label}</TableCell><TableCell>{offender.unit_name}</TableCell><TableCell><Badge variant="outline">{offender.category}</Badge></TableCell><TableCell><Badge variant={offender.nonconformity_count > 0 ? "destructive" : "secondary"}>{offender.nonconformity_count}</Badge></TableCell><TableCell className="font-mono tabular-nums">{formatDecimal(offender.avg_delay_hours, 1)} h</TableCell><TableCell className="font-mono tabular-nums">{formatDecimal(offender.mttr_hours, 1)} h</TableCell><TableCell className="font-mono tabular-nums">{offender.recurrent_count}</TableCell></TableRow>)}</TableBody></Table>}</CardContent>
    </Card>

    <div className="mt-6 grid items-start gap-6 xl:grid-cols-[1.5fr_1fr]">
      <Card>
        <CardHeader><CardTitle>Resumo do turno por filial</CardTitle><CardDescription>Checklists recentes, não conformidades do dia e alertas por filial.</CardDescription></CardHeader>
        <CardContent>{units.length === 0 ? <EmptyState title="Nenhuma filial no recorte" description="Escolha outra filial no filtro do topo para ver o resumo do turno." /> : <Table><TableHeader><TableRow><TableHead>Filial</TableHead><TableHead>Checklists recentes</TableHead><TableHead>Não conformidades abertas</TableHead><TableHead>O.S. em andamento</TableHead><TableHead>Alertas</TableHead></TableRow></TableHeader><TableBody>{units.map((unit) => {
          const recent = data.recent_checklists.filter((item) => item.unit_name === unit.name).length;
          const openCount = opened.items.filter((item) => item.unit_id === unit.id).length;
          const progressCount = inProgress.items.filter((item) => item.unit_id === unit.id).length;
          const alertCount = alerts.items.filter((item) => item.unit_id === unit.id).length;
          return <TableRow key={unit.id}><TableCell><Link to="/modulos/gestao-diaria" search={(previous) => ({ ...previous, unit: unit.id })} className="font-medium hover:underline">{unit.name}</Link><span className="block text-xs text-muted-foreground">{unit.code}</span></TableCell><TableCell className="font-mono tabular-nums">{recent}</TableCell><TableCell className="font-mono tabular-nums">{openCount}</TableCell><TableCell className="font-mono tabular-nums">{progressCount}</TableCell><TableCell>{alertCount > 0 ? <Badge variant="destructive">{alertCount}</Badge> : <Badge variant="secondary">Sem alertas</Badge>}</TableCell></TableRow>;
        })}</TableBody></Table>}</CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Metas do turno</CardTitle><CardDescription>Quantos checklists já foram feitos em relação ao previsto para a frota ativa.</CardDescription></CardHeader>
        <CardContent className="space-y-5">
          <div><div className="mb-2 flex items-center justify-between gap-3 text-sm"><span>Checklists realizados</span><strong className="font-mono tabular-nums">{data.summary.checklists_today} de {data.summary.expected}</strong></div><Progress value={cadence} aria-label={`Cadência realizada: ${formatPercent(cadence)}`} /></div>
          <dl className="grid grid-cols-2 gap-4 text-sm"><div><dt className="text-muted-foreground">Restantes no turno</dt><dd className="mt-1 font-mono tabular-nums">{Math.max(0, data.summary.expected - data.summary.checklists_today)}</dd></div><div><dt className="text-muted-foreground">Ativos sem checklist no prazo</dt><dd className="mt-1 font-mono text-status-warn tabular-nums">{data.summary.vehicles_overdue}</dd></div><div><dt className="text-muted-foreground">Não conformidades críticas abertas</dt><dd className="mt-1 font-mono text-status-fail tabular-nums">{data.summary.critical_nc_open}</dd></div></dl>
        </CardContent>
      </Card>
    </div>

    <div className="mt-6 grid items-start gap-6 xl:grid-cols-[1.5fr_1fr]">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2"><Wrench className="size-5" aria-hidden="true" />Não conformidades e O.S.</CardTitle>
              <CardDescription className="mt-1.5">Ocorrências abertas no dia, com criação de O.S., resolução com registro do reparo e consulta do detalhe sem sair desta tela.</CardDescription>
            </div>
            <div role="group" aria-label="Situação das não conformidades" className="flex gap-1">
              <Button size="sm" variant={ncFilter === "pending" ? "secondary" : "outline"} aria-pressed={ncFilter === "pending"} onClick={() => setNcFilter("pending")}>
                Pendentes ({pendingNcs.length})
              </Button>
              <Button size="sm" variant={ncFilter === "resolved" ? "secondary" : "outline"} aria-pressed={ncFilter === "resolved"} onClick={() => setNcFilter("resolved")}>
                Resolvidas hoje ({resolvedNcs.length})
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {visibleNcs.length === 0 ? (
            <EmptyState
              icon={CheckCircle2}
              title={ncFilter === "pending" ? "Nenhuma não conformidade aberta hoje" : "Nenhuma não conformidade resolvida hoje"}
              description={
                ncFilter === "pending"
                  ? "Nada pendente neste recorte. Veja os checklists de hoje para conferir o andamento do turno."
                  : "As não conformidades de hoje marcadas como resolvidas aparecem aqui com o texto de como foram resolvidas."
              }
              action={<Button variant="outline" asChild><Link to="/checklists" search={{ period: "today" }}>Ver checklists de hoje</Link></Button>}
            />
          ) : (
            <ul className="divide-y">
              {visibleNcs.map((nc) => {
                const noteText = nc.note?.trim();
                const isPendingNc = nc.status === "open" || nc.status === "in_progress";
                return (
                  <li key={nc.id} className="py-4 first:pt-0 last:pb-0">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <strong className="font-mono tabular-nums">{nc.vehicle_plate ?? nc.vehicle_id}</strong>
                          <StatusBadge status={nc.severity} />
                          <StatusBadge status={nc.status} />
                        </div>
                        <Link to="/checklists/$id" params={{ id: nc.checklist_id }} className="mt-2 inline-block font-medium hover:underline">{ncItemLabel(nc)}</Link>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {nc.unit_name ?? "Filial não identificada"} · {nc.nc_category_code ? humanizeCode(nc.nc_category_code) : "Sem categoria"} · {formatDateTime(nc.created_at)}
                        </p>
                        {noteText ? (
                          <p className="mt-1.5 whitespace-pre-wrap text-sm">
                            <strong>{ncNoteHeading(nc.status)}:</strong> {noteText}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 flex-wrap gap-2">
                        <Button size="sm" variant="ghost" onClick={() => setDetailNcId(nc.id)}>
                          <Eye aria-hidden="true" />Ver detalhe
                        </Button>
                        {canOperate && isPendingNc && ncCanCreateWorkOrder(nc) ? (
                          <Button size="sm" disabled={ncAction.isPending} onClick={() => ncAction.mutate({ nc, action: "work_order" })}>
                            <Wrench aria-hidden="true" />Criar O.S.
                          </Button>
                        ) : null}
                        {canOperate && isPendingNc ? (
                          <Button size="sm" variant="outline" disabled={ncAction.isPending} onClick={() => setPendingConfirm({ type: "resolve", nc })}>
                            <CheckCircle2 aria-hidden="true" />Resolver não conformidade
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><AlertOctagon className="size-5 text-status-critical" aria-hidden="true" />Bloqueados no pátio</CardTitle><CardDescription>{plural(data.summary.vehicles_blocked, "ativo bloqueado", "ativos bloqueados")} no recorte.</CardDescription></CardHeader>
        <CardContent>{blocked.length === 0 ? <EmptyState icon={CheckCircle2} title="Pátio sem bloqueios" description="Nenhum ativo bloqueado aguarda liberação neste momento." action={<Button variant="outline" asChild><Link to="/veiculos" search={{ status: "active" }}>Ver ativos</Link></Button>} /> : <ul className="space-y-4">{blocked.map((item) => <li key={item.vehicle.id} className="rounded-lg border p-3"><div className="flex items-center justify-between gap-2"><Link to="/veiculos/$id" params={{ id: item.vehicle.id }} className="font-mono font-semibold hover:underline">{item.vehicle.plate}</Link><StatusBadge status="blocked" /></div><p className="my-3 text-sm text-muted-foreground">{item.reason}</p>{canOperate ? <Button size="sm" variant="outline" className="w-full" disabled={unblock.isPending} onClick={() => setPendingConfirm({ type: "unblock", vehicleId: item.vehicle.id, plate: item.vehicle.plate })}><Unlock aria-hidden="true" />Liberar ativo</Button> : null}</li>)}</ul>}</CardContent>
      </Card>
    </div>

    <Card className="mt-6">
      <CardHeader><CardTitle className="flex items-center gap-2"><BellRing className="size-5" aria-hidden="true" />Alertas que afetam o turno</CardTitle><CardDescription>Alertas disparados que ainda ninguém viu.</CardDescription></CardHeader>
      <CardContent>{alerts.items.length === 0 ? <EmptyState title="Nenhum alerta pendente" description="Nenhum alerta aguarda tratamento. Veja a lista completa na tela de alertas." action={<Button variant="outline" asChild><Link to="/alertas">Abrir alertas</Link></Button>} /> : <ul className="divide-y">{alerts.items.slice(0, 8).map((alert) => <li key={alert.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"><div><div className="flex flex-wrap items-center gap-2"><StatusBadge status={alert.severity} /><strong className="text-sm">{alert.rule_name ?? "Alerta operacional"}</strong></div><p className="mt-1 text-sm text-muted-foreground">{alert.subject_label ?? alert.subject_id} · observado {alert.explanation.observed ?? "--"} · média normal {alert.explanation.baseline ?? "--"}</p></div><Button size="sm" variant="ghost" asChild><Link to="/alertas" search={{ status: "triggered" }}>Tratar alerta</Link></Button></li>)}</ul>}</CardContent>
    </Card>
    {renderConfirm()}
    <NcDetailDialog ncId={detailNcId} onClose={() => setDetailNcId(undefined)} onOpenOrder={detail.open} />
    <OsDetailDialog osId={detail.osId} onClose={detail.close} onOpenOrder={detail.open} />
    {(ncAction.error && !isNcWorkOrderConflict(ncAction.error)) || unblock.error ? <Alert variant="destructive" className="mt-4"><AlertTitle>Ação não concluída</AlertTitle><AlertDescription>{friendlyError((ncAction.error && !isNcWorkOrderConflict(ncAction.error) ? ncAction.error : undefined) ?? unblock.error)}</AlertDescription></Alert> : null}
  </div>;
}

function NcDetailDialog({ ncId, onClose, onOpenOrder }: { ncId: string | undefined; onClose(): void; onOpenOrder(orderId: string): void }) {
  const { tenantId } = useBusinessContext();
  const ncQuery = useQuery({
    queryKey: ["nonconformity", tenantId, ncId],
    enabled: Boolean(ncId),
    queryFn: () => unwrap(api.GET("/nonconformities/{id}", { params: { path: { id: ncId ?? "" } } })),
  });
  const nc = ncQuery.data;
  const savedNote = nc?.note?.trim();

  return (
    <Dialog open={Boolean(ncId)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{nc ? `Não conformidade · ${nc.vehicle_plate ?? nc.vehicle_id}` : "Detalhe da não conformidade"}</DialogTitle>
          <DialogDescription>{nc ? ncItemLabel(nc) : "Dados, situação e nota da não conformidade."}</DialogDescription>
        </DialogHeader>
        {ncQuery.isPending ? (
          <div className="space-y-2" role="status" aria-label="Carregando não conformidade">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        ) : null}
        {ncQuery.error ? <ErrorState title="Não foi possível abrir a não conformidade." error={ncQuery.error} onRetry={() => void ncQuery.refetch()} /> : null}
        {nc ? (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={nc.severity} />
              <StatusBadge status={nc.status} />
              <Badge variant="outline">{nc.nc_category_code ? humanizeCode(nc.nc_category_code) : "Sem categoria"}</Badge>
            </div>
            <dl className="grid grid-cols-2 gap-3 rounded-lg border bg-muted/20 p-3">
              <div>
                <dt className="text-xs font-semibold text-muted-foreground">ATIVO</dt>
                <dd className="mt-1 font-mono font-semibold">{nc.vehicle_plate ?? nc.vehicle_id}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-muted-foreground">FILIAL</dt>
                <dd className="mt-1">{nc.unit_name ?? "Filial não identificada"}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-muted-foreground">ABERTA EM</dt>
                <dd className="mt-1">{formatDateTime(nc.created_at)}</dd>
              </div>
              {nc.resolved_at ? (
                <div>
                  <dt className="text-xs font-semibold text-muted-foreground">ATUALIZADA EM</dt>
                  <dd className="mt-1">{formatDateTime(nc.resolved_at)}</dd>
                </div>
              ) : null}
            </dl>
            <div className="rounded-lg border p-3">
              <h4 className="text-xs font-semibold tracking-wide text-muted-foreground">{ncNoteHeading(nc.status).toUpperCase()}</h4>
              <p className="mt-1.5 whitespace-pre-wrap">{savedNote || "Sem nota registrada."}</p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <Button variant="link" className="h-auto px-0" asChild>
                <Link to="/checklists/$id" params={{ id: nc.checklist_id }} onClick={onClose}>Ver respostas do checklist</Link>
              </Button>
              {nc.work_order_id ? (
                <Button size="sm" variant="outline" onClick={() => { const woId = nc.work_order_id; onClose(); if (woId) onOpenOrder(woId); }}>
                  Abrir O.S. vinculada
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
