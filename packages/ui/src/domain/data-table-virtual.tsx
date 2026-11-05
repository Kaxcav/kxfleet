import { useCallback, useRef } from "react";
import { flexRender, getCoreRowModel, getSortedRowModel, useReactTable, type ColumnDef, type SortingState, type TableMeta } from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { cn } from "cn";

interface DataTableVirtualProps<TData> {
  data: TData[];
  columns: ColumnDef<TData>[];
  meta?: TableMeta<TData>;
  sorting?: SortingState;
  onSortingChange?(sorting: SortingState): void;
  onRowClick?(row: TData): void;
  getRowId?(row: TData): string;
  emptyMessage?: string;
  maxHeight?: number;
  rowHeight?: number;
}

const emptySorting: SortingState = [];
export function DataTableVirtual<TData>({ data, columns, meta, sorting = emptySorting, onSortingChange, onRowClick, getRowId, emptyMessage = "Nenhum registro encontrado.", maxHeight = 620, rowHeight = 80 }: DataTableVirtualProps<TData>) {
  const parentRef = useRef<HTMLDivElement>(null);
  // Seleção e paginação não devem reiniciar o estado da tabela nem recriar um ciclo de resets.
  const table = useReactTable({ data, columns, meta, state: { sorting }, autoResetAll: false, onSortingChange: (updater) => onSortingChange?.(typeof updater === "function" ? updater(sorting) : updater), getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(), getRowId });
  const rows = table.getRowModel().rows;
  const getScrollElement = useCallback(() => parentRef.current, []);
  const estimateSize = useCallback(() => rowHeight, [rowHeight]);
  const virtualizer = useVirtualizer({ count: rows.length, getScrollElement, estimateSize, overscan: 10, useFlushSync: false });
  if (data.length === 0) return <div className="flex min-h-40 items-center justify-center rounded-lg border text-sm text-muted-foreground">{emptyMessage}</div>;
  return (
    <div ref={parentRef} className="scrollbar-thin overflow-auto rounded-lg border" style={{ maxHeight }}>
      <table className="w-full caption-bottom border-collapse text-sm">
        <thead className="sticky top-0 z-10 bg-card shadow-[0_1px_0_var(--border)]">
          {table.getHeaderGroups().map((headerGroup) => <tr key={headerGroup.id}>{headerGroup.headers.map((header) => {
            const sorted = header.column.getIsSorted();
            return <th key={header.id} className="h-11 px-3 text-left font-medium text-muted-foreground" aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : "none"} style={{ width: header.getSize() }}>
              {header.isPlaceholder ? null : header.column.getCanSort() ? <button type="button" className="inline-flex items-center gap-1.5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring" onClick={header.column.getToggleSortingHandler()}>{flexRender(header.column.columnDef.header, header.getContext())}{sorted === "asc" ? <ArrowUp className="size-3.5" aria-hidden="true" /> : sorted === "desc" ? <ArrowDown className="size-3.5" aria-hidden="true" /> : <ArrowUpDown className="size-3.5" aria-hidden="true" />}</button> : flexRender(header.column.columnDef.header, header.getContext())}
            </th>;
          })}</tr>)}
        </thead>
        <tbody style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
          {virtualizer.getVirtualItems().map((virtualRow) => {
            const row = rows[virtualRow.index];
            if (!row) return null;
            return <tr key={row.id} data-index={virtualRow.index} className={cn("absolute left-0 top-0 flex w-full items-center border-b bg-card", onRowClick && "cursor-pointer hover:bg-accent/50")} style={{ height: rowHeight, transform: `translateY(${virtualRow.start}px)` }} onClick={() => onRowClick?.(row.original)} onKeyDown={(event) => { if (onRowClick && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); onRowClick(row.original); } }} tabIndex={onRowClick ? 0 : undefined}>
              {row.getVisibleCells().map((cell) => <td key={cell.id} className="min-h-14 px-3 py-3" style={{ width: cell.column.getSize(), flexShrink: 0 }}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>)}
            </tr>;
          })}
        </tbody>
      </table>
    </div>
  );
}
