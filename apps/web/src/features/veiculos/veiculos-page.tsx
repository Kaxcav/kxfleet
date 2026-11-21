import { useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { Pencil, Plus, Printer, Search, Truck, Table2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle, Button, Card, EmptyState, Input, Label, Skeleton, StatusBadge, VehicleChip } from "ui";
import { api } from "../../lib/api";
import { bootstrapQueryOptions } from "../../lib/auth";
import { unwrap, useBusinessContext, type Schema } from "../shared/api";
import { FilterSelect } from "../shared/filters";
import { labelOf, MISSING_VALUE, VEHICLE_KIND_LABELS, VEHICLE_STATUS_LABELS } from "../shared/labels";
import { ErrorState, PageHeader } from "../shared/states";
import { VIEW_MODE_LABELS } from "../shared/table-format";
import { TOUR } from "../treinamento/tour-ids";
import { AdicionarNoProcessoDialog } from "./adicionar-no-processo-dialog";
import {
  ADD_TO_PROCESS_BUTTON_LABEL,
  canAddAssetsToProcess,
  CLEAR_SELECTION_BUTTON_LABEL,
  formatSelectedAssetsCount,
} from "./adicionar-no-processo-logic";
import { VehicleFormDialog } from "./vehicle-form-dialog";
import { VehicleQrDialog } from "./vehicle-qr-dialog";
import { EnterpriseExcelGrid, type EnterpriseExcelGridColumn } from "../shared/enterprise-excel-grid";

const statuses = Object.entries(VEHICLE_STATUS_LABELS).map(([value, label]) => ({ value, label }));
const kmFormat = new Intl.NumberFormat("pt-BR");
export function VeiculosPage() {
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const [term, setTerm] = useState(search.q ?? "");
  const { tenantId } = useBusinessContext();
  const bootstrap = useQuery(bootstrapQueryOptions(search.tenant));
  const canManage = canAddAssetsToProcess(bootstrap.data);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [addToProcessOpen, setAddToProcessOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<Schema["Vehicle"]>();
  const [qrVehicle, setQrVehicle] = useState<Schema["Vehicle"]>();
  const [viewMode, setViewMode] = useState<"cards" | "grid">("grid");
  const overdue = search.attention === "overdue" ? true : undefined;
  const query = useInfiniteQuery({
    queryKey: ["vehicles", tenantId, search.unit, search.status, search.q, overdue], initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET("/vehicles", { params: { query: { unit_id: search.unit, status: search.status as Schema["VehicleStatus"] | undefined, q: search.q, overdue, cursor: pageParam, limit: 30 } } })), getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
  const vehicles = query.data?.pages.flatMap((page) => page.items) ?? [];

  const columns: EnterpriseExcelGridColumn<Schema["Vehicle"]>[] = [
    { key: "plate", label: "ID (Ex. Placa)", getValue: v => v.plate },
    { key: "fleetNumber", label: "Nº da frota", getValue: v => v.fleet_number ?? MISSING_VALUE },
    { key: "kind", label: "Tipo de ativo", getValue: v => labelOf(VEHICLE_KIND_LABELS, v.kind) },
    { key: "model", label: "Modelo", getValue: v => [v.brand, v.model].filter(Boolean).join(" ") || MISSING_VALUE },
    { key: "year", label: "Ano", getValue: v => v.year ?? MISSING_VALUE },
    { key: "odometer", label: "Odômetro (km)", getValue: v => v.odometer_km, renderCell: (v: Schema["Vehicle"]) => v.odometer_km ? `${kmFormat.format(v.odometer_km)} km` : MISSING_VALUE },
    { key: "status", label: "Situação", getValue: v => v.status, renderCell: (v: Schema["Vehicle"]) => <StatusBadge status={v.status} /> }
  ];

  const hasSelection = canManage && selectedIds.size > 0;

  return <div>
    <PageHeader title="Ativos" description="Todos os ativos da frota: situação, placa e dados." actions={<Button onClick={() => setCreateOpen(true)}><Plus aria-hidden="true" />Novo ativo</Button>} />
    {search.attention === "overdue" ? <Alert className="mb-4"><AlertTitle>Ativos sem checklist</AlertTitle><AlertDescription>Mostrando os ativos em uso que passaram do prazo de checklist da filial.</AlertDescription></Alert> : null}
    <div className="mb-4 flex flex-wrap items-end gap-2 justify-between">
      <div className="flex flex-wrap items-end gap-2">
        <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void navigate({ to: "/veiculos", search: (previous) => ({ ...previous, q: term.trim() || undefined }) }); }}><div><Label htmlFor="vehicle-search" className="sr-only">Buscar ativo</Label><Input id="vehicle-search" value={term} onChange={(event) => setTerm(event.target.value)} placeholder="Placa ou nº da frota" className="w-56 bg-card" /></div><Button type="submit" variant="outline"><Search aria-hidden="true" />Buscar</Button></form>
        <FilterSelect id="vehicle-status" label="Filtrar por situação" value={search.status} allLabel="Todas as situações" options={statuses} onChange={(status) => void navigate({ to: "/veiculos", search: (previous) => ({ ...previous, status: status as typeof previous.status }) })} />
      </div>
      <div className="flex gap-1 bg-muted/30 p-1 rounded-md border" role="group" aria-label="Modo de exibição">
        <Button type="button" size="sm" variant={viewMode === "grid" ? "default" : "ghost"} className="h-7 text-xs px-2" aria-pressed={viewMode === "grid"} onClick={() => setViewMode("grid")}><Table2 className="size-3.5 mr-1" aria-hidden="true" /> {VIEW_MODE_LABELS.table}</Button>
        <Button type="button" size="sm" variant={viewMode === "cards" ? "default" : "ghost"} className="h-7 text-xs px-2" aria-pressed={viewMode === "cards"} onClick={() => setViewMode("cards")}><Truck className="size-3.5 mr-1" aria-hidden="true" /> {VIEW_MODE_LABELS.cards}</Button>
      </div>
    </div>
    {query.isPending ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-44" />)}</div> : query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : vehicles.length === 0 ? <EmptyState icon={Truck} title="Nenhum ativo encontrado" description="Ajuste a busca ou os filtros para encontrar outro ativo, ou cadastre um novo." action={<Button onClick={() => setCreateOpen(true)}><Plus aria-hidden="true" />Novo ativo</Button>} /> : <>
      {hasSelection ? (
        <div
          role="region"
          aria-label="Ações em lote"
          className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/40 bg-card px-4 py-2.5 shadow-sm"
        >
          <strong className="text-sm" role="status" aria-live="polite">
            {formatSelectedAssetsCount(selectedIds.size)}
          </strong>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setSelectedIds(new Set())}
            >
              {CLEAR_SELECTION_BUTTON_LABEL}
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => setAddToProcessOpen(true)}
            >
              {ADD_TO_PROCESS_BUTTON_LABEL}
            </Button>
          </div>
        </div>
      ) : null}
      <div data-tour={TOUR.ativosLista}>
      {viewMode === "grid" ? (
        <EnterpriseExcelGrid
          title="Ativos"
          moduleName="Frota"
          rows={vehicles}
          columns={columns}
          getRowId={v => v.id}
          getRowKey={v => v.id}
          selectable={canManage}
          selectedIds={selectedIds}
          onSelectedIdsChange={setSelectedIds}
          getRowSelectionLabel={v => `Selecionar ativo ${v.plate}`}
          onRowClick={v => void navigate({ to: "/veiculos/$id", params: { id: v.id } })}
          hasMore={query.hasNextPage}
          loadingMore={query.isFetchingNextPage}
          onLoadMore={() => query.fetchNextPage()}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{vehicles.map((vehicle) => <Card key={vehicle.id} className="flex flex-col"><Link to="/veiculos/$id" params={{ id: vehicle.id }} className="block flex-1 p-4 hover:bg-accent/40 focus-visible:outline-2 focus-visible:outline-ring"><div className="flex flex-wrap items-start justify-between gap-2"><VehicleChip plate={vehicle.plate} fleetNumber={vehicle.fleet_number} kind={vehicle.kind} /><StatusBadge status={vehicle.status} /></div><dl className="mt-4 grid grid-cols-2 gap-3 text-sm"><div><dt className="text-xs text-muted-foreground">Modelo</dt><dd className="mt-1">{[vehicle.brand, vehicle.model].filter(Boolean).join(" ") || MISSING_VALUE}</dd></div><div><dt className="text-xs text-muted-foreground">Odômetro</dt><dd className="mt-1 font-mono tabular-nums">{vehicle.odometer_km !== undefined && vehicle.odometer_km !== null ? `${kmFormat.format(vehicle.odometer_km)} km` : MISSING_VALUE}</dd></div></dl></Link><div className="flex flex-wrap gap-2 border-t p-3"><Button size="sm" variant="outline" onClick={() => setEditing(vehicle)}><Pencil aria-hidden="true" />Editar</Button><Button size="sm" variant="ghost" onClick={() => setQrVehicle(vehicle)}><Printer aria-hidden="true" />Imprimir QR</Button></div></Card>)}</div>
      )}
      </div>
      {viewMode === "cards" && query.hasNextPage ? <div className="mt-4 text-center"><Button variant="outline" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>{query.isFetchingNextPage ? "Carregando…" : "Carregar mais ativos"}</Button></div> : null}
    </>}
    {canManage ? (
      <AdicionarNoProcessoDialog
        open={addToProcessOpen}
        onOpenChange={setAddToProcessOpen}
        selectedIds={selectedIds}
        onClearSelection={() => setSelectedIds(new Set())}
      />
    ) : null}
    <VehicleFormDialog open={createOpen} onOpenChange={setCreateOpen} />
    <VehicleFormDialog open={Boolean(editing)} onOpenChange={(open) => { if (!open) setEditing(undefined); }} vehicle={editing} />
    {qrVehicle ? <VehicleQrDialog vehicle={qrVehicle} open onOpenChange={(open) => { if (!open) setQrVehicle(undefined); }} /> : null}
  </div>;
}
