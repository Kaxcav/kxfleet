import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { Pencil, Plus, Printer, Search, Truck, Table2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle, Button, Card, EmptyState, Input, Label, Skeleton, StatusBadge, VehicleChip } from "ui";
import { api } from "../../lib/api";
import { unwrap, useBusinessContext, type Schema } from "../shared/api";
import { FilterSelect } from "../shared/filters";
import { ErrorState, PageHeader } from "../shared/states";
import { VehicleFormDialog } from "./vehicle-form-dialog";
import { VehicleQrDialog } from "./vehicle-qr-dialog";
import { EnterpriseExcelGrid, type EnterpriseExcelGridColumn } from "../shared/enterprise-excel-grid";

const statuses = [{ value: "active", label: "Ativo" }, { value: "blocked", label: "Bloqueado" }, { value: "maintenance", label: "Em manutenção" }, { value: "inactive", label: "Inativo" }];
export function VeiculosPage() {
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const [term, setTerm] = useState(search.q ?? "");
  const { tenantId } = useBusinessContext();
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
    { key: "plate", label: "Placa", getValue: v => v.plate },
    { key: "fleetNumber", label: "Código de Frota", getValue: v => v.fleet_number ?? "—" },
    { key: "kind", label: "Tipo", getValue: v => v.kind },
    { key: "model", label: "Modelo", getValue: v => [v.brand, v.model].filter(Boolean).join(" ") || "—" },
    { key: "year", label: "Ano", getValue: v => v.year ?? "—" },
    { key: "odometer", label: "Odômetro (km)", getValue: v => v.odometer_km, renderCell: (v: Schema["Vehicle"]) => v.odometer_km ? `${new Intl.NumberFormat("pt-BR").format(v.odometer_km)} km` : "—" },
    { key: "department", label: "Departamento/Setor", getValue: () => "Operações Logísticas / Pátio" },
    { key: "status", label: "Status Operacional", getValue: v => v.status, renderCell: (v: Schema["Vehicle"]) => <StatusBadge status={v.status} /> },
    { key: "confidential_demo", label: "Apólice / Rastreador", getValue: () => "BR-9120-X Seguradora XPTO", confidential: true, lgpdClassification: "OPERATIONAL_SECRET" }
  ];

  return <div>
    <PageHeader title="Veículos" description="Saúde, estado operacional e identificação da frota." actions={<Button onClick={() => setCreateOpen(true)}><Plus aria-hidden="true" />Novo veículo</Button>} />
    {search.attention === "overdue" ? <Alert className="mb-4"><AlertTitle>Veículos sem vistoria</AlertTitle><AlertDescription>Somente veículos ativos fora da cadência de checklist, calculada por dia civil na timezone da unidade.</AlertDescription></Alert> : null}
    <div className="mb-4 flex flex-wrap items-end gap-2 justify-between">
      <div className="flex flex-wrap items-end gap-2">
        <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void navigate({ to: "/veiculos", search: (previous) => ({ ...previous, q: term.trim() || undefined }) }); }}><div><Label htmlFor="vehicle-search" className="sr-only">Buscar veículo</Label><Input id="vehicle-search" value={term} onChange={(event) => setTerm(event.target.value)} placeholder="Placa ou frota" className="w-56 bg-card" /></div><Button type="submit" variant="outline"><Search aria-hidden="true" />Buscar</Button></form>
        <FilterSelect id="vehicle-status" label="Filtrar por status" value={search.status} allLabel="Todos os status" options={statuses} onChange={(status) => void navigate({ to: "/veiculos", search: (previous) => ({ ...previous, status: status as typeof previous.status }) })} />
      </div>
      <div className="flex gap-1 bg-muted/30 p-1 rounded-md border">
        <Button type="button" size="sm" variant={viewMode === "grid" ? "default" : "ghost"} className="h-7 text-xs px-2" onClick={() => setViewMode("grid")}><Table2 className="size-3.5 mr-1"/> Planilha Excel</Button>
        <Button type="button" size="sm" variant={viewMode === "cards" ? "default" : "ghost"} className="h-7 text-xs px-2" onClick={() => setViewMode("cards")}><Truck className="size-3.5 mr-1"/> Cards Clássicos</Button>
      </div>
    </div>
    {query.isPending ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-44" />)}</div> : query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : vehicles.length === 0 ? <EmptyState icon={Truck} title="Nenhum veículo encontrado" description="Ajuste a busca ou os filtros para encontrar outro veículo, ou cadastre um novo." action={<Button onClick={() => setCreateOpen(true)}><Plus aria-hidden="true" />Novo veículo</Button>} /> : <>
      {viewMode === "grid" ? (
        <EnterpriseExcelGrid
          title="Planilha de Frota"
          moduleName="Frota"
          rows={vehicles}
          columns={columns}
          getRowId={v => v.id}
          onRowClick={v => void navigate({ to: "/veiculos/$id", params: { id: v.id } })}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{vehicles.map((vehicle) => <Card key={vehicle.id} className="flex flex-col"><Link to="/veiculos/$id" params={{ id: vehicle.id }} className="block flex-1 p-4 hover:bg-accent/40 focus-visible:outline-2 focus-visible:outline-ring"><div className="flex flex-wrap items-start justify-between gap-2"><VehicleChip plate={vehicle.plate} fleetNumber={vehicle.fleet_number} kind={vehicle.kind} /><StatusBadge status={vehicle.status} /></div><dl className="mt-4 grid grid-cols-2 gap-3 text-sm"><div><dt className="text-xs text-muted-foreground">Modelo</dt><dd className="mt-1">{[vehicle.brand, vehicle.model].filter(Boolean).join(" ") || "—"}</dd></div><div><dt className="text-xs text-muted-foreground">Odômetro</dt><dd className="mt-1 font-mono tabular-nums">{vehicle.odometer_km !== undefined && vehicle.odometer_km !== null ? `${new Intl.NumberFormat("pt-BR").format(vehicle.odometer_km)} km` : "—"}</dd></div></dl></Link><div className="flex flex-wrap gap-2 border-t p-3"><Button size="sm" variant="outline" onClick={() => setEditing(vehicle)}><Pencil aria-hidden="true" />Editar</Button><Button size="sm" variant="ghost" onClick={() => setQrVehicle(vehicle)}><Printer aria-hidden="true" />Imprimir QR</Button></div></Card>)}</div>
      )}
      {query.hasNextPage ? <div className="mt-4 text-center"><Button variant="outline" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>{query.isFetchingNextPage ? "Carregando…" : "Carregar mais veículos"}</Button></div> : null}
    </>}
    <VehicleFormDialog open={createOpen} onOpenChange={setCreateOpen} />
    <VehicleFormDialog open={Boolean(editing)} onOpenChange={(open) => { if (!open) setEditing(undefined); }} vehicle={editing} />
    {qrVehicle ? <VehicleQrDialog vehicle={qrVehicle} open onOpenChange={(open) => { if (!open) setQrVehicle(undefined); }} /> : null}
  </div>;
}