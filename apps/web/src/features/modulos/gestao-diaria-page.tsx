import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearch } from "@tanstack/react-router";
import { AlertOctagon, ArrowRight, BellRing, CheckCircle2, ClipboardCheck, Clock3, Columns3, MessageSquare, Unlock, Wrench } from "lucide-react";
import { toast } from "sonner";
import {
  Alert, AlertDescription, AlertTitle, Badge, Button, Card, CardContent, CardDescription,
  CardHeader, CardTitle, Checkbox, EmptyState, KpiTile, Label, Progress, Select, SelectContent,
  SelectItem, SelectTrigger, SelectValue, StatusBadge, Table, TableBody, TableCell, TableHead,
  TableHeader, TableRow,
} from "ui";
import { api } from "../../lib/api";
import { bootstrapQueryOptions } from "../../lib/auth";
import { opsApi, type KanbanBoard, type KanbanCard, type OffenderMetric } from "../../lib/ops-api";
import {
  calendarDate, dateTimeEnd, dateTimeStart, invalidateBusiness, unwrap,
  useBusinessContext, type Nonconformity,
} from "../shared/api";
import { routeWithSearch } from "../shared/links";
import { ErrorState, formatDateTime, FreshnessWarning, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { formatDecimal, formatPercent } from "./module-utils";

type NcAction = "work_order" | "resolved";
interface BoardsData { items: KanbanBoard[]; offenders: OffenderMetric[] }
interface CardMutation { boardId: string; cardId: string }
interface MoveCardMutation extends CardMutation { columnId: string }
interface ToggleTaskMutation extends CardMutation { taskId: string }
interface CommentMutation extends CardMutation { body: string }

const priorityLabels: Record<KanbanCard["priority"], string> = {
  low: "Baixa",
  medium: "Média",
  high: "Alta",
  critical: "Crítica",
};

export function GestaoDiariaPage() {
  const search = useSearch({ strict: false });
  const queryClient = useQueryClient();
  const { tenantId, timeZone } = useBusinessContext();
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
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
        await unwrap(api.POST("/nonconformities/{id}/work-order", { params: { path: { id: nc.id } }, body: { title: `Correção de ${nc.item_code.replaceAll("_", " ")} — ${nc.vehicle_plate ?? nc.vehicle_id}`, note: "OS aberta pelo quadro de Gestão Diária." } }));
      } else {
        await unwrap(api.PATCH("/nonconformities/{id}", { params: { path: { id: nc.id } }, body: { status: "resolved", note: "NC resolvida pelo quadro de Gestão Diária." } }));
      }
    },
    onSuccess: (_, variables) => {
      toast.success(variables.action === "work_order" ? "Ordem de serviço criada e NC movida para andamento." : "Não conformidade resolvida.");
      invalidateBusiness(queryClient);
    },
    onError: (error) => toast.error(error.message),
  });
  const unblock = useMutation({
    mutationFn: (vehicleId: string) => unwrap(api.POST("/vehicles/{id}/unblock", { params: { path: { id: vehicleId } } })),
    onSuccess: () => { toast.success("Veículo desbloqueado e liberado para a operação."); invalidateBusiness(queryClient); },
    onError: (error) => toast.error(error.message),
  });
  const moveCard = useMutation({
    mutationFn: ({ boardId, cardId, columnId }: MoveCardMutation) => opsApi.moveCard(boardId, cardId, columnId),
    onSuccess: (card) => {
      const column = boardsQuery.data?.items.flatMap((board) => board.columns).find((item) => item.id === card.column_id);
      toast.success(`Card movido para ${column?.title ?? "a nova etapa"}.`);
    },
    onError: (error) => toast.error(`Não foi possível mover o card: ${error.message}`),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: boardsQueryKey }),
  });
  const toggleTask = useMutation({
    mutationFn: ({ boardId, cardId, taskId }: ToggleTaskMutation) => opsApi.toggleCardTask(boardId, cardId, taskId),
    onMutate: async ({ boardId, cardId, taskId }) => {
      await queryClient.cancelQueries({ queryKey: boardsQueryKey });
      const previous = queryClient.getQueryData<BoardsData>(boardsQueryKey);
      queryClient.setQueryData<BoardsData>(boardsQueryKey, (current) => current ? {
        ...current,
        items: current.items.map((board) => board.id !== boardId ? board : {
          ...board,
          cards: board.cards.map((card) => card.id !== cardId ? card : {
            ...card,
            tasks: card.tasks.map((task) => task.id === taskId ? { ...task, done: !task.done } : task),
          }),
        }),
      } : current);
      return { previous };
    },
    onSuccess: () => toast.success("Checklist do card atualizado."),
    onError: (error, _variables, context) => {
      if (context?.previous) queryClient.setQueryData(boardsQueryKey, context.previous);
      toast.error(`Não foi possível atualizar a subtarefa: ${error.message}`);
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: boardsQueryKey }),
  });
  const addComment = useMutation({
    mutationFn: ({ boardId, cardId, body }: CommentMutation) => opsApi.addCardComment(boardId, cardId, body),
    onSuccess: (_comment, variables) => {
      setCommentDrafts((current) => ({ ...current, [variables.cardId]: "" }));
      toast.success("Comentário e @menções adicionados ao card.");
    },
    onError: (error) => toast.error(`Não foi possível adicionar o comentário: ${error.message}`),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: boardsQueryKey }),
  });

  const submitComment = (event: FormEvent<HTMLFormElement>, boardId: string, card: KanbanCard) => {
    event.preventDefault();
    const body = (commentDrafts[card.id] ?? "").trim();
    if (!body) {
      toast.error("Escreva um comentário antes de enviar.");
      return;
    }
    addComment.mutate({ boardId, cardId: card.id, body });
  };

  if (query.isPending) return <><ModuleHeader slug="gestao-diaria" title="Gestão diária" description="Turno, desvios e liberação de frota em uma única fila operacional." /><PageSkeleton cards={4} /></>;
  if (query.error) return <><ModuleHeader slug="gestao-diaria" title="Gestão diária" description="Turno, desvios e liberação de frota em uma única fila operacional." /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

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
    <ModuleHeader slug="gestao-diaria" title="Gestão diária" description={`Quadro operacional de ${today.split("-").reverse().join("/")}, atualizado ${formatDateTime(data.generated_at)}.`} actions={<Badge variant="outline"><ClipboardCheck aria-hidden="true" />Dados ao vivo</Badge>} />
    <FreshnessWarning seconds={data.freshness_s} />
    <section aria-label="Resumo do turno" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTile label="Cadência do turno" value={formatPercent(cadence)} intent={cadence >= 90 ? "ok" : "warn"} href={routeWithSearch("/checklists", search, { period: "today", from: undefined, to: undefined })} />
      <KpiTile label="NCs abertas hoje" value={opened.items.length} intent={opened.items.length > 0 ? "fail" : "ok"} href={routeWithSearch("/nao-conformidades", search, { status: "open", period: "today", from: undefined, to: undefined })} />
      <KpiTile label="OS em andamento" value={inProgress.items.length} intent={inProgress.items.length > 0 ? "warn" : "ok"} href={routeWithSearch("/nao-conformidades", search, { status: "in_progress", period: "today", from: undefined, to: undefined })} />
      <KpiTile label="Reprovação no dia" value={formatPercent(rejectionRate)} intent={rejectionRate > 5 ? "fail" : "ok"} href={routeWithSearch("/checklists", search, { result: "rejected", period: "today", from: undefined, to: undefined })} />
    </section>

    <Card className="mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Columns3 className="size-5" aria-hidden="true" />Quadro Kanban de Processos &amp; Manutenção (Paridade Rabbot v3+)</CardTitle>
        <CardDescription>Cinco etapas com limite de trabalho em progresso, SLA, checklist interno, comentários e @menções.</CardDescription>
      </CardHeader>
      <CardContent>
        {boardsQuery.isPending ? <div className="rounded-lg border p-6 text-sm text-muted-foreground" role="status">Carregando quadros, cartões e ofensores de SLA...</div> : null}
        {boardsQuery.error ? <Alert variant="destructive"><AlertTitle>Não foi possível carregar o Kanban</AlertTitle><AlertDescription>{boardsQuery.error.message} <Button variant="link" onClick={() => void boardsQuery.refetch()}>Tentar novamente</Button></AlertDescription></Alert> : null}
        {!boardsQuery.isPending && !boardsQuery.error && boards.length === 0 ? <EmptyState title="Nenhum quadro operacional" description="Não há quadros Kanban configurados para este tenant." /> : null}
        <div className="space-y-6">
          {boards.map((board) => {
            const canonicalTitles = ["1. Triagem / Abertas", "2. Em Box / Execução", "3. Aguardando Peças / Cotação", "4. Teste & Liberação", "5. Liberado para Escala"];
            const columns = [...board.columns].sort((a, b) => a.position - b.position).map((column, index) => ({ ...column, title: canonicalTitles[index] ?? column.title }));
            return <section key={board.id} aria-label={board.name}>
              <div className="mb-4"><h3 className="font-medium">{board.name}</h3><p className="mt-1 text-sm text-muted-foreground">{board.description}</p></div>
              <div className="flex items-stretch gap-4 overflow-x-auto pb-3">
                {columns.map((column, columnIndex) => {
                  const cards = board.cards.filter((card) => card.column_id === column.id);
                  const nextColumn = columns[columnIndex + 1];
                  const wipExceeded = column.wip_limit !== undefined && cards.length > column.wip_limit;
                  return <div key={column.id} className="w-80 shrink-0 rounded-lg border bg-muted/20 p-3">
                    <div className="mb-3 space-y-2">
                      <div className="flex items-start justify-between gap-2"><h4 className="text-sm font-semibold leading-5">{column.title}</h4><Badge variant={wipExceeded ? "destructive" : "secondary"}>WIP {cards.length}/{column.wip_limit ?? "∞"}</Badge></div>
                      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground"><span className="inline-flex items-center gap-1"><Clock3 className="size-3.5" aria-hidden="true" />SLA: {column.sla_hours > 0 ? `${column.sla_hours} h` : "etapa final"}</span>{wipExceeded ? <span className="font-medium text-status-fail">Limite excedido</span> : null}</div>
                    </div>
                    <div className="space-y-3">
                      {cards.length === 0 ? <p className="rounded-md border border-dashed p-4 text-center text-xs text-muted-foreground">Nenhum card nesta etapa.</p> : null}
                      {cards.map((card) => <article key={card.id} className="rounded-lg border bg-card p-3 shadow-sm">
                        <div className="flex flex-wrap items-center gap-2"><Badge variant={card.priority === "critical" || card.priority === "high" ? "destructive" : "secondary"}>{priorityLabels[card.priority]}</Badge>{card.sla_breached ? <Badge variant="destructive">SLA Estourado</Badge> : null}</div>
                        <h5 className="mt-3 text-sm font-semibold leading-5">{card.title}</h5>
                        <p className="mt-2 text-xs leading-5 text-muted-foreground">{card.description}</p>
                        <dl className="mt-3 space-y-1 text-xs"><div className="flex justify-between gap-2"><dt className="text-muted-foreground">Veículo</dt><dd className="font-mono font-medium">{card.vehicle_plate}</dd></div><div className="flex justify-between gap-2"><dt className="text-muted-foreground">Unidade</dt><dd className="text-right">{card.unit_name}</dd></div><div className="flex justify-between gap-2"><dt className="text-muted-foreground">Responsável</dt><dd className="text-right">{card.assignee_name}</dd></div><div className="flex justify-between gap-2"><dt className="text-muted-foreground">SLA limite</dt><dd><time dateTime={card.sla_due_at}>{formatDateTime(card.sla_due_at)}</time></dd></div>{card.work_order_id ? <div className="flex justify-between gap-2"><dt className="text-muted-foreground">OS</dt><dd className="font-mono">{card.work_order_id}</dd></div> : null}</dl>
                        {card.tags.length > 0 ? <div className="mt-3 flex flex-wrap gap-1">{card.tags.map((tag) => <Badge key={tag} variant="outline">{tag}</Badge>)}</div> : null}

                        <div className="mt-4 border-t pt-3">
                          <Label htmlFor={`move-${card.id}`}>Mover card</Label>
                          <Select value={card.column_id} disabled={moveCard.isPending} onValueChange={(columnId) => { if (columnId !== card.column_id) moveCard.mutate({ boardId: board.id, cardId: card.id, columnId }); }}>
                            <SelectTrigger id={`move-${card.id}`} className="mt-2 w-full"><SelectValue /></SelectTrigger>
                            <SelectContent>{columns.map((target) => <SelectItem key={target.id} value={target.id}>{target.title}</SelectItem>)}</SelectContent>
                          </Select>
                          {nextColumn ? <Button size="sm" variant="outline" className="mt-2 w-full" disabled={moveCard.isPending} onClick={() => moveCard.mutate({ boardId: board.id, cardId: card.id, columnId: nextColumn.id })}>Avançar para {nextColumn.title}<ArrowRight aria-hidden="true" /></Button> : <Badge className="mt-2 w-full justify-center" variant="secondary">Fluxo concluído</Badge>}
                        </div>

                        <fieldset className="mt-4 border-t pt-3">
                          <legend className="px-0 text-xs font-semibold">Checklist interno ({card.tasks.filter((task) => task.done).length}/{card.tasks.length})</legend>
                          <div className="mt-2 space-y-2">{card.tasks.map((task) => <div key={task.id} className="flex items-start gap-2"><Checkbox id={`task-${card.id}-${task.id}`} checked={task.done} disabled={toggleTask.isPending} onCheckedChange={() => toggleTask.mutate({ boardId: board.id, cardId: card.id, taskId: task.id })} /><Label htmlFor={`task-${card.id}-${task.id}`} className={`text-xs font-normal leading-5 ${task.done ? "text-muted-foreground line-through" : ""}`}>{task.title}</Label></div>)}</div>
                        </fieldset>

                        <div className="mt-4 border-t pt-3">
                          <h6 className="flex items-center gap-1 text-xs font-semibold"><MessageSquare className="size-3.5" aria-hidden="true" />Comentários ({card.comments.length})</h6>
                          <ul className="mt-2 space-y-2">{card.comments.map((comment) => <li key={comment.id} className="rounded-md bg-muted/50 p-2 text-xs"><div className="flex items-center justify-between gap-2"><strong>{comment.author_name}</strong><time className="text-muted-foreground" dateTime={comment.created_at}>{formatDateTime(comment.created_at)}</time></div><p className="mt-1 whitespace-pre-wrap leading-5">{comment.body}</p>{comment.mentions.length > 0 ? <div className="mt-1 flex flex-wrap gap-1">{comment.mentions.map((mention) => <Badge key={mention} variant="outline">@{mention}</Badge>)}</div> : null}</li>)}</ul>
                          <form className="mt-3 space-y-2" onSubmit={(event) => submitComment(event, board.id, card)}>
                            <Label htmlFor={`comment-${card.id}`}>Adicionar comentário com @menções</Label>
                            <textarea id={`comment-${card.id}`} value={commentDrafts[card.id] ?? ""} onChange={(event) => setCommentDrafts((current) => ({ ...current, [card.id]: event.target.value }))} placeholder="Ex.: @carlos.mendes priorizar este ativo" rows={3} className="border-input placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 flex w-full rounded-md border bg-transparent px-3 py-2 text-xs shadow-xs outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50" disabled={addComment.isPending} />
                            <Button type="submit" size="sm" className="w-full" disabled={addComment.isPending || !(commentDrafts[card.id] ?? "").trim()}><MessageSquare aria-hidden="true" />Comentar e mencionar</Button>
                          </form>
                        </div>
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
      <CardHeader><CardTitle>Ofensores de SLA &amp; Recorrência no Turno</CardTitle><CardDescription>Ativos com violações, atraso médio, tempo médio de reparo e reincidência retornados pelo motor operacional.</CardDescription></CardHeader>
      <CardContent>{offenders.length === 0 ? <EmptyState icon={CheckCircle2} title="Nenhum ofensor de SLA" description="Não há métricas de violação ou recorrência no recorte selecionado." /> : <Table><TableHeader><TableRow><TableHead>Ativo</TableHead><TableHead>Unidade</TableHead><TableHead>Categoria</TableHead><TableHead>Violações de SLA</TableHead><TableHead>Atraso médio</TableHead><TableHead>MTTR</TableHead><TableHead>Recorrências</TableHead></TableRow></TableHeader><TableBody>{[...offenders].sort((a, b) => b.breaches - a.breaches || b.recurrent_count - a.recurrent_count).map((offender) => <TableRow key={`${offender.subject_id}-${offender.category}`}><TableCell className="font-medium">{offender.subject_label}</TableCell><TableCell>{offender.unit_name}</TableCell><TableCell><Badge variant="outline">{offender.category}</Badge></TableCell><TableCell><Badge variant={offender.breaches > 0 ? "destructive" : "secondary"}>{offender.breaches}</Badge></TableCell><TableCell className="font-mono tabular-nums">{formatDecimal(offender.avg_delay_hours, 1)} h</TableCell><TableCell className="font-mono tabular-nums">{formatDecimal(offender.mttr_hours, 1)} h</TableCell><TableCell className="font-mono tabular-nums">{offender.recurrent_count}</TableCell></TableRow>)}</TableBody></Table>}</CardContent>
    </Card>

    <div className="mt-6 grid items-start gap-6 xl:grid-cols-[1.5fr_1fr]">
      <Card>
        <CardHeader><CardTitle>Quadro do turno por unidade</CardTitle><CardDescription>Vistorias recentes, desvios do dia e alertas acionáveis por unidade.</CardDescription></CardHeader>
        <CardContent>{units.length === 0 ? <EmptyState title="Nenhuma unidade no recorte" description="Selecione outra unidade no filtro global para montar o quadro do turno." /> : <Table><TableHeader><TableRow><TableHead>Unidade</TableHead><TableHead>Vistorias recentes</TableHead><TableHead>NCs abertas</TableHead><TableHead>OS em andamento</TableHead><TableHead>Alertas</TableHead></TableRow></TableHeader><TableBody>{units.map((unit) => {
          const recent = data.recent_checklists.filter((item) => item.unit_name === unit.name).length;
          const openCount = opened.items.filter((item) => item.unit_id === unit.id).length;
          const progressCount = inProgress.items.filter((item) => item.unit_id === unit.id).length;
          const alertCount = alerts.items.filter((item) => item.unit_id === unit.id).length;
          return <TableRow key={unit.id}><TableCell><Link to="/modulos/gestao-diaria" search={(previous) => ({ ...previous, unit: unit.id })} className="font-medium hover:underline">{unit.name}</Link><span className="block text-xs text-muted-foreground">{unit.code}</span></TableCell><TableCell className="font-mono tabular-nums">{recent}</TableCell><TableCell className="font-mono tabular-nums">{openCount}</TableCell><TableCell className="font-mono tabular-nums">{progressCount}</TableCell><TableCell>{alertCount > 0 ? <Badge variant="destructive">{alertCount}</Badge> : <Badge variant="secondary">Sem alertas</Badge>}</TableCell></TableRow>;
        })}</TableBody></Table>}</CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Metas de cadência do turno</CardTitle><CardDescription>Acompanhamento da cadência configurada para a frota ativa.</CardDescription></CardHeader>
        <CardContent className="space-y-5">
          <div><div className="mb-2 flex items-center justify-between gap-3 text-sm"><span>Vistorias realizadas</span><strong className="font-mono tabular-nums">{data.summary.checklists_today} de {data.summary.expected}</strong></div><Progress value={cadence} aria-label={`Cadência realizada: ${formatPercent(cadence)}`} /></div>
          <dl className="grid grid-cols-2 gap-4 text-sm"><div><dt className="text-muted-foreground">Meta de cadência</dt><dd className="mt-1 font-medium">100% dos previstos</dd></div><div><dt className="text-muted-foreground">Restantes no turno</dt><dd className="mt-1 font-mono tabular-nums">{Math.max(0, data.summary.expected - data.summary.checklists_today)}</dd></div><div><dt className="text-muted-foreground">Fora da cadência</dt><dd className="mt-1 font-mono text-status-warn tabular-nums">{data.summary.vehicles_overdue}</dd></div><div><dt className="text-muted-foreground">NCs críticas abertas</dt><dd className="mt-1 font-mono text-status-fail tabular-nums">{data.summary.critical_nc_open}</dd></div></dl>
        </CardContent>
      </Card>
    </div>

    <div className="mt-6 grid items-start gap-6 xl:grid-cols-[1.5fr_1fr]">
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><Wrench className="size-5" aria-hidden="true" />Fila de NCs e ordens de serviço</CardTitle><CardDescription>Ocorrências abertas no dia, com criação de OS e resolução sem sair do quadro.</CardDescription></CardHeader>
        <CardContent>{ncs.length === 0 ? <EmptyState icon={CheckCircle2} title="Nenhuma NC aberta hoje" description="A fila está limpa neste recorte. Consulte as vistorias para confirmar a cadência do turno." action={<Button variant="outline" asChild><Link to="/checklists" search={{ period: "today" }}>Ver vistorias de hoje</Link></Button>} /> : <ul className="divide-y">{ncs.map((nc) => <li key={nc.id} className="py-4 first:pt-0 last:pb-0"><div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><strong className="font-mono tabular-nums">{nc.vehicle_plate ?? nc.vehicle_id}</strong><StatusBadge status={nc.severity} /><StatusBadge status={nc.status} /></div><Link to="/checklists/$id" params={{ id: nc.checklist_id }} className="mt-2 inline-block font-medium hover:underline">{nc.item_code.replaceAll("_", " ")}</Link><p className="mt-1 text-sm text-muted-foreground">{nc.unit_name ?? "Unidade não identificada"} · {nc.nc_category_code ?? "Sem categoria"} · {formatDateTime(nc.created_at)}</p></div><div className="flex shrink-0 flex-wrap gap-2">{nc.status === "open" ? <Button size="sm" disabled={ncAction.isPending} onClick={() => ncAction.mutate({ nc, action: "work_order" })}><Wrench aria-hidden="true" />Criar OS</Button> : null}<Button size="sm" variant="outline" disabled={ncAction.isPending} onClick={() => ncAction.mutate({ nc, action: "resolved" })}><CheckCircle2 aria-hidden="true" />Resolver NC</Button></div></div></li>)}</ul>}</CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><AlertOctagon className="size-5 text-status-critical" aria-hidden="true" />Bloqueados no pátio</CardTitle><CardDescription>{data.summary.vehicles_blocked} veículo(s) bloqueado(s) no recorte.</CardDescription></CardHeader>
        <CardContent>{blocked.length === 0 ? <EmptyState icon={CheckCircle2} title="Pátio sem bloqueios" description="Nenhum veículo bloqueado exige liberação neste momento." action={<Button variant="outline" asChild><Link to="/veiculos" search={{ status: "active" }}>Ver frota ativa</Link></Button>} /> : <ul className="space-y-4">{blocked.map((item) => <li key={item.vehicle.id} className="rounded-lg border p-3"><div className="flex items-center justify-between gap-2"><Link to="/veiculos/$id" params={{ id: item.vehicle.id }} className="font-mono font-semibold hover:underline">{item.vehicle.plate}</Link><StatusBadge status="blocked" /></div><p className="my-3 text-sm text-muted-foreground">{item.reason}</p><Button size="sm" variant="outline" className="w-full" disabled={unblock.isPending} onClick={() => unblock.mutate(item.vehicle.id)}><Unlock aria-hidden="true" />Desbloquear veículo</Button></li>)}</ul>}</CardContent>
      </Card>
    </div>

    <Card className="mt-6">
      <CardHeader><CardTitle className="flex items-center gap-2"><BellRing className="size-5" aria-hidden="true" />Alertas que afetam o turno</CardTitle><CardDescription>Eventos disparados e ainda não reconhecidos.</CardDescription></CardHeader>
      <CardContent>{alerts.items.length === 0 ? <EmptyState title="Nenhum alerta pendente" description="As regras operacionais não possuem alertas aguardando tratativa." action={<Button variant="outline" asChild><Link to="/alertas">Abrir central de alertas</Link></Button>} /> : <ul className="divide-y">{alerts.items.slice(0, 8).map((alert) => <li key={alert.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"><div><div className="flex flex-wrap items-center gap-2"><StatusBadge status={alert.severity} /><strong className="text-sm">{alert.rule_name ?? "Alerta operacional"}</strong></div><p className="mt-1 text-sm text-muted-foreground">{alert.subject_label ?? alert.subject_id} · observado {alert.explanation.observed ?? "—"} · referência {alert.explanation.baseline ?? "—"}</p></div><Button size="sm" variant="ghost" asChild><Link to="/alertas" search={{ status: "triggered" }}>Tratar alerta</Link></Button></li>)}</ul>}</CardContent>
    </Card>
    {ncAction.error || unblock.error ? <Alert variant="destructive" className="mt-4"><AlertTitle>Ação não concluída</AlertTitle><AlertDescription>{(ncAction.error ?? unblock.error)?.message}</AlertDescription></Alert> : null}
  </div>;
}
