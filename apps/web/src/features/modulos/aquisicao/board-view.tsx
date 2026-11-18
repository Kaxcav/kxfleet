import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { LayoutGrid, List, Search } from "lucide-react";
import {
  Badge, Button, Card, CardContent, EmptyState, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  Switch, Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { api } from "../../../lib/api";
import type { AcqCard } from "../../../lib/ops/acquisition-api";
import { unwrap, useBusinessContext } from "../../shared/api";
import { ErrorState, formatDateTime, PageSkeleton } from "../../shared/states";
import { useDebouncedValue } from "../os/os-data";
import {
  ALL, EMPTY_FILTERS, FALLBACK_PHASES, filtersToQuery, hasActiveFilters, originLabel, phaseLabel, priorityLabel, type BoardFilters,
} from "./acquisition-logic";
import { useBoard, useResponsibles } from "./use-acquisition";

function PriorityBadge({ priority }: { priority: string }) {
  if (priority === "normal") return <Badge variant="outline">{priorityLabel(priority)}</Badge>;
  return <Badge variant={priority === "critical_aog" ? "destructive" : "secondary"}>{priorityLabel(priority)}</Badge>;
}

function CardButton({ card, onOpen }: { card: AcqCard; onOpen(id: string): void }) {
  const asset = [card.vehicle_plate, card.vehicle_fleet].filter(Boolean).join(" · ");
  return <button type="button" onClick={() => onOpen(card.id)} className="w-full rounded-lg border bg-card p-3 text-left text-sm shadow-xs hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring">
    <span className="flex items-center justify-between gap-2"><strong className="font-mono">{card.code}</strong><PriorityBadge priority={card.priority} /></span>
    {asset ? <span className="mt-2 block font-medium">{asset}</span> : null}
    {card.vehicle_model ? <span className="block text-xs text-muted-foreground">{card.vehicle_model}</span> : null}
    <span className="mt-2 block text-xs text-muted-foreground">{originLabel(card.origin)}{card.origin_code ? ` · ${card.origin_code}` : ""}</span>
    <span className="mt-1 block text-xs text-muted-foreground">{card.owner_name ? `Responsável: ${card.owner_name}` : "Sem responsável"}</span>
    <span className="mt-1 flex items-center justify-between gap-2 text-xs text-muted-foreground"><span>{card.parts_quantity} {card.parts_quantity === 1 ? "peça" : "peças"}</span>{card.canceled ? <Badge variant="outline">Cancelada</Badge> : null}</span>
  </button>;
}

export function BoardView({ onOpen }: { onOpen(id: string): void }) {
  const { tenantId } = useBusinessContext();
  const [filters, setFilters] = useState<BoardFilters>(EMPTY_FILTERS);
  const [mode, setMode] = useState<"board" | "list">("board");
  const debouncedSearch = useDebouncedValue(filters.q, 300);
  const board = useBoard(filtersToQuery({ ...filters, q: debouncedSearch }));
  const responsibles = useResponsibles(true);
  const units = useQuery({ queryKey: ["acq-units", tenantId], staleTime: 60_000, queryFn: () => unwrap(api.GET("/units", { params: { query: { limit: 100 } } })) });
  const set = <K extends keyof BoardFilters>(key: K, value: BoardFilters[K]) => setFilters((previous) => ({ ...previous, [key]: value }));
  const phases = board.data?.phases ?? FALLBACK_PHASES;
  const cards = board.data?.items ?? [];

  const filterSelect = (id: string, label: string, value: string, onChange: (value: string) => void, options: { value: string; label: string }[]) => (
    <div className="min-w-40"><Label htmlFor={id} className="sr-only">{label}</Label>
      <Select value={value} onValueChange={onChange}><SelectTrigger id={id} className="w-full" aria-label={label}><SelectValue placeholder={label} /></SelectTrigger>
        <SelectContent><SelectItem value={ALL}>{label}</SelectItem>{options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent></Select></div>
  );

  return <div>
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <div className="relative min-w-64 flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input aria-label="Buscar cotações" className="pl-9" placeholder="Buscar por cotação, placa ou frota" value={filters.q} onChange={(event) => set("q", event.target.value)} />
      </div>
      <div className="flex gap-1" role="group" aria-label="Forma de ver">
        <Button size="sm" variant={mode === "board" ? "default" : "outline"} aria-pressed={mode === "board"} onClick={() => setMode("board")}><LayoutGrid aria-hidden="true" />Quadro</Button>
        <Button size="sm" variant={mode === "list" ? "default" : "outline"} aria-pressed={mode === "list"} onClick={() => setMode("list")}><List aria-hidden="true" />Lista</Button>
      </div>
    </div>
    <div className="mb-4 flex flex-wrap items-center gap-2">
      {filterSelect("acq-f-owner", "Responsável", filters.owner, (value) => set("owner", value), [
        { value: "none", label: "Sem responsável" }, { value: "me", label: "Atribuídas a mim" },
        ...(responsibles.data?.items ?? []).map((person) => ({ value: person.user_id, label: person.name })),
      ])}
      {filterSelect("acq-f-origin", "Tipo", filters.origin, (value) => set("origin", value), [{ value: "os", label: "O.S" }, { value: "replenishment", label: "Reposição" }])}
      {filterSelect("acq-f-priority", "Criticidade", filters.priority, (value) => set("priority", value), [
        { value: "normal", label: "Normal" }, { value: "urgent", label: "Urgente" }, { value: "critical_aog", label: "Crítica · ativo parado" },
      ])}
      {filterSelect("acq-f-unit", "Filial", filters.unit, (value) => set("unit", value), (units.data?.items ?? []).map((unit) => ({ value: unit.id, label: unit.name })))}
      <div className="min-w-44"><Label htmlFor="acq-f-phase" className="sr-only">Fase</Label>
        <Select value={filters.phase} onValueChange={(value) => set("phase", value)}><SelectTrigger id="acq-f-phase" className="w-full" aria-label="Fase"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={ALL}>Todas as fases</SelectItem>{phases.map((phase) => <SelectItem key={phase.key} value={phase.key}>{phase.label}</SelectItem>)}<SelectItem value="canceled">Canceladas</SelectItem></SelectContent></Select></div>
      <div className="min-w-44"><Label htmlFor="acq-f-order" className="sr-only">Ordenar por</Label>
        <Select value={filters.oldestFirst ? "old" : "new"} onValueChange={(value) => set("oldestFirst", value === "old")}><SelectTrigger id="acq-f-order" className="w-full" aria-label="Ordenar por"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="new">Mais recentes</SelectItem><SelectItem value="old">Mais antigas</SelectItem></SelectContent></Select></div>
      <div className="flex items-center gap-2 rounded-md border px-3 py-1.5"><Switch id="acq-f-canceled" checked={filters.showCanceled} onCheckedChange={(checked) => set("showCanceled", checked)} /><Label htmlFor="acq-f-canceled" className="cursor-pointer">Mostrar canceladas</Label></div>
      {hasActiveFilters(filters) ? <Button size="sm" variant="ghost" onClick={() => setFilters(EMPTY_FILTERS)}>Limpar filtros</Button> : null}
    </div>

    {board.isPending ? <PageSkeleton cards={3} /> : board.error ? <ErrorState error={board.error} onRetry={() => void board.refetch()} /> : cards.length === 0 ? (
      <Card><CardContent><EmptyState title={hasActiveFilters(filters) ? "Nenhuma cotação com esses filtros" : "Nenhuma cotação ainda"} description={hasActiveFilters(filters) ? "Mude ou limpe os filtros para ver outras cotações." : "Use o botão Solicitar orçamento para criar a primeira."} /></CardContent></Card>
    ) : mode === "board" ? (
      <div className="grid gap-3 overflow-x-auto pb-2 [grid-auto-columns:minmax(16rem,1fr)] [grid-auto-flow:column]">
        {phases.map((phase) => {
          const column = cards.filter((card) => card.phase === phase.key);
          return <section key={phase.key} aria-label={phase.label} className="rounded-lg bg-muted/40 p-2">
            <h3 className="mb-2 flex items-center justify-between px-1 text-sm font-semibold">{phase.label}<Badge variant="outline">{column.length}</Badge></h3>
            <div className="space-y-2">{column.length === 0 ? <p className="px-1 py-4 text-center text-xs text-muted-foreground">Nenhuma cotação</p> : column.map((card) => <CardButton key={card.id} card={card} onOpen={onOpen} />)}</div>
          </section>;
        })}
      </div>
    ) : (
      <Card><CardContent className="overflow-x-auto">
        <Table>
          <TableHeader><TableRow>{["Nº Cotação", "ID", "Modelo", "Origem", "Cód. Origem", "Criticidade", "Qtd. Peças", "Distribuidores", "Fase", "Responsável", "Criado em", "Concluído em"].map((head) => <TableHead key={head}>{head}</TableHead>)}</TableRow></TableHeader>
          <TableBody>{cards.map((card) => <TableRow key={card.id} className="cursor-pointer" onClick={() => onOpen(card.id)}>
            <TableCell><button type="button" className="font-mono font-semibold underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring" onClick={(event) => { event.stopPropagation(); onOpen(card.id); }}>{card.code}</button></TableCell>
            <TableCell>{card.vehicle_fleet || "—"}</TableCell>
            <TableCell>{card.vehicle_model || "—"}</TableCell>
            <TableCell>{originLabel(card.origin)}</TableCell>
            <TableCell>{card.origin_code || "—"}</TableCell>
            <TableCell><PriorityBadge priority={card.priority} /></TableCell>
            <TableCell>{card.parts_quantity}</TableCell>
            <TableCell>{card.responded}/{card.suppliers}</TableCell>
            <TableCell>{card.canceled ? "Cancelada" : phaseLabel(card.phase, phases)}</TableCell>
            <TableCell>{card.owner_name || "Sem responsável"}</TableCell>
            <TableCell>{formatDateTime(card.created_at)}</TableCell>
            <TableCell>{card.completed_at ? formatDateTime(card.completed_at) : "—"}</TableCell>
          </TableRow>)}</TableBody>
        </Table>
      </CardContent></Card>
    )}
  </div>;
}
