/** Cartão do quadro: resumo da O.S. ou cartão de ativo + etiquetas, data de entrega, selos de prazo, tempos e ações. */
import { useDraggable } from "@dnd-kit/core";
import { CalendarDays, CheckSquare, GripVertical, MessageSquare, MoreHorizontal, Tag, Trash2, Wrench } from "lucide-react";
import {
  Badge, Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "ui";
import type { KanbanCard } from "../../../lib/ops-api";
import type { Board, BoardCard, BoardStage } from "../../../lib/ops/boards-api";
import { formatDateTime } from "../../shared/states";
import { OsCardSummary } from "../os/os-card";
import {
  ASSET_NEEDS_DETAIL_BADGE, cardCode, cardIsAsset, cardIsMovable, cardIsOrder, dueBadge, formatSpan, slaBadge,
  type BadgeTone, type DeadlineBadge,
} from "./quadro-logic";

const TONE_CLASS: Record<BadgeTone, string> = {
  ok: "border-status-ok/40 bg-status-ok/10 text-status-ok",
  warn: "border-status-warn/50 bg-status-warn/15 text-foreground",
  fail: "border-status-fail/30 bg-status-fail/10 text-status-fail",
  neutral: "",
};

export type CardDialogKind = "tasks" | "comments" | "labels" | "delivery";

export function DeadlineChip({ title, badge }: { title: string; badge: DeadlineBadge }) {
  return <span className="inline-flex flex-wrap items-center gap-1 text-xs">
    <span className="text-muted-foreground">{title}</span>
    <Badge variant="outline" className={TONE_CLASS[badge.tone]}>{badge.label}</Badge>
    {badge.detail ? <span className="text-muted-foreground">{badge.detail}</span> : null}
  </span>;
}

function AssetCardSummary({ card, onOpenAsset }: { card: BoardCard; onOpenAsset?(card: BoardCard): void }) {
  return (
    <button
      type="button"
      onClick={() => onOpenAsset?.(card)}
      className="w-full cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      aria-label={`Abrir painel do ativo ${card.vehicle_plate}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline" className={TONE_CLASS.warn}>{ASSET_NEEDS_DETAIL_BADGE}</Badge>
        {card.sla_breached ? <Badge variant="destructive">Atrasado</Badge> : null}
      </div>
      <h5 className="mt-3 font-mono text-sm font-semibold leading-5 underline-offset-2 hover:underline">{card.vehicle_plate}</h5>
      {card.description ? <p className="mt-1 text-xs leading-5 text-muted-foreground">{card.description}</p> : null}
      <dl className="mt-3 space-y-1 text-xs">
        <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Placa</dt><dd className="text-right font-mono font-medium">{card.vehicle_plate}</dd></div>
        <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Filial</dt><dd className="text-right">{card.unit_name || "Não informada"}</dd></div>
      </dl>
    </button>
  );
}

interface QuadroCardProps {
  card: BoardCard;
  stages: BoardStage[];
  otherBoards?: Board[];
  canOperate: boolean;
  busy: boolean;
  detailOsPending?: boolean;
  detailOsError?: string | null;
  onDetail(orderId: string): void;
  onOpenAsset?(card: BoardCard): void;
  onDetailAssetOs?(card: BoardCard): void;
  onRemoveAsset?(card: BoardCard): void;
  onMove(card: BoardCard, stage: BoardStage): void;
  onOpenDialog(card: BoardCard, kind: CardDialogKind): void;
}

/** Corpo do cartão (também usado dentro do DragOverlay). */
export function QuadroCardBody({
  card,
  stages,
  otherBoards,
  canOperate,
  busy,
  detailOsPending,
  detailOsError,
  onDetail,
  onOpenAsset,
  onDetailAssetOs,
  onRemoveAsset,
  onMove,
  onOpenDialog,
  handle,
}: QuadroCardProps & { handle?: React.ReactNode }) {
  const isOrder = cardIsOrder(card);
  const isAsset = cardIsAsset(card);
  const movable = cardIsMovable(card, canOperate);
  const due = isOrder ? dueBadge(card.due_state, card.due_remaining_minutes) : undefined;
  const sla = slaBadge(card.sla_state, card.sla_limit_minutes);
  const code = cardCode(card);
  const otherTargets = (otherBoards ?? []).filter((targetBoard) => !isAsset || targetBoard.kind !== "preventive").flatMap((targetBoard) => {
    const firstOpen = targetBoard.columns.find((col) => col.step === "open") ?? targetBoard.columns[0];
    return firstOpen ? [{ board: targetBoard, stage: firstOpen }] : [];
  });
  return <>
    <div className="flex items-start justify-between gap-1">
      <div className="min-w-0 flex-1">
        {isAsset ? <AssetCardSummary card={card} onOpenAsset={onOpenAsset} /> : <OsCardSummary card={card as KanbanCard} onDetail={onDetail} />}
      </div>
      <div className="-mr-1 -mt-1 flex shrink-0 flex-col items-center">
        {handle}
        {movable ? <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={`Mais opções do cartão ${code}`} disabled={busy}><MoreHorizontal aria-hidden="true" /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-h-80 overflow-y-auto">
            <DropdownMenuLabel>Mover card</DropdownMenuLabel>
            {stages.map((stage) => <DropdownMenuItem key={stage.id} disabled={stage.id === card.column_id} onSelect={() => onMove(card, stage)}>
              <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: stage.color }} aria-hidden="true" />{stage.title}{stage.id === card.column_id ? " (etapa atual)" : ""}
            </DropdownMenuItem>)}
            {otherTargets.length > 0 ? <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Mover para outro quadro</DropdownMenuLabel>
              {otherTargets.map(({ board: targetBoard, stage }) => <DropdownMenuItem key={targetBoard.id} onSelect={() => onMove(card, stage)}>
                <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: stage.color }} aria-hidden="true" />{targetBoard.name} ({stage.title})
              </DropdownMenuItem>)}
            </> : null}
            {isOrder ? <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => onOpenDialog(card, "labels")}><Tag aria-hidden="true" />Etiquetas</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onOpenDialog(card, "delivery")}><CalendarDays aria-hidden="true" />Data de entrega</DropdownMenuItem>
            </> : null}
            {isAsset ? <>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={detailOsPending} onSelect={() => onDetailAssetOs?.(card)}>
                <Wrench aria-hidden="true" />Detalhar O.S
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={() => onRemoveAsset?.(card)}>
                <Trash2 aria-hidden="true" />Remover do processo
              </DropdownMenuItem>
            </> : null}
          </DropdownMenuContent>
        </DropdownMenu> : null}
      </div>
    </div>

    {isOrder && card.labels.length > 0 ? <ul className="mt-3 flex flex-wrap gap-1" aria-label="Etiquetas">
      {card.labels.map((label) => <li key={label.id}><Badge variant="outline" style={{ color: label.color, borderColor: label.color }}>{label.name}</Badge></li>)}
    </ul> : null}

    {isOrder ? <p className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
      <span className="text-muted-foreground">Data de entrega</span>
      {card.due_at ? <time dateTime={card.due_at} className="font-medium">{formatDateTime(card.due_at)}</time> : <span className="text-muted-foreground">Sem data</span>}
    </p> : null}

    {due || sla ? <div className="mt-2 space-y-1">
      {due ? <DeadlineChip title="Entrega" badge={due} /> : null}
      {sla ? <div><DeadlineChip title="Etapa" badge={sla} /></div> : null}
    </div> : null}

    <dl className="mt-3 space-y-1 text-xs">
      <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Tempo na etapa</dt><dd className="font-mono tabular-nums">{formatSpan(card.time_in_stage_minutes)}</dd></div>
      <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Tempo no processo</dt><dd className="font-mono tabular-nums">{formatSpan(card.time_in_process_minutes)}</dd></div>
    </dl>

    {isAsset && detailOsError ? <p role="alert" className="mt-2 text-xs text-status-fail">{detailOsError}</p> : null}

    {isOrder ? <div className="mt-3 flex flex-wrap gap-2 border-t pt-3">
      <Button size="sm" variant="outline" onClick={() => onOpenDialog(card, "tasks")} className={card.tasks_overdue > 0 ? "border-status-fail/40 text-status-fail" : ""}>
        <CheckSquare aria-hidden="true" />Tarefas ({card.tasks_done}/{card.tasks_total})
      </Button>
      <Button size="sm" variant="outline" onClick={() => onOpenDialog(card, "comments")}><MessageSquare aria-hidden="true" />Comentários ({card.comments_count})</Button>
    </div> : null}
  </>;
}

export function QuadroCard(props: QuadroCardProps) {
  const { card } = props;
  const movable = cardIsMovable(card, props.canOperate);
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: card.id, disabled: !movable });
  const handle = movable ? <Button variant="ghost" size="icon-sm" className="cursor-grab touch-none" aria-label={`Arrastar o cartão ${cardCode(card)} para outra etapa`} {...attributes} {...listeners}><GripVertical aria-hidden="true" /></Button> : null;
  return <article ref={setNodeRef} className={`rounded-lg border bg-card p-3 shadow-sm ${isDragging ? "opacity-40" : ""}`} aria-label={`Cartão ${cardCode(card)}`}>
    <QuadroCardBody {...props} handle={handle} />
  </article>;
}
