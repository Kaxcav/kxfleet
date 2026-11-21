/** Kanban da Gestão diária: vários quadros por processo, etapas configuráveis, arrastar cartões, filtros, visão em lista e atualização automática. */
import { useState } from "react";
import { DndContext, DragOverlay, KeyboardSensor, PointerSensor, closestCorners, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { Clock3, Columns3, MoreHorizontal, Plus, RefreshCw, Tag } from "lucide-react";
import {
  Alert, AlertDescription, AlertTitle, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle,
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DropdownMenu, DropdownMenuContent,
  DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, EmptyState, Input, Label, Select, SelectContent,
  SelectItem, SelectTrigger, SelectValue, Skeleton,
} from "ui";
import { bootstrapQueryOptions } from "../../../lib/auth";
import { boardsApi, type BoardCard, type BoardStage } from "../../../lib/ops/boards-api";
import { useBusinessContext } from "../../shared/api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { notify } from "../../shared/notify";
import { useOsAccess, useOsDetailRoute } from "../os/os-data";
import { osErrorMessage } from "../os/os-logic";
import { AddCardDialog } from "./quadro-add-card";
import { AssetCardDialog, BatchMoveDialog, CardDialog } from "./quadro-card-dialogs";
import { QuadroCard, QuadroCardBody, type CardDialogKind } from "./quadro-card";
import { QuadroColuna } from "./quadro-coluna";
import { BOARDS_KEY, useQuadroActions, useStoredPreference } from "./quadro-data";
import { QuadroFiltros } from "./quadro-filtros";
import { LabelsDialog } from "./quadro-labels-dialog";
import { ListColumnsMenu, QuadroLista } from "./quadro-lista";
import {
  ALL, boardDeleteDisabledReason, boardMoveDisabled, boardOptionLabel, boardQueryString, canAddCardToBoard, cardCode,
  cardIsMovable, DEFAULT_FILTERS, DETAIL_OS_SUCCESS_MESSAGE, filterSelectedCards, hasActiveFilters, moveNeedsConfirmation,
  parseHiddenColumns, parseRefreshPreference, quadroPermissions, REFRESH_OPTIONS, refreshIntervalMs, refreshText,
  REMOVE_PROCESS_SUCCESS_MESSAGE, REMOVE_PROCESS_TITLE, removeBatchConfirmText, removeFromProcessConfirmText,
  selectActiveBoard, serializeRefreshPreference, sortBoards, sortStages, updatedAtText, type BoardFilters,
} from "./quadro-logic";

type ViewMode = "board" | "list";
type BoardDialogMode = "create" | "rename";

const DND_TEXT = {
  screenReaderInstructions: { draggable: "Para mover o cartão, aperte espaço, use as setas para escolher a etapa e aperte espaço de novo para soltar. Esc cancela. Também dá para usar o menu do cartão, opção Mover card." },
};

export function QuadroKanban() {
  const search = useSearch({ strict: false });
  const { tenantId } = useBusinessContext();
  const { canOperate, canManageStages, canManageBoards } = quadroPermissions(useOsAccess());
  const detail = useOsDetailRoute();
  const bootstrap = useQuery(bootstrapQueryOptions(search.tenant));
  const userId = bootstrap.data?.user.id;
  const prefKey = (name: string) => (tenantId && userId ? `kxfleet:quadro:${name}:v1:${tenantId}:${userId}` : undefined);

  const [view, setView] = useState<ViewMode>("board");
  const [filters, setFilters] = useState<BoardFilters>(DEFAULT_FILTERS);
  const [selectedBoardId, saveSelectedBoardId] = useStoredPreference(prefKey("quadro-ativo"));
  const [refreshRaw, saveRefresh] = useStoredPreference(prefKey("atualizacao"));
  const [hiddenRaw, saveHidden] = useStoredPreference(prefKey("colunas-lista"));
  const refresh = parseRefreshPreference(refreshRaw);
  const hiddenColumns = parseHiddenColumns(hiddenRaw);

  const [dialog, setDialog] = useState<{ cardId: string; kind: CardDialogKind } | null>(null);
  const [assetPanelCardId, setAssetPanelCardId] = useState<string | null>(null);
  const [detailOsErrors, setDetailOsErrors] = useState<Record<string, string>>({});
  const [removingAssets, setRemovingAssets] = useState<{ mode: "single"; card: BoardCard } | { mode: "batch"; cards: BoardCard[] } | null>(null);
  const [selectedCardIds, setSelectedCardIds] = useState<string[]>([]);
  const [batchMoveOpen, setBatchMoveOpen] = useState(false);
  const [labelsOpen, setLabelsOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [boardDialog, setBoardDialog] = useState<BoardDialogMode | null>(null);
  const [boardNameInput, setBoardNameInput] = useState("");
  const [removingBoard, setRemovingBoard] = useState(false);
  const [pendingMove, setPendingMove] = useState<{ card: BoardCard; stage: BoardStage } | null>(null);
  const [dragging, setDragging] = useState<BoardCard | null>(null);

  const queryString = boardQueryString(filters, search.unit);
  const query = useQuery({
    queryKey: [BOARDS_KEY, tenantId, "quadro", queryString],
    queryFn: () => boardsApi.list(queryString),
    refetchInterval: refreshIntervalMs(refresh),
    placeholderData: keepPreviousData,
  });
  const boards = sortBoards(query.data?.items ?? []);
  const board = selectActiveBoard(boards, selectedBoardId);
  const otherBoards = boards.filter((item) => item.id !== board?.id);
  const actions = useQuadroActions(board?.id ?? "gestao-diaria");
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor));

  const stages = sortStages(board?.columns ?? []);
  const cards = board?.cards ?? [];
  const labels = query.data?.labels ?? [];
  const members = query.data?.members ?? [];
  const units = (bootstrap.data?.units ?? []).map((unit) => ({ id: unit.id, name: unit.name }));
  const filtered = hasActiveFilters(filters);
  const dialogCard = dialog ? cards.find((card) => card.id === dialog.cardId) : undefined;
  const assetPanelCard = assetPanelCardId ? cards.find((card) => card.id === assetPanelCardId) : undefined;
  const assetPanelStage = assetPanelCard ? stages.find((stage) => stage.id === assetPanelCard.column_id) : undefined;
  const selectedCards = filterSelectedCards(cards, selectedCardIds);
  const canAddCard = canAddCardToBoard(board, canOperate);
  const updated = updatedAtText(query.dataUpdatedAt);
  const deleteBoardReason = board ? boardDeleteDisabledReason(boards, board) : undefined;

  const switchBoard = (nextBoardId: string) => {
    saveSelectedBoardId(nextBoardId);
    setSelectedCardIds([]);
    const nextBoard = boards.find((item) => item.id === nextBoardId);
    if (filters.stage !== ALL && nextBoard && !nextBoard.columns.some((col) => col.id === filters.stage)) {
      setFilters({ ...filters, stage: ALL });
    }
  };

  const handleDetailAssetOs = (card: BoardCard) => {
    setDetailOsErrors((previous) => Object.fromEntries(Object.entries(previous).filter(([id]) => id !== card.id)));
    actions.detailCardOs.mutate(card.id, {
      onSuccess: () => {
        notify.success(DETAIL_OS_SUCCESS_MESSAGE);
        setAssetPanelCardId((current) => (current === card.id ? null : current));
      },
      onError: (error) => {
        const message = osErrorMessage(error, "Não foi possível detalhar a O.S.");
        setDetailOsErrors((previous) => ({ ...previous, [card.id]: message }));
      },
    });
  };

  const confirmRemoveAssets = () => {
    if (!removingAssets) return;
    if (removingAssets.mode === "single") {
      const target = removingAssets.card;
      actions.deleteCard.mutate(target.id, {
        onSuccess: () => {
          notify.success(REMOVE_PROCESS_SUCCESS_MESSAGE);
          setAssetPanelCardId((current) => (current === target.id ? null : current));
          setSelectedCardIds((previous) => previous.filter((id) => id !== target.id));
        },
        onSettled: () => setRemovingAssets(null),
      });
      return;
    }
    const targetIds = removingAssets.cards.map((card) => card.id);
    actions.removeCardsBatch.mutate(targetIds, {
      onSuccess: (result) => {
        if (result.failed.length === 0) {
          notify.success(result.removed === 1 ? REMOVE_PROCESS_SUCCESS_MESSAGE : "Ativos removidos com sucesso.");
          setSelectedCardIds([]);
          return;
        }
        const reasons = result.failed.map((failure) => `${failure.title}: ${failure.reason}`).join(" · ");
        if (result.removed > 0) notify.warning(`${result.removed} ${result.removed === 1 ? "removido" : "removidos"}. ${reasons}`);
        else notify.errorText(reasons);
        setSelectedCardIds(result.failed.map((failure) => failure.card_id));
      },
      onSettled: () => setRemovingAssets(null),
    });
  };

  const openCreateBoard = () => {
    setBoardNameInput("");
    setBoardDialog("create");
  };
  const openRenameBoard = () => {
    if (!board) return;
    setBoardNameInput(board.name);
    setBoardDialog("rename");
  };
  const submitBoardDialog = () => {
    const clean = boardNameInput.trim();
    if (!clean) {
      notify.errorText("Informe o nome do quadro.");
      return;
    }
    if (boardDialog === "create") {
      actions.createBoard.mutate({ name: clean }, {
        onSuccess: (created) => {
          notify.success(`Quadro ${created.name} criado.`);
          saveSelectedBoardId(created.id);
          setBoardDialog(null);
        },
      });
      return;
    }
    if (boardDialog === "rename" && board) {
      actions.patchBoard.mutate({ id: board.id, name: clean }, {
        onSuccess: (updatedBoard) => {
          notify.success(`Quadro renomeado para ${updatedBoard.name}.`);
          setBoardDialog(null);
        },
      });
    }
  };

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
          <CardTitle className="flex flex-wrap items-center gap-2">
            <Columns3 className="size-5" aria-hidden="true" />
            <span>Kanban{board ? ` · ${board.name}` : ""}</span>
            {board?.kind === "preventive" ? <Badge variant="secondary">Preventiva</Badge> : null}
          </CardTitle>
          <CardDescription className="mt-1.5">
            {board?.description ?? "Cada cartão é um ativo no processo, uma O.S. ou uma não conformidade que ainda espera O.S. As colunas são as etapas do quadro escolhido."}
          </CardDescription>
        </div>
        {canOperate && board ? <div className="flex flex-wrap gap-2">
          {canAddCard ? <Button onClick={() => setAddOpen(true)}><Plus aria-hidden="true" />Adicionar card</Button> : null}
          <Button variant="outline" onClick={() => setLabelsOpen(true)}><Tag aria-hidden="true" />Configurar etiquetas</Button>
        </div> : null}
      </div>

      {board ? <div className="mt-4 flex flex-wrap items-end justify-between gap-3 rounded-lg border bg-muted/20 p-3">
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-56">
            <Label className="mb-1 block text-xs text-muted-foreground">Quadro</Label>
            <Select value={board.id} onValueChange={switchBoard}>
              <SelectTrigger size="sm" className="w-full" aria-label="Quadro"><SelectValue /></SelectTrigger>
              <SelectContent>
                {boards.map((item) => <SelectItem key={item.id} value={item.id}>{boardOptionLabel(item)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {canManageBoards ? <>
            <Button type="button" variant="outline" size="sm" onClick={openCreateBoard}><Plus aria-hidden="true" />Novo quadro</Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="outline" size="sm" aria-label={`Opções do quadro ${board.name}`}>
                  <MoreHorizontal aria-hidden="true" />Gerenciar quadro
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuItem onSelect={openRenameBoard}>Renomear quadro</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={boardMoveDisabled(boards, board.id, "left")} onSelect={() => actions.moveBoard.mutate({ id: board.id, direction: "left" })}>Mover quadro para esquerda</DropdownMenuItem>
                <DropdownMenuItem disabled={boardMoveDisabled(boards, board.id, "right")} onSelect={() => actions.moveBoard.mutate({ id: board.id, direction: "right" })}>Mover quadro para direita</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" disabled={Boolean(deleteBoardReason)} onSelect={() => setRemovingBoard(true)}>Excluir quadro</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </> : null}
        </div>
        {canManageBoards && deleteBoardReason ? <p className="text-xs text-muted-foreground">{deleteBoardReason}</p> : null}
      </div> : null}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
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
              return <QuadroColuna key={stage.id} stage={stage} stages={stages} canOperate={canOperate} canManageStages={canManageStages} actions={actions} shown={inStage.length} filtered={filtered}>
                {inStage.map((card) => <QuadroCard
                  key={card.id}
                  card={card}
                  stages={stages}
                  otherBoards={otherBoards}
                  canOperate={canOperate}
                  busy={actions.moveCard.isPending}
                  detailOsPending={actions.detailCardOs.isPending}
                  detailOsError={detailOsErrors[card.id] ?? null}
                  onDetail={detail.open}
                  onOpenAsset={(item) => setAssetPanelCardId(item.id)}
                  onDetailAssetOs={handleDetailAssetOs}
                  onRemoveAsset={(item) => setRemovingAssets({ mode: "single", card: item })}
                  onMove={requestMove}
                  onOpenDialog={(item, kind) => setDialog({ cardId: item.id, kind })}
                />)}
              </QuadroColuna>;
            })}
          </div>
          <DragOverlay>{dragging ? <div className="w-80 rounded-lg border bg-card p-3 shadow-lg"><QuadroCardBody card={dragging} stages={stages} canOperate={false} busy onDetail={detail.open} onMove={requestMove} onOpenDialog={() => undefined} /></div> : null}</DragOverlay>
        </DndContext> : null}
        {view === "list" ? (cards.length === 0 ? null : <QuadroLista
          cards={cards}
          stages={stages}
          hidden={hiddenColumns}
          canOperate={canOperate}
          selectedIds={selectedCardIds}
          busy={actions.moveCardsBatch.isPending || actions.removeCardsBatch.isPending}
          onSelectionChange={setSelectedCardIds}
          onBatchMove={() => setBatchMoveOpen(true)}
          onBatchRemove={(targetCards) => setRemovingAssets({ mode: "batch", cards: targetCards })}
          onOpen={detail.open}
          onOpenAsset={(item) => setAssetPanelCardId(item.id)}
        />) : null}
        {cards.length === 0 ? <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          <p>{filtered ? "Nenhum cartão com estes filtros" : "Nenhum cartão no quadro"}</p>
          {filtered ? <Button variant="outline" size="sm" className="mt-3" onClick={() => setFilters(DEFAULT_FILTERS)}>Limpar filtros</Button> : null}
        </div> : null}
      </> : null}
    </CardContent>

    {dialog && dialogCard ? <CardDialog card={dialogCard} kind={dialog.kind} members={members} labels={labels} canOperate={canOperate} actions={actions} onClose={() => setDialog(null)} onConfigureLabels={() => setLabelsOpen(true)} /> : null}
    {assetPanelCard ? <AssetCardDialog
      card={assetPanelCard}
      stage={assetPanelStage}
      canOperate={canOperate}
      detailPending={actions.detailCardOs.isPending}
      detailError={detailOsErrors[assetPanelCard.id] ?? null}
      onDetailOs={handleDetailAssetOs}
      onRemove={(item) => setRemovingAssets({ mode: "single", card: item })}
      onClose={() => setAssetPanelCardId(null)}
    /> : null}
    {canOperate ? <BatchMoveDialog
      open={batchMoveOpen}
      onOpenChange={setBatchMoveOpen}
      boards={boards}
      selectedCardIds={selectedCards.map((card) => card.id)}
      actions={actions}
      onSelectionChange={setSelectedCardIds}
      defaultBoardId={board?.id}
    /> : null}
    {canOperate ? <LabelsDialog open={labelsOpen} onOpenChange={setLabelsOpen} labels={labels} actions={actions} /> : null}
    {canAddCard && board ? <AddCardDialog open={addOpen} onOpenChange={setAddOpen} boardId={board.id} firstStageName={stages[0]?.title ?? ""} actions={actions} tenantId={tenantId} /> : null}
    {boardDialog ? <BoardNameDialog mode={boardDialog} value={boardNameInput} pending={actions.createBoard.isPending || actions.patchBoard.isPending} onChange={setBoardNameInput} onClose={() => setBoardDialog(null)} onSubmit={submitBoardDialog} /> : null}
    {removingBoard && board ? <ConfirmDialog open onOpenChange={(open) => { if (!open) setRemovingBoard(false); }} title={`Excluir o quadro ${board.name}?`} description="O quadro e as etapas dele serão excluídos. Só é possível excluir um quadro sem cartões e que não seja o último da empresa." confirmLabel="Excluir quadro" pending={actions.deleteBoard.isPending} onConfirm={() => actions.deleteBoard.mutate(board.id, { onSuccess: () => { notify.success("Quadro excluído."); saveSelectedBoardId(""); }, onSettled: () => setRemovingBoard(false) })} /> : null}
    {removingAssets ? <ConfirmDialog
      open
      onOpenChange={(open) => { if (!open) setRemovingAssets(null); }}
      title={REMOVE_PROCESS_TITLE}
      description={
        removingAssets.mode === "single"
          ? removeFromProcessConfirmText(removingAssets.card.vehicle_plate)
          : removeBatchConfirmText(removingAssets.cards.length)
      }
      cancelLabel="Cancelar"
      confirmLabel="Remover"
      pending={actions.deleteCard.isPending || actions.removeCardsBatch.isPending}
      onConfirm={confirmRemoveAssets}
    /> : null}
    {pendingMove ? <ConfirmDialog open onOpenChange={(open) => { if (!open) setPendingMove(null); }} title={`Mover ${pendingMove.card.vehicle_plate} para ${pendingMove.stage.title}?`} description="Esta etapa é de conclusão. Confirme que o ativo passou nos testes e está pronto." confirmLabel={`Mover para ${pendingMove.stage.title}`} tone="default" pending={actions.moveCard.isPending} onConfirm={() => { const { card, stage } = pendingMove; actions.moveCard.mutate({ cardId: card.id, columnId: stage.id }, { onSuccess: () => notify.success(`Cartão ${cardCode(card)} movido para ${stage.title}.`), onSettled: () => setPendingMove(null) }); }} /> : null}
  </Card>;
}

function BoardNameDialog({ mode, value, pending, onChange, onClose, onSubmit }: { mode: BoardDialogMode; value: string; pending: boolean; onChange(next: string): void; onClose(): void; onSubmit(): void }) {
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{mode === "create" ? "Novo quadro" : "Renomear quadro"}</DialogTitle>
        <DialogDescription>{mode === "create" ? "O novo quadro nasce com as cinco etapas iniciais para você configurar conforme o processo." : "O nome aparece no seletor de quadros da Gestão diária."}</DialogDescription>
      </DialogHeader>
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>
        <div>
          <Label htmlFor="board-name">Nome do quadro</Label>
          <Input id="board-name" className="mt-2" maxLength={80} placeholder="Ex.: Carregamento, Desova, Checklist OEA" value={value} onChange={(event) => onChange(event.target.value)} />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={pending}>{mode === "create" ? "Criar quadro" : "Salvar"}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
