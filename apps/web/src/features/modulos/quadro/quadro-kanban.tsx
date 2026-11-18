/** Kanban da Gestão diária: etapas configuráveis, arrastar cartões, filtros, visão em lista e atualização automática. */
import { useState } from "react";
import { DndContext, DragOverlay, KeyboardSensor, PointerSensor, closestCorners, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { Clock3, Columns3, Plus, RefreshCw, Tag } from "lucide-react";
import {
  Alert, AlertDescription, AlertTitle, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, DropdownMenu, DropdownMenuContent,
  DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, EmptyState, Skeleton,
} from "ui";
import { bootstrapQueryOptions } from "../../../lib/auth";
import { boardsApi, type BoardCard, type BoardStage } from "../../../lib/ops/boards-api";
import { useBusinessContext } from "../../shared/api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { notify } from "../../shared/notify";
import { useOsAccess, useOsDetailRoute } from "../os/os-data";
import { osErrorMessage } from "../os/os-logic";
import { AddCardDialog } from "./quadro-add-card";
import { CardDialog } from "./quadro-card-dialogs";
import { QuadroCard, QuadroCardBody, type CardDialogKind } from "./quadro-card";
import { QuadroColuna } from "./quadro-coluna";
import { BOARDS_KEY, useQuadroActions, useStoredPreference } from "./quadro-data";
import { QuadroFiltros } from "./quadro-filtros";
import { LabelsDialog } from "./quadro-labels-dialog";
import { ListColumnsMenu, QuadroLista } from "./quadro-lista";
import {
  boardQueryString, cardCode, cardIsMovable, DEFAULT_FILTERS, hasActiveFilters, moveNeedsConfirmation, parseHiddenColumns, parseRefreshPreference,
  REFRESH_OPTIONS, refreshIntervalMs, refreshText, serializeRefreshPreference, sortStages, updatedAtText, type BoardFilters,
} from "./quadro-logic";

type ViewMode = "board" | "list";
const DND_TEXT = {
  screenReaderInstructions: { draggable: "Para mover o cartão, aperte espaço, use as setas para escolher a etapa e aperte espaço de novo para soltar. Esc cancela. Também dá para usar o menu do cartão, opção Mover card." },
};

export function QuadroKanban() {
  const search = useSearch({ strict: false });
  const { tenantId } = useBusinessContext();
  const { canOperate } = useOsAccess();
  const detail = useOsDetailRoute();
  const bootstrap = useQuery(bootstrapQueryOptions(search.tenant));
  const userId = bootstrap.data?.user.id;
  const prefKey = (name: string) => (tenantId && userId ? `kxfleet:quadro:${name}:v1:${tenantId}:${userId}` : undefined);

  const [view, setView] = useState<ViewMode>("board");
  const [filters, setFilters] = useState<BoardFilters>(DEFAULT_FILTERS);
  const [refreshRaw, saveRefresh] = useStoredPreference(prefKey("atualizacao"));
  const [hiddenRaw, saveHidden] = useStoredPreference(prefKey("colunas-lista"));
  const refresh = parseRefreshPreference(refreshRaw);
  const hiddenColumns = parseHiddenColumns(hiddenRaw);

  const [dialog, setDialog] = useState<{ cardId: string; kind: CardDialogKind } | null>(null);
  const [labelsOpen, setLabelsOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [pendingMove, setPendingMove] = useState<{ card: BoardCard; stage: BoardStage } | null>(null);
  const [dragging, setDragging] = useState<BoardCard | null>(null);

  const queryString = boardQueryString(filters, search.unit);
  const query = useQuery({
    queryKey: [BOARDS_KEY, tenantId, "quadro", queryString],
    queryFn: () => boardsApi.list(queryString),
    refetchInterval: refreshIntervalMs(refresh),
    placeholderData: keepPreviousData,
  });
  const board = query.data?.items[0];
  const actions = useQuadroActions(board?.id ?? "gestao-diaria");
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor));

  const stages = sortStages(board?.columns ?? []);
  const cards = board?.cards ?? [];
  const labels = query.data?.labels ?? [];
  const members = query.data?.members ?? [];
  const units = (bootstrap.data?.units ?? []).map((unit) => ({ id: unit.id, name: unit.name }));
  const filtered = hasActiveFilters(filters);
  const dialogCard = dialog ? cards.find((card) => card.id === dialog.cardId) : undefined;
  const updated = updatedAtText(query.dataUpdatedAt);

  const requestMove = (card: BoardCard, stage: BoardStage) => {
    if (stage.id === card.column_id) return;
    if (moveNeedsConfirmation(stage)) { setPendingMove({ card, stage }); return; }
    actions.moveCard.mutate({ cardId: card.id, columnId: stage.id }, { onSuccess: () => notify.success(`Cartão ${cardCode(card)} movido para ${stage.title}.`) });
  };
  const onDragStart = (event: DragStartEvent) => setDragging(cards.find((card) => card.id === event.active.id) ?? null);
  const onDragEnd = (event: DragEndEvent) => {
    setDragging(null);
    const card = cards.find((item) => item.id === event.active.id);
    const stage = stages.find((item) => item.id === event.over?.id);
    if (card && stage && cardIsMovable(card, canOperate)) requestMove(card, stage);
  };

  return <Card className="mt-6">
    <CardHeader>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2"><Columns3 className="size-5" aria-hidden="true" />Kanban</CardTitle>
          <CardDescription className="mt-1.5">Cada cartão é uma O.S. ou uma não conformidade que ainda espera O.S. As colunas são as etapas da sua empresa.</CardDescription>
        </div>
        {canOperate && board ? <div className="flex flex-wrap gap-2">
          <Button onClick={() => setAddOpen(true)}><Plus aria-hidden="true" />Adicionar card</Button>
          <Button variant="outline" onClick={() => setLabelsOpen(true)}><Tag aria-hidden="true" />Configurar etiquetas</Button>
        </div> : null}
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div role="group" aria-label="Visão" className="flex gap-1"><Button size="sm" variant="secondary" aria-pressed="true">Kanban</Button></div>
          <div role="group" aria-label="Exibição" className="flex gap-1">
            <Button size="sm" variant={view === "board" ? "secondary" : "outline"} aria-pressed={view === "board"} onClick={() => setView("board")}>Quadro</Button>
            <Button size="sm" variant={view === "list" ? "secondary" : "outline"} aria-pressed={view === "list"} onClick={() => setView("list")}>Lista</Button>
          </div>
          {view === "list" ? <ListColumnsMenu hidden={hiddenColumns} onChange={(next) => saveHidden(JSON.stringify(next))} /> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1" role="status"><Clock3 className="size-3.5" aria-hidden="true" />{refreshText(refresh)}{updated ? ` · Atualizado às ${updated}` : ""}</span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline" size="sm">Alterar intervalo</Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {REFRESH_OPTIONS.map((minutes) => <DropdownMenuItem key={minutes} onSelect={() => saveRefresh(serializeRefreshPreference(minutes))}>{minutes} min{refresh === minutes ? " (atual)" : ""}</DropdownMenuItem>)}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => saveRefresh(serializeRefreshPreference(null))}>Desativar</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="outline" size="icon-sm" aria-label="Atualizar agora" disabled={query.isFetching} onClick={() => void query.refetch()}><RefreshCw className={query.isFetching ? "animate-spin" : ""} aria-hidden="true" /></Button>
        </div>
      </div>
    </CardHeader>
    <CardContent className="space-y-4">
      {query.isPending ? <div className="space-y-3" role="status" aria-label="Carregando o quadro"><Skeleton className="h-16 w-full" /><Skeleton className="h-64 w-full" /></div> : null}
      {query.error && !query.data ? <Alert variant="destructive"><AlertTitle>Não foi possível carregar o quadro</AlertTitle><AlertDescription>{osErrorMessage(query.error, "Tente de novo em instantes.")} <Button variant="link" onClick={() => void query.refetch()}>Tentar novamente</Button></AlertDescription></Alert> : null}
      {query.error && query.data ? <Alert variant="destructive"><AlertTitle>A atualização falhou</AlertTitle><AlertDescription>{osErrorMessage(query.error, "Mostrando os dados da última vez.")} <Button variant="link" onClick={() => void query.refetch()}>Tentar novamente</Button></AlertDescription></Alert> : null}
      {!query.isPending && !query.data?.items.length && !query.error ? <EmptyState title="Nenhum quadro de manutenção" description="Sua empresa ainda não tem um quadro configurado. Peça a um administrador para criar o quadro." /> : null}
      {board ? <>
        <QuadroFiltros filters={filters} onChange={setFilters} stages={stages} labels={labels} members={members} units={units} rule={query.data?.deadline_rule} />
        {view === "board" ? <DndContext sensors={sensors} collisionDetection={closestCorners} accessibility={DND_TEXT} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setDragging(null)}>
          <div className="flex items-stretch gap-4 overflow-x-auto pb-3">
            {stages.map((stage) => {
              const inStage = cards.filter((card) => card.column_id === stage.id);
              return <QuadroColuna key={stage.id} stage={stage} stages={stages} canOperate={canOperate} actions={actions} shown={inStage.length} filtered={filtered}>
                {inStage.map((card) => <QuadroCard key={card.id} card={card} stages={stages} canOperate={canOperate} busy={actions.moveCard.isPending} onDetail={detail.open} onMove={requestMove} onOpenDialog={(item, kind) => setDialog({ cardId: item.id, kind })} />)}
              </QuadroColuna>;
            })}
          </div>
          <DragOverlay>{dragging ? <div className="w-80 rounded-lg border bg-card p-3 shadow-lg"><QuadroCardBody card={dragging} stages={stages} canOperate={false} busy onDetail={detail.open} onMove={requestMove} onOpenDialog={() => undefined} /></div> : null}</DragOverlay>
        </DndContext> : null}
        {view === "list" ? (cards.length === 0 ? null : <QuadroLista cards={cards} stages={stages} hidden={hiddenColumns} onOpen={detail.open} />) : null}
        {cards.length === 0 ? <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          <p>{filtered ? "Nenhum cartão com estes filtros" : "Nenhum cartão no quadro"}</p>
          {filtered ? <Button variant="outline" size="sm" className="mt-3" onClick={() => setFilters(DEFAULT_FILTERS)}>Limpar filtros</Button> : null}
        </div> : null}
      </> : null}
    </CardContent>

    {dialog && dialogCard ? <CardDialog card={dialogCard} kind={dialog.kind} members={members} labels={labels} canOperate={canOperate} actions={actions} onClose={() => setDialog(null)} onConfigureLabels={() => setLabelsOpen(true)} /> : null}
    {canOperate ? <LabelsDialog open={labelsOpen} onOpenChange={setLabelsOpen} labels={labels} actions={actions} /> : null}
    {canOperate && board ? <AddCardDialog open={addOpen} onOpenChange={setAddOpen} firstStageName={stages[0]?.title ?? ""} actions={actions} tenantId={tenantId} /> : null}
    {pendingMove ? <ConfirmDialog open onOpenChange={(open) => { if (!open) setPendingMove(null); }} title={`Mover ${pendingMove.card.vehicle_plate} para ${pendingMove.stage.title}?`} description="Esta etapa é de conclusão. Confirme que o ativo passou nos testes e está pronto." confirmLabel={`Mover para ${pendingMove.stage.title}`} tone="default" pending={actions.moveCard.isPending} onConfirm={() => { const { card, stage } = pendingMove; actions.moveCard.mutate({ cardId: card.id, columnId: stage.id }, { onSuccess: () => notify.success(`Cartão ${cardCode(card)} movido para ${stage.title}.`), onSettled: () => setPendingMove(null) }); }} /> : null}
  </Card>;
}
