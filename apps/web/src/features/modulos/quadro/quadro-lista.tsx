/** Visão "Lista" do quadro: uma linha por cartão, com colunas que cada usuário escolhe. */
import { Columns3 } from "lucide-react";
import {
  Badge, Button, DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuTrigger, Table, TableBody,
  TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import type { BoardCard, BoardStage } from "../../../lib/ops/boards-api";
import { formatDateTime } from "../../shared/states";
import { cardOrderId } from "../os/os-logic";
import { cardCode, formatSpan, LIST_COLUMNS, toggleListColumn, visibleListColumns, type ListColumnKey } from "./quadro-logic";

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
  switch (key) {
    case "id": return <span className="font-mono font-medium">{cardCode(card)}</span>;
    case "description": return <span className="block max-w-xs truncate" title={card.title}>{card.title}</span>;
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
    case "comments": return card.comments_count;
    case "last_moved": return card.last_moved_at ? <time dateTime={card.last_moved_at}>{formatDateTime(card.last_moved_at)}</time> : "--";
  }
}

export function QuadroLista({ cards, stages, hidden, onOpen }: { cards: BoardCard[]; stages: BoardStage[]; hidden: string[]; onOpen(orderId: string): void }) {
  const columns = visibleListColumns(hidden);
  const stageById = new Map(stages.map((stage) => [stage.id, stage]));
  return <Table>
    <TableHeader><TableRow>{columns.map((key) => <TableHead key={key}>{LIST_COLUMNS.find((column) => column.key === key)?.label}</TableHead>)}</TableRow></TableHeader>
    <TableBody>
      {cards.map((card) => {
        const orderId = cardOrderId(card);
        return <TableRow key={card.id} className={orderId ? "cursor-pointer" : ""} onClick={orderId ? () => onOpen(orderId) : undefined}>
          {columns.map((key, index) => <TableCell key={key}>
            {index === 0 && orderId ? <button type="button" className="text-left underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none" onClick={(event) => { event.stopPropagation(); onOpen(orderId); }} aria-label={`Abrir o detalhe de ${cardCode(card)}`}>{cell(key, card, stageById.get(card.column_id))}</button> : cell(key, card, stageById.get(card.column_id))}
          </TableCell>)}
        </TableRow>;
      })}
    </TableBody>
  </Table>;
}
