import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearch } from "@tanstack/react-router";
import { AlertOctagon, ArrowRight, BellRing, CheckCircle2, Clock3, Columns3, MessageSquare, Settings2, Unlock, Wrench } from "lucide-react";
import {
  Alert, AlertDescription, AlertTitle, Badge, Button, Card, CardContent, CardDescription,
  CardHeader, CardTitle, EmptyState, KpiTile, Label, Progress, Select, SelectContent,
  SelectItem, SelectTrigger, SelectValue, StatusBadge, Table, TableBody, TableCell, TableHead,
  TableHeader, TableRow,
} from "ui";
import { api } from "../../lib/api";
import { bootstrapQueryOptions } from "../../lib/auth";
import { opsApi, type KanbanCard } from "../../lib/ops-api";
import {
  calendarDate, dateTimeEnd, dateTimeStart, invalidateBusiness, unwrap,
  useBusinessContext, type Nonconformity,
} from "../shared/api";
import { ConfirmDialog } from "../shared/confirm-dialog";
import { friendlyError } from "../shared/errors";
import { humanizeCode, plural } from "../shared/labels";
import { routeWithSearch } from "../shared/links";
import { notify } from "../shared/notify";
import { ErrorState, formatDate, formatDateTime, FreshnessWarning, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { averageHoursInStage, formatDecimal, formatPercent, STAGE_TITLES, stageCapacityLabel } from "./module-utils";
import { TOUR } from "../treinamento/tour-ids";
import { invalidateOrders, useOsAccess, useOsDetailRoute } from "./os/os-data";
import { OsCardSummary } from "./os/os-card";
import { OsDetailDialog } from "./os/os-detail";
import { StepSettingsDialog } from "./os/os-step-settings";
import { cardCanMove, formatMinutes, workOrderFromNcErrorMessage } from "./os/os-logic";
import { notifyOrderCreated } from "./os/os-notify";

type NcAction = "work_order" | "resolved";
interface CardMutation { boardId: string; cardId: string }
interface MoveCardMutation extends CardMutation { columnId: string }
interface CommentMutation extends CardMutation { body: string }

type PendingConfirm =
  | { type: "resolve"; nc: Nonconformity }
  | { type: "unblock"; vehicleId: string; plate: string }
  | { type: "move"; boardId: string; cardId: string; columnId: string; plate: string; columnTitle: string };

export function GestaoDiariaPage() {
  const search = useSearch({ strict: false });
  const queryClient = useQueryClient();
  const { tenantId, timeZone } = useBusinessContext();
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { canOperate, isAdmin } = useOsAccess();
  const detail = useOsDetailRoute();
  const bootstrapQuery = useQuery(bootstrapQueryOptions(search.tenant));
  const today = calendarDate(new Date(), timeZone);
  const boardsQueryKey = ["ops-boards", tenantId] as const;
  const query = useQuery({
    queryKey: ["gestao-diaria", tenantId, search.unit, today],
    queryFn: async () => {
      const period = { from: dateTimeStart(today, timeZone), to: dateTimeEnd(today, timeZone) };
      const [summary, opened, inProgress, alerts] = await Promise.all([
        unwrap(api.GET("/today", { params: { query: { unit: search.unit } } })),
        unwrap(api.GET("/nonconformities", { params: { query: { ...period, unit_id: search.unit, status: "open", limit: 100 } } })),
        unwrap(api.GET("/nonconformities", { params: { query: { ...period, unit_id: search.unit, status: "in_progress", limit: 100 } } })),
        unwrap(api.GET("/alerts", { params: { query: { unit_id: search.unit, status: "triggered", limit: 50 } } })),
      ]);
      return { summary, opened, inProgress, alerts };
    },
  });
  const boardsQuery = useQuery({
    queryKey: boardsQueryKey,
    queryFn: opsApi.listBoards,
  });
  const ncAction = useMutation({
    mutationFn: async ({ nc, action }: { nc: Nonconformity; action: NcAction }) => {
      if (action === "work_order") {
        const order = await unwrap(api.POST("/nonconformities/{id}/work-order", { params: { path: { id: nc.id } }, body: { title: `Correção de ${humanizeCode(nc.item_code).toLowerCase()} — ${nc.vehicle_plate ?? nc.vehicle_id}`, note: "O.S. aberta pelo quadro da Gestão diária." } }));
        return order.id;
      }
      await unwrap(api.PATCH("/nonconformities/{id}", { params: { path: { id: nc.id } }, body: { status: "resolved", note: "Não conformidade resolvida pelo quadro da Gestão diária." } }));
      return undefined;
    },
    onSuccess: (orderId, variables) => {
      const label = `${humanizeCode(variables.nc.item_code)} (${variables.nc.vehicle_plate ?? "sem placa"})`;
      if (variables.action === "work_order") notifyOrderCreated(`Ordem de Serviço (O.S.) criada para ${label}. Ela já aparece no quadro.`, orderId ? () => detail.open(orderId) : undefined);
      else notify.success(`Não conformidade resolvida: ${label}.`);
      invalidateBusiness(queryClient);
      invalidateOrders(queryClient);
    },
    onError: (error, variables) => notify.errorText(variables.action === "work_order" ? workOrderFromNcErrorMessage(error) : friendlyError(error, { fallback: "Não foi possível concluir a ação." })),
  });
  const unblock = useMutation({
    mutationFn: ({ vehicleId }: { vehicleId: string; plate: string }) => unwrap(api.POST("/vehicles/{id}/unblock", { params: { path: { id: vehicleId } } })),
    onSuccess: (_result, variables) => { notify.success(`Ativo ${variables.plate} liberado para a operação.`); invalidateBusiness(queryClient); },
    onError: (error) => notify.error(error, "Não foi possível liberar o ativo."),
  });
  const moveCard = useMutation({
    mutationFn: ({ boardId, cardId, columnId }: MoveCardMutation) => opsApi.moveCard(boardId, cardId, columnId),
    onSuccess: (card) => {
      const columns = [...(boardsQuery.data?.items.find((board) => board.id === card.board_id)?.columns ?? [])].sort((a, b) => a.position - b.position);
      const index = columns.findIndex((item) => item.id === card.column_id);
      notify.success(`Cartão ${card.vehicle_plate} movido para ${STAGE_TITLES[index] ?? columns[index]?.title ?? "a nova etapa"}.`);
    },
    onError: (error) => notify.error(error, "Não foi possível mover o cartão."),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: boardsQueryKey }),
  });
  const addComment = useMutation({
    mutationFn: ({ boardId, cardId, body }: CommentMutation) => opsApi.addCardComment(boardId, cardId, body),
    onSuccess: (_comment, variables) => {
      setCommentDrafts((current) => ({ ...current, [variables.cardId]: "" }));
      notify.success("Comentário adicionado ao cartão.");
    },
    onError: (error) => notify.error(error, "Não foi possível adicionar o comentário."),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: boardsQueryKey }),
  });

  const submitComment = (event: FormEvent<HTMLFormElement>, boardId: string, card: KanbanCard) => {
    event.preventDefault();
    const body = (commentDrafts[card.id] ?? "").trim();
    if (!body) {
      notify.errorText("Escreva um comentário antes de enviar.");
      return;
    }
    addComment.mutate({ boardId, cardId: card.id, body });
  };

  const requestMove = (boardId: string, card: KanbanCard, columns: { id: string; title: string }[], columnId: string) => {
    const target = columns.find((item) => item.id === columnId);
    if (!target) return;
    // A última etapa libera o ativo: pede confirmação antes de mover.
    if (columns[columns.length - 1]?.id === columnId) {
      setPendingConfirm({ type: "move", boardId, cardId: card.id, columnId, plate: card.vehicle_plate, columnTitle: target.title });
      return;
    }
    moveCard.mutate({ boardId, cardId: card.id, columnId });
  };

  const renderConfirm = () => {
    const close = (open: boolean) => { if (!open) setPendingConfirm(null); };
    if (pendingConfirm?.type === "resolve") {
      const nc = pendingConfirm.nc;
      const plate = nc.vehicle_plate ?? "o ativo";
      return <ConfirmDialog open onOpenChange={close} title={`Resolver a não conformidade de ${plate}?`} description={`${humanizeCode(nc.item_code)} será marcada como resolvida. Se o ativo estiver bloqueado por causa dela, ele pode ser liberado.`} confirmLabel="Resolver" tone="default" pending={ncAction.isPending} onConfirm={() => ncAction.mutate({ nc, action: "resolved" }, { onSettled: () => setPendingConfirm(null) })} />;
    }
    if (pendingConfirm?.type === "unblock") {
      const { vehicleId, plate } = pendingConfirm;
      return <ConfirmDialog open onOpenChange={close} title={`Liberar o ativo ${plate}?`} description="O bloqueio será retirado e o ativo volta a poder rodar. Confirme que o problema foi resolvido." confirmLabel="Liberar ativo" tone="default" pending={unblock.isPending} onConfirm={() => unblock.mutate({ vehicleId, plate }, { onSettled: () => setPendingConfirm(null) })} />;
    }
    if (pendingConfirm?.type === "move") {
      const { boardId, cardId, columnId, plate, columnTitle } = pendingConfirm;
      return <ConfirmDialog open onOpenChange={close} title={`Mover ${plate} para ${columnTitle}?`} description="Esta é a última etapa do quadro. Confirme que o ativo passou nos testes e está pronto." confirmLabel={`Mover para ${columnTitle}`} tone="default" pending={moveCard.isPending} onConfirm={() => moveCard.mutate({ boardId, cardId, columnId }, { onSettled: () => setPendingConfirm(null) })} />;
    }
    return null;
  };

  if (query.isPending) return <><ModuleHeader slug="gestao-diaria" title="Gestão diária" description="Resumo do dia, quadro de manutenção e fila de não conformidades." /><PageSkeleton cards={4} /></>;
  if (query.error) return <><ModuleHeader slug="gestao-diaria" title="Gestão diária" description="Resumo do dia, quadro de manutenção e fila de não conformidades." /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

  const { summary, opened, inProgress, alerts } = query.data;
  const data = summary;
  const ncs = [...opened.items, ...inProgress.items].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const blocked = data.attention.filter((item) => item.vehicle.status === "blocked");
  const cadence = data.summary.expected > 0 ? Math.min(100, (data.summary.checklists_today / data.summary.expected) * 100) : 0;
  const rejectionRate = data.summary.checklists_today > 0 ? (data.summary.rejected_today / data.summary.checklists_today) * 100 : 0;
  const units = (bootstrapQuery.data?.units ?? []).filter((unit) => !search.unit || unit.id === search.unit);
  const selectedUnitName = units.length === 1 ? units[0]?.name : undefined;
  const boards = (boardsQuery.data?.items ?? []).map((board) => ({
    ...board,
    cards: board.cards.filter((card) => !search.unit || card.unit_id === search.unit),
  }));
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

    <Card className="mt-6">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2"><Columns3 className="size-5" aria-hidden="true" />Quadro de manutenção</CardTitle>
            <CardDescription className="mt-1.5">Cada cartão é uma O.S. ou uma não conformidade que ainda espera O.S. Quando a empresa define a meta de tempo e as vagas de uma etapa, elas aparecem no alto da coluna.</CardDescription>
          </div>
          {isAdmin ? <Button variant="outline" onClick={() => setSettingsOpen(true)}><Settings2 aria-hidden="true" />Configurar metas das etapas</Button> : null}
        </div>
      </CardHeader>
      <CardContent>
        {boardsQuery.isPending ? <div className="rounded-lg border p-6 text-sm text-muted-foreground" role="status">Carregando o quadro...</div> : null}
        {boardsQuery.error ? <Alert variant="destructive"><AlertTitle>Não foi possível carregar o quadro</AlertTitle><AlertDescription>{friendlyError(boardsQuery.error)} <Button variant="link" onClick={() => void boardsQuery.refetch()}>Tentar novamente</Button></AlertDescription></Alert> : null}
        {!boardsQuery.isPending && !boardsQuery.error && boards.length === 0 ? <EmptyState title="Nenhum quadro de manutenção" description="Sua empresa ainda não tem um quadro configurado. Peça a um administrador para criar o quadro." /> : null}
        <div className="space-y-6">
          {boards.map((board) => {
            const columns = [...board.columns].sort((a, b) => a.position - b.position).map((column, index) => ({ ...column, title: STAGE_TITLES[index] ?? column.title }));
            return <section key={board.id} aria-label={board.name}>
              <div className="mb-4"><h3 className="font-medium">{board.name}</h3></div>
              <div className="flex items-stretch gap-4 overflow-x-auto pb-3">
                {columns.map((column, columnIndex) => {
                  const cards = board.cards.filter((card) => card.column_id === column.id);
                  const nextColumn = columns[columnIndex + 1];
                  const wipExceeded = column.wip_limit !== null && cards.length > column.wip_limit;
                  const averageHours = averageHoursInStage(cards.map((card) => card.entered_stage_at), new Date());
                  const overdueCount = cards.filter((card) => card.sla_breached).length;
                  return <div key={column.id} className="w-80 shrink-0 rounded-lg border bg-muted/20 p-3">
                    <div className="mb-3 space-y-2">
                      <div className="flex items-start justify-between gap-2"><h4 className="text-sm font-semibold leading-5">{column.title}</h4><Badge variant={wipExceeded ? "destructive" : "secondary"}>{stageCapacityLabel(cards.length, column.wip_limit ?? undefined)}</Badge></div>
                      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground"><span className="inline-flex items-center gap-1"><Clock3 className="size-3.5" aria-hidden="true" />{column.sla_minutes !== null ? `Meta: ${formatMinutes(column.sla_minutes)} / ` : ""}Atual: {averageHours === undefined ? "--" : `${formatDecimal(averageHours, 1)} h`}</span>{wipExceeded ? <span className="font-medium text-status-fail">Etapa cheia</span> : null}</div>
                      <p className={`text-xs ${overdueCount > 0 ? "font-medium text-status-fail" : "text-muted-foreground"}`}>Cartões fora do prazo: {overdueCount}</p>
                    </div>
                    <div className="space-y-3">
                      {cards.length === 0 ? <p className="rounded-md border border-dashed p-4 text-center text-xs text-muted-foreground">Nenhum cartão nesta etapa.</p> : null}
                      {cards.map((card) => <article key={card.id} className="rounded-lg border bg-card p-3 shadow-sm">
                        <OsCardSummary card={card} onDetail={detail.open} />

                        {cardCanMove(card, canOperate) ? <div className="mt-4 border-t pt-3">
                          <Label htmlFor={`move-${card.id}`}>Mover para outra etapa</Label>
                          <Select value={card.column_id} disabled={moveCard.isPending} onValueChange={(columnId) => { if (columnId !== card.column_id) requestMove(board.id, card, columns, columnId); }}>
                            <SelectTrigger id={`move-${card.id}`} className="mt-2 w-full"><SelectValue /></SelectTrigger>
                            <SelectContent>{columns.map((target) => <SelectItem key={target.id} value={target.id}>{target.title}</SelectItem>)}</SelectContent>
                          </Select>
                          {nextColumn ? <Button size="sm" variant="outline" className="mt-2 w-full" disabled={moveCard.isPending} onClick={() => requestMove(board.id, card, columns, nextColumn.id)}>Avançar para {nextColumn.title}<ArrowRight aria-hidden="true" /></Button> : <Badge className="mt-2 w-full justify-center" variant="secondary">Última etapa</Badge>}
                        </div> : null}

                        {card.comments.length > 0 || canOperate ? <div className="mt-4 border-t pt-3">
                          <h6 className="flex items-center gap-1 text-xs font-semibold"><MessageSquare className="size-3.5" aria-hidden="true" />Comentários ({card.comments.length})</h6>
                          <ul className="mt-2 space-y-2">{card.comments.map((comment) => <li key={comment.id} className="rounded-md bg-muted/50 p-2 text-xs"><div className="flex items-center justify-between gap-2"><strong>{comment.author_name}</strong><time className="text-muted-foreground" dateTime={comment.created_at}>{formatDateTime(comment.created_at)}</time></div><p className="mt-1 whitespace-pre-wrap leading-5">{comment.body}</p>{comment.mentions.length > 0 ? <div className="mt-1 flex flex-wrap gap-1">{comment.mentions.map((mention) => <Badge key={mention} variant="outline">@{mention}</Badge>)}</div> : null}</li>)}</ul>
                          {canOperate ? <form className="mt-3 space-y-2" onSubmit={(event) => submitComment(event, board.id, card)}>
                            <Label htmlFor={`comment-${card.id}`}>Adicionar comentário (use @ para citar alguém)</Label>
                            <textarea id={`comment-${card.id}`} value={commentDrafts[card.id] ?? ""} onChange={(event) => setCommentDrafts((current) => ({ ...current, [card.id]: event.target.value }))} placeholder="Escreva o comentário" rows={3} className="border-input placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 flex w-full rounded-md border bg-transparent px-3 py-2 text-xs shadow-xs outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50" disabled={addComment.isPending} />
                            <Button type="submit" size="sm" className="w-full" disabled={addComment.isPending || !(commentDrafts[card.id] ?? "").trim()}><MessageSquare aria-hidden="true" />Comentar</Button>
                          </form> : null}
                        </div> : null}
                      </article>)}
                    </div>
                  </div>;
                })}
              </div>
            </section>;
          })}
        </div>
      </CardContent>
    </Card>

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
        <CardHeader><CardTitle className="flex items-center gap-2"><Wrench className="size-5" aria-hidden="true" />Não conformidades e O.S.</CardTitle><CardDescription>Ocorrências abertas no dia, com criação de O.S. e resolução sem sair desta tela.</CardDescription></CardHeader>
        <CardContent>{ncs.length === 0 ? <EmptyState icon={CheckCircle2} title="Nenhuma não conformidade aberta hoje" description="Nada pendente neste recorte. Veja os checklists de hoje para conferir o andamento do turno." action={<Button variant="outline" asChild><Link to="/checklists" search={{ period: "today" }}>Ver checklists de hoje</Link></Button>} /> : <ul className="divide-y">{ncs.map((nc) => <li key={nc.id} className="py-4 first:pt-0 last:pb-0"><div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><strong className="font-mono tabular-nums">{nc.vehicle_plate ?? nc.vehicle_id}</strong><StatusBadge status={nc.severity} /><StatusBadge status={nc.status} /></div><Link to="/checklists/$id" params={{ id: nc.checklist_id }} className="mt-2 inline-block font-medium hover:underline">{humanizeCode(nc.item_code)}</Link><p className="mt-1 text-sm text-muted-foreground">{nc.unit_name ?? "Filial não identificada"} · {nc.nc_category_code ? humanizeCode(nc.nc_category_code) : "Sem categoria"} · {formatDateTime(nc.created_at)}</p></div><div className="flex shrink-0 flex-wrap gap-2">{canOperate && nc.status === "open" ? <Button size="sm" disabled={ncAction.isPending} onClick={() => ncAction.mutate({ nc, action: "work_order" })}><Wrench aria-hidden="true" />Criar O.S.</Button> : null}{canOperate ? <Button size="sm" variant="outline" disabled={ncAction.isPending} onClick={() => setPendingConfirm({ type: "resolve", nc })}><CheckCircle2 aria-hidden="true" />Resolver não conformidade</Button> : null}</div></div></li>)}</ul>}</CardContent>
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
    <OsDetailDialog osId={detail.osId} onClose={detail.close} onOpenOrder={detail.open} />
    {isAdmin ? <StepSettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} /> : null}
    {ncAction.error || unblock.error ? <Alert variant="destructive" className="mt-4"><AlertTitle>Ação não concluída</AlertTitle><AlertDescription>{friendlyError(ncAction.error ?? unblock.error)}</AlertDescription></Alert> : null}
  </div>;
}
