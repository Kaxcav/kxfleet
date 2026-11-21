/** Janelas abertas pelo cartão ou pela lista: tarefas, comentários, etiquetas, data de entrega, painel do cartão de ativo e mover em lote. */
import { useState, type FormEvent } from "react";
import { Trash2 } from "lucide-react";
import {
  Badge, Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label, Progress,
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "ui";
import type { BatchCardFailure, Board, BoardCard, BoardLabel, BoardMember, BoardStage, BoardTask } from "../../../lib/ops/boards-api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { notify } from "../../shared/notify";
import { formatDateTime } from "../../shared/states";
import { MentionEditor } from "./mention-editor";
import type { CardDialogKind } from "./quadro-card";
import type { QuadroActions } from "./quadro-data";
import {
  ASSET_NEEDS_DETAIL_BADGE, ASSET_PANEL_HINT, batchMoveFailureHeading, cardCode, doneToggleLabel, formatSpan, isoToLocalInput,
  localInputToIso, movableProcessBoards, stagesForProcessBoard, summarizeBatchMove, taskProgress, validateBatchMoveInput, visibleTasks,
} from "./quadro-logic";

interface Props {
  card: BoardCard;
  kind: CardDialogKind;
  members: BoardMember[];
  labels: BoardLabel[];
  canOperate: boolean;
  actions: QuadroActions;
  onClose(): void;
  onConfigureLabels(): void;
}

const TITLES: Record<CardDialogKind, string> = { tasks: "Tarefas", comments: "Comentários", labels: "Etiquetas do cartão", delivery: "Data de entrega" };

export function CardDialog({ card, kind, members, labels, canOperate, actions, onClose, onConfigureLabels }: Props) {
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>{TITLES[kind]} · {cardCode(card)}</DialogTitle>
        <DialogDescription>{card.title}</DialogDescription>
      </DialogHeader>
      {kind === "tasks" ? <TasksPanel card={card} canOperate={canOperate} actions={actions} /> : null}
      {kind === "comments" ? <CommentsPanel card={card} members={members} canOperate={canOperate} actions={actions} /> : null}
      {kind === "labels" ? <LabelsPanel card={card} labels={labels} actions={actions} onClose={onClose} onConfigureLabels={onConfigureLabels} /> : null}
      {kind === "delivery" ? <DeliveryPanel card={card} actions={actions} onClose={onClose} /> : null}
    </DialogContent>
  </Dialog>;
}

function TasksPanel({ card, canOperate, actions }: { card: BoardCard; canOperate: boolean; actions: QuadroActions }) {
  const [hideDone, setHideDone] = useState(false);
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [removing, setRemoving] = useState<BoardTask | null>(null);
  const progress = taskProgress(card.tasks);
  const shown = visibleTasks(card.tasks, hideDone);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = title.trim();
    if (!text) { notify.errorText("Escreva o nome da tarefa."); return; }
    actions.addTask.mutate({ cardId: card.id, title: text, dueAt: localInputToIso(due) ?? undefined }, { onSuccess: () => { setTitle(""); setDue(""); } });
  };
  return <div className="space-y-4">
    <div>
      <div className="mb-1 flex items-center justify-between text-sm"><span>Progresso</span><strong className="font-mono tabular-nums">{progress.done}/{progress.total}</strong></div>
      <Progress value={progress.percent} aria-label={`Tarefas concluídas: ${progress.done} de ${progress.total}`} />
    </div>
    {progress.done > 0 ? <Button type="button" variant="ghost" size="sm" onClick={() => setHideDone((value) => !value)}>{doneToggleLabel(hideDone, progress.done)}</Button> : null}
    {card.tasks.length === 0 ? <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">Nenhuma tarefa neste cartão.</p> : null}
    <ul className="space-y-2">
      {shown.map((task) => <li key={task.id} className={`flex items-start gap-3 rounded-md border p-2 ${task.overdue && !task.done ? "border-status-fail/40 bg-status-fail/10" : ""}`}>
        <Checkbox id={`task-${task.id}`} checked={task.done} disabled={!canOperate || actions.toggleTask.isPending} onCheckedChange={() => actions.toggleTask.mutate({ cardId: card.id, taskId: task.id })} className="mt-0.5" />
        <div className="min-w-0 flex-1">
          <Label htmlFor={`task-${task.id}`} className={`text-sm ${task.done ? "text-muted-foreground line-through" : ""}`}>{task.title}</Label>
          {task.due_at ? <p className="mt-0.5 text-xs text-muted-foreground">Prazo: <time dateTime={task.due_at}>{formatDateTime(task.due_at)}</time>{task.overdue && !task.done ? <Badge variant="outline" className="ml-2 border-status-fail/30 bg-status-fail/10 text-status-fail">Atrasada</Badge> : null}</p> : null}
        </div>
        {canOperate ? <Button type="button" variant="ghost" size="icon-sm" aria-label={`Excluir a tarefa ${task.title}`} onClick={() => setRemoving(task)}><Trash2 aria-hidden="true" /></Button> : null}
      </li>)}
    </ul>
    {canOperate ? <form onSubmit={submit} className="space-y-3 border-t pt-4">
      <div><Label htmlFor="task-title">Nome da tarefa</Label><Input id="task-title" className="mt-2" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} /></div>
      <div><Label htmlFor="task-due">Prazo (opcional)</Label><Input id="task-due" className="mt-2" type="datetime-local" value={due} onChange={(event) => setDue(event.target.value)} /></div>
      <Button type="submit" disabled={actions.addTask.isPending}>Adicionar tarefa</Button>
    </form> : null}
    {removing ? <ConfirmDialog open onOpenChange={(open) => { if (!open) setRemoving(null); }} title="Excluir a tarefa?" description={`"${removing.title}" será removida do cartão e não poderá ser recuperada.`} confirmLabel="Excluir tarefa" pending={actions.deleteTask.isPending} onConfirm={() => actions.deleteTask.mutate({ cardId: card.id, taskId: removing.id }, { onSettled: () => setRemoving(null) })} /> : null}
  </div>;
}

