/** Visão "Lista" do quadro: uma linha por cartão, com colunas configuráveis e seleção para ações em lote. */
import { Columns3 } from "lucide-react";
import {
  Badge, Button, Checkbox, DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuTrigger, Table,
  TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { useEnterpriseStore } from "../../../lib/enterprise-lgpd";
import type { BoardCard, BoardStage } from "../../../lib/ops/boards-api";
import { formatDateTime } from "../../shared/states";
import { cardOrderId } from "../os/os-logic";
import {
  ASSET_NEEDS_DETAIL_BADGE, batchRemoveDisabledReason, cardCode, cardIsAsset, filterSelectedCards, formatSpan, LIST_COLUMNS,
  SELECT_ALL_ARIA_LABEL, selectionCountText, selectRowAriaLabel, toggleCardSelection, toggleListColumn, toggleSelectAllCards,
  visibleListColumns, type ListColumnKey,
} from "./quadro-logic";

export function ListColumnsMenu({ hidden, onChange }: { hidden: string[]; onChange(next: string[]): void }) {
  const visible = visibleListColumns(hidden);
  return <DropdownMenu>
    <DropdownMenuTrigger asChild><Button variant="outline" size="sm"><Columns3 aria-hidden="true" />Configurar colunas</Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      <DropdownMenuLabel>Colunas da lista</DropdownMenuLabel>
      {LIST_COLUMNS.map((column) => <DropdownMenuCheckboxItem
        key={column.key} checked={visible.includes(column.key)} disabled={visible.length === 1 && visible.includes(column.key)}
        onSelect={(event) => event.preventDefault()} onCheckedChange={() => onChange(toggleListColumn(hidden, column.key))}
      >{column.label}</DropdownMenuCheckboxItem>)}
    </DropdownMenuContent>
  </DropdownMenu>;
}

function cell(key: ListColumnKey, card: BoardCard, stage: BoardStage | undefined) {
  const isAsset = cardIsAsset(card);
  switch (key) {
    case "id":
      return (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <span className="font-mono font-medium">{cardCode(card)}</span>
          {isAsset ? <Badge variant="outline" className="border-status-warn/50 bg-status-warn/15 text-foreground">{ASSET_NEEDS_DETAIL_BADGE}</Badge> : null}
        </span>
      );
    case "description":
      if (isAsset) {
        return (
          <span className="block max-w-xs">
            <span className="block truncate" title={card.description || card.title}>{card.description || card.title}</span>
            {card.unit_name ? <span className="block truncate text-xs text-muted-foreground">{card.unit_name}</span> : null}
          </span>
        );
      }
      return <span className="block max-w-xs truncate" title={card.title}>{card.title}</span>;
    case "stage": return stage ? <span className="inline-flex items-center gap-2"><span className="size-2.5 rounded-full" style={{ backgroundColor: stage.color }} aria-hidden="true" />{stage.title}</span> : "--";
    case "labels": return card.labels.length > 0 ? <span className="flex flex-wrap gap-1">{card.labels.map((label) => <Badge key={label.id} variant="outline" style={{ color: label.color, borderColor: label.color }}>{label.name}</Badge>)}</span> : "--";
    case "delivery": return card.due_at ? <time dateTime={card.due_at}>{formatDateTime(card.due_at)}</time> : "--";
    case "members": {
      const names = [card.assignee_name && `Responsável: ${card.assignee_name}`, card.executor_name && `Executor: ${card.executor_name}`].filter(Boolean);
      return names.length > 0 ? <span className="block text-xs">{names.map((name) => <span key={String(name)} className="block">{name}</span>)}</span> : "--";
    }
    case "tasks": return cardOrderId(card) ? <span className={card.tasks_overdue > 0 ? "font-medium text-status-fail" : ""}>{card.tasks_done}/{card.tasks_total}</span> : "--";
    case "time_in_stage": return formatSpan(card.time_in_stage_minutes);
    case "time_in_process": return formatSpan(card.time_in_process_minutes);
    case "comments": return cardOrderId(card) ? card.comments_count : "--";
    case "last_moved": return card.last_moved_at ? <time dateTime={card.last_moved_at}>{formatDateTime(card.last_moved_at)}</time> : "--";
  }
}

export function QuadroLista({
  cards,
  stages,
  hidden,
  canOperate = false,
  selectedIds = [],
  busy = false,
  onSelectionChange,
  onBatchMove,
  onBatchRemove,
  onOpen,
  onOpenAsset,
}: {
  cards: BoardCard[];
  stages: BoardStage[];
  hidden: string[];
  canOperate?: boolean;
  selectedIds?: string[];
  busy?: boolean;
  onSelectionChange?(nextIds: string[]): void;
  onBatchMove?(): void;
  onBatchRemove?(cards: BoardCard[]): void;
  onOpen(orderId: string): void;
  onOpenAsset?(card: BoardCard): void;
}) {
  const { state: enterpriseState } = useEnterpriseStore();
  const sidebarCollapsed = enterpriseState.layout.sidebarStyle === "compact" || enterpriseState.layout.sidebarStyle === "floating";
  const columns = visibleListColumns(hidden);
  const stageById = new Map(stages.map((stage) => [stage.id, stage]));
  const selectedCards = filterSelectedCards(cards, selectedIds);
  const selectedSet = new Set(selectedCards.map((card) => card.id));
  const allSelected = cards.length > 0 && selectedCards.length === cards.length;
  const removeDisabledReason = batchRemoveDisabledReason(selectedCards);
  const disableRemove = busy || Boolean(removeDisabledReason);

  return (
    <div className={canOperate && selectedCards.length > 0 ? "pb-24" : undefined}>
      <Table>
        <TableHeader>
          <TableRow>
            {canOperate ? (
              <TableHead className="w-10">
                <Checkbox
                  checked={allSelected}
                  onCheckedChange={() => onSelectionChange?.(toggleSelectAllCards(cards, selectedIds))}
                  aria-label={SELECT_ALL_ARIA_LABEL}
                />
              </TableHead>
            ) : null}
            {columns.map((key) => <TableHead key={key}>{LIST_COLUMNS.find((column) => column.key === key)?.label}</TableHead>)}
          </TableRow>
        </TableHeader>
        <TableBody>
          {cards.map((card) => {
            const orderId = cardOrderId(card);
            const isAsset = cardIsAsset(card);
            const openRow = orderId ? () => onOpen(orderId) : isAsset && onOpenAsset ? () => onOpenAsset(card) : undefined;
            return (
              <TableRow key={card.id} className={openRow ? "cursor-pointer" : ""} onClick={openRow}>
                {canOperate ? (
                  <TableCell className="w-10" onClick={(event) => event.stopPropagation()}>
                    <Checkbox
                      checked={selectedSet.has(card.id)}
                      onCheckedChange={() => onSelectionChange?.(toggleCardSelection(selectedIds, card.id))}
                      aria-label={selectRowAriaLabel(card)}
                    />
                  </TableCell>
                ) : null}
                {columns.map((key, index) => (
                  <TableCell key={key}>
                    {index === 0 && openRow ? (
                      <button
                        type="button"
                        className="text-left underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none"
                        onClick={(event) => { event.stopPropagation(); openRow(); }}
                        aria-label={`Abrir o detalhe de ${cardCode(card)}`}
                      >
                        {cell(key, card, stageById.get(card.column_id))}
                      </button>
                    ) : cell(key, card, stageById.get(card.column_id))}
                  </TableCell>
                ))}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>

      {canOperate && selectedCards.length > 0 ? (
        <div
          className={`pointer-events-none fixed inset-x-4 bottom-4 z-40 flex justify-center ${
            sidebarCollapsed ? "lg:left-20 lg:right-6" : "lg:left-64 lg:right-6"
          }`}
        >
          <div
            role="region"
            aria-label="Ações em lote"
            className="pointer-events-auto flex w-full max-w-4xl flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/40 bg-card/95 px-4 py-3 shadow-lg backdrop-blur"
          >
            <div className="flex flex-wrap items-center gap-2">
              <strong className="mr-2 text-sm" role="status" aria-live="polite">
                {selectionCountText(selectedCards.length)}
              </strong>
              {removeDisabledReason ? (
                <span className="text-xs text-muted-foreground">{removeDisabledReason}</span>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" disabled={busy} onClick={() => onBatchMove?.()}>
                Mover
              </Button>
              <span className="inline-flex" title={!busy ? removeDisabledReason : undefined}>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={disableRemove}
                  onClick={() => onBatchRemove?.(selectedCards)}
                >
                  Remover do processo
                </Button>
              </span>
              <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => onSelectionChange?.([])}>
                Limpar seleção
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
