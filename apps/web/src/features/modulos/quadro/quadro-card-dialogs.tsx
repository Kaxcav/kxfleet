/** Janelas abertas pelo cartão: tarefas, comentários, etiquetas e data de entrega. */
import { useState, type FormEvent } from "react";
import { Trash2 } from "lucide-react";
import {
  Badge, Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label, Progress,
} from "ui";
import type { BoardCard, BoardLabel, BoardMember, BoardTask } from "../../../lib/ops/boards-api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { notify } from "../../shared/notify";
import { formatDateTime } from "../../shared/states";
import { MentionEditor } from "./mention-editor";
import type { CardDialogKind } from "./quadro-card";
import type { QuadroActions } from "./quadro-data";
import { cardCode, doneToggleLabel, isoToLocalInput, localInputToIso, taskProgress, visibleTasks } from "./quadro-logic";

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