function CommentsPanel({ card, members, canOperate, actions }: { card: BoardCard; members: BoardMember[]; canOperate: boolean; actions: QuadroActions }) {
  return <div className="space-y-4">
    {card.comments.length === 0 ? <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">Nenhum comentário ainda.</p> : null}
    <ul className="space-y-2">
      {card.comments.map((comment) => <li key={comment.id} className="rounded-md bg-muted/50 p-3 text-sm">
        <div className="flex items-center justify-between gap-2"><strong>{comment.author_name}</strong><time className="text-xs text-muted-foreground" dateTime={comment.created_at}>{formatDateTime(comment.created_at)}</time></div>
        <p className="mt-1 whitespace-pre-wrap leading-5">{comment.body}</p>
        {comment.mentions.length > 0 ? <div className="mt-2 flex flex-wrap gap-1">{comment.mentions.map((name) => <Badge key={name} variant="outline">@{name}</Badge>)}</div> : null}
      </li>)}
    </ul>
    {canOperate ? <MentionEditor members={members} pending={actions.addComment.isPending} onSubmit={(body, mentionIds) => actions.addComment.mutateAsync({ cardId: card.id, body, mentionIds }).then(() => notify.success("Comentário adicionado ao cartão."))} /> : null}
  </div>;
}

function LabelsPanel({ card, labels, actions, onClose, onConfigureLabels }: { card: BoardCard; labels: BoardLabel[]; actions: QuadroActions; onClose(): void; onConfigureLabels(): void }) {
  const [selected, setSelected] = useState<string[]>(card.labels.map((label) => label.id));
  const toggle = (id: string) => setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  return <div className="space-y-4">
    {labels.length === 0 ? <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">Nenhuma etiqueta criada ainda. Use "Configurar etiquetas" para criar a primeira.</p> : null}
    <ul className="space-y-2">
      {labels.map((label) => <li key={label.id} className="flex items-center gap-3 rounded-md border p-2">
        <Checkbox id={`label-${label.id}`} checked={selected.includes(label.id)} onCheckedChange={() => toggle(label.id)} />
        <Label htmlFor={`label-${label.id}`} className="flex-1"><Badge variant="outline" style={{ color: label.color, borderColor: label.color }}>{label.name}</Badge></Label>
      </li>)}
    </ul>
    <DialogFooter className="gap-2 sm:justify-between">
      <Button type="button" variant="outline" onClick={() => { onClose(); onConfigureLabels(); }}>Configurar etiquetas</Button>
      <Button type="button" disabled={actions.patchCard.isPending} onClick={() => actions.patchCard.mutate({ cardId: card.id, patch: { label_ids: selected } }, { onSuccess: () => { notify.success("Etiquetas do cartão salvas."); onClose(); } })}>Salvar etiquetas</Button>
    </DialogFooter>
  </div>;
}

function DeliveryPanel({ card, actions, onClose }: { card: BoardCard; actions: QuadroActions; onClose(): void }) {
  const [value, setValue] = useState(isoToLocalInput(card.due_at));
  const save = (deliveryAt: string | null, message: string) => actions.patchCard.mutate({ cardId: card.id, patch: { delivery_at: deliveryAt } }, { onSuccess: () => { notify.success(message); onClose(); } });
  return <div className="space-y-4">
    <div><Label htmlFor="delivery-at">Data de entrega</Label><Input id="delivery-at" className="mt-2" type="datetime-local" value={value} onChange={(event) => setValue(event.target.value)} /></div>
    <DialogFooter className="gap-2 sm:justify-between">
      <Button type="button" variant="outline" disabled={!card.due_at || actions.patchCard.isPending} onClick={() => save(null, "Data de entrega removida.")}>Limpar</Button>
      <Button type="button" disabled={!localInputToIso(value) || actions.patchCard.isPending} onClick={() => save(localInputToIso(value), "Data de entrega salva.")}>Salvar</Button>
    </DialogFooter>
  </div>;
}

export function AssetCardDialog({
  card,
  stage,
  canOperate,
  detailPending,
  detailError,
  onDetailOs,
  onRemove,
  onClose,
}: {
  card: BoardCard;
  stage: BoardStage | undefined;
  canOperate: boolean;
  detailPending: boolean;
  detailError: string | null;
  onDetailOs(card: BoardCard): void;
  onRemove(card: BoardCard): void;
  onClose(): void;
}) {
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle className="font-mono">{card.vehicle_plate}</DialogTitle>
            <Badge variant="outline" className="border-status-warn/50 bg-status-warn/15 text-foreground">{ASSET_NEEDS_DETAIL_BADGE}</Badge>
          </div>
          <DialogDescription>{card.description || "Ativo no processo aguardando detalhamento da O.S."}</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-2 gap-3 rounded-lg border bg-muted/20 p-3 text-sm">
          <div>
            <dt className="text-xs font-semibold text-muted-foreground">Ativo</dt>
            <dd className="mt-1 font-mono font-semibold">{card.vehicle_plate}</dd>
            {card.description ? <dd className="text-xs text-muted-foreground">{card.description}</dd> : null}
          </div>
          <div>
            <dt className="text-xs font-semibold text-muted-foreground">Filial</dt>
            <dd className="mt-1">{card.unit_name || "Não informada"}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-muted-foreground">Etapa</dt>
            <dd className="mt-1">{stage ? stage.title : "--"}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-muted-foreground">Tempo na etapa</dt>
            <dd className="mt-1 font-mono tabular-nums">{formatSpan(card.time_in_stage_minutes)}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-muted-foreground">Tempo no processo</dt>
            <dd className="mt-1 font-mono tabular-nums">{formatSpan(card.time_in_process_minutes)}</dd>
          </div>
        </dl>
        <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
          {ASSET_PANEL_HINT}
        </p>
        {detailError ? <p role="alert" className="text-sm text-status-fail">{detailError}</p> : null}
        <DialogFooter className="gap-2 sm:justify-between">
          {canOperate ? (
            <Button type="button" variant="outline" onClick={() => onRemove(card)}>
              Remover do processo
            </Button>
          ) : <span />}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" onClick={onClose}>Fechar</Button>
            {canOperate ? (
              <Button type="button" disabled={detailPending} onClick={() => onDetailOs(card)}>
                Detalhar O.S
              </Button>
            ) : null}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function BatchMoveDialog({
  open,
  onOpenChange,
  boards,
  selectedCardIds,
  actions,
  onSelectionChange,
  defaultBoardId,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  boards: Board[];
  selectedCardIds: string[];
  actions: QuadroActions;
  onSelectionChange(nextIds: string[]): void;
  /** Quadro aberto na tela: vem marcado em Processo (o comum é mover dentro do mesmo processo). */
  defaultBoardId?: string;
}) {
  const [chosenBoardId, setProcessBoardId] = useState("");
  const [stageId, setStageId] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [failedResult, setFailedResult] = useState<{ moved: number; failed: BatchCardFailure[] } | null>(null);

  const processBoards = movableProcessBoards(boards);
  const processBoardId = chosenBoardId || (processBoards.some((item) => item.id === defaultBoardId) ? defaultBoardId ?? "" : "");
  const stages = stagesForProcessBoard(processBoards, processBoardId);

  const close = (next: boolean) => {
    if (!next) {
      setProcessBoardId("");
      setStageId("");
      setValidationError(null);
      setFailedResult(null);
    }
    onOpenChange(next);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const problem = validateBatchMoveInput(processBoardId, stageId);
    if (problem) {
      setValidationError(problem);
      return;
    }
    setValidationError(null);
    setFailedResult(null);
    actions.moveCardsBatch.mutate(
      { cardIds: selectedCardIds, columnId: stageId },
      {
        onSuccess: (result) => {
          const summary = summarizeBatchMove(result);
          if (summary.allMoved) {
            notify.success(summary.summaryText);
            onSelectionChange([]);
            close(false);
            return;
          }
          setFailedResult({ moved: result.moved, failed: summary.failed });
          onSelectionChange(summary.remainingSelectedIds);
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Mover</DialogTitle>
          <DialogDescription>Escolha o processo e a etapa de destino para os cartões selecionados.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={submit}>
          <div>
            <Label htmlFor="batch-move-process">Processo</Label>
            <Select
              value={processBoardId}
              onValueChange={(value) => {
                setProcessBoardId(value);
                setStageId("");
                setValidationError(null);
              }}
            >
              <SelectTrigger id="batch-move-process" className="mt-2 w-full" aria-label="Processo">
                <SelectValue placeholder="Selecione o processo" />
              </SelectTrigger>
              <SelectContent>
                {processBoards.map((item) => (
                  <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="batch-move-stage">Etapa</Label>
            <Select
              value={stageId}
              onValueChange={(value) => {
                setStageId(value);
                setValidationError(null);
              }}
              disabled={!processBoardId}
            >
              <SelectTrigger id="batch-move-stage" className="mt-2 w-full" aria-label="Etapa">
                <SelectValue placeholder="Selecione a etapa" />
              </SelectTrigger>
              <SelectContent>
                {stages.map((stage) => (
                  <SelectItem key={stage.id} value={stage.id}>{stage.title}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {validationError ? <p role="alert" className="text-sm text-status-fail">{validationError}</p> : null}
          {failedResult ? (
            <div role="alert" className="space-y-2 rounded-md border border-status-fail/40 bg-status-fail/10 p-3 text-sm">
              <p className="font-medium text-status-fail">{batchMoveFailureHeading(failedResult.moved, failedResult.failed.length)}</p>
              <ul className="list-disc space-y-1 pl-5 text-xs">
                {failedResult.failed.map((item) => (
                  <li key={item.card_id}>
                    <strong>{item.title}</strong>: {item.reason}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => close(false)}>Cancelar</Button>
            <Button type="submit" disabled={actions.moveCardsBatch.isPending}>Mover</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
