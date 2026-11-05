import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { Pencil, Plus, Printer, Search, Truck } from "lucide-react";
import { Alert, AlertDescription, AlertTitle, Button, Card, EmptyState, Input, Label, Skeleton, StatusBadge, VehicleChip } from "ui";
import { api } from "../../lib/api";
import { unwrap, useBusinessContext, type Schema } from "../shared/api";
import { FilterSelect } from "../shared/filters";
import { ErrorState, PageHeader } from "../shared/states";
import { VehicleFormDialog } from "./vehicle-form-dialog";
import { VehicleQrDialog } from "./vehicle-qr-dialog";

const statuses = [{ value: "active", label: "Ativo" }, { value: "blocked", label: "Bloqueado" }, { value: "maintenance", label: "Em manutenção" }, { value: "inactive", label: "Inativo" }];
export function VeiculosPage() {
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const [term, setTerm] = useState(search.q ?? "");
  const { tenantId } = useBusinessContext();
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<Schema["Vehicle"]>();
  const [qrVehicle, setQrVehicle] = useState<Schema["Vehicle"]>();
  const overdue = search.attention === "overdue" ? true : undefined;
  const query = useInfiniteQuery({
    queryKey: ["vehicles", tenantId, search.unit, search.status, search.q, overdue], initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET("/vehicles", { params: { query: { unit_id: search.unit, status: search.status as Schema["VehicleStatus"] | undefined, q: search.q, overdue, cursor: pageParam, limit: 30 } } })), getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
  const vehicles = query.data?.pages.flatMap((page) => page.items) ?? [];
  return <div>
    <PageHeader title="Veículos" description="Saúde, estado operacional e identificação da frota." actions={<Button onClick={() => setCreateOpen(true)}><Plus aria-hidden="true" />Novo veículo</Button>} />
    {search.attention === "overdue" ? <Alert className="mb-4"><AlertTitle>Veículos sem vistoria</AlertTitle><AlertDescription>Somente veículos ativos fora da cadência de checklist, calculada por dia civil na timezone da unidade.</AlertDescription></Alert> : null}
    <div className="mb-4 flex flex-wrap items-end gap-2">
      <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void navigate({ to: "/veiculos", search: (previous) => ({ ...previous, q: term.trim() || undefined }) }); }}><div><Label htmlFor="vehicle-search" className="sr-only">Buscar veículo</Label><Input id="vehicle-search" value={term} onChange={(event) => setTerm(event.target.value)} placeholder="Placa ou frota" className="w-56 bg-card" /></div><Button type="submit" variant="outline"><Search aria-hidden="true" />Buscar</Button></form>
      <FilterSelect id="vehicle-status" label="Filtrar por status" value={search.status} allLabel="Todos os status" options={statuses} onChange={(status) => void navigate({ to: "/veiculos", search: (previous) => ({ ...previous, status: status as typeof previous.status }) })} />
    </div>
    {query.isPending ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-44" />)}</div> : query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : vehicles.length === 0 ? <EmptyState icon={Truck} title="Nenhum veículo encontrado" description="Ajuste a busca ou os filtros para encontrar outro veículo, ou cadastre um novo." action={<Button onClick={() => setCreateOpen(true)}><Plus aria-hidden="true" />Novo veículo</Button>} /> : <>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{vehicles.map((vehicle) => <Card key={vehicle.id} className="flex flex-col"><Link to="/veiculos/$id" params={{ id: vehicle.id }} className="block flex-1 p-4 hover:bg-accent/40 focus-visible:outline-2 focus-visible:outline-ring"><div className="flex flex-wrap items-start justify-between gap-2"><VehicleChip plate={vehicle.plate} fleetNumber={vehicle.fleet_number} kind={vehicle.kind} /><StatusBadge status={vehicle.status} /></div><dl className="mt-4 grid grid-cols-2 gap-3 text-sm"><div><dt className="text-xs text-muted-foreground">Modelo</dt><dd className="mt-1">{[vehicle.brand, vehicle.model].filter(Boolean).join(" ") || "—"}</dd></div><div><dt className="text-xs text-muted-foreground">Odômetro</dt><dd className="mt-1 font-mono tabular-nums">{vehicle.odometer_km !== undefined && vehicle.odometer_km !== null ? `${new Intl.NumberFormat("pt-BR").format(vehicle.odometer_km)} km` : "—"}</dd></div></dl></Link><div className="flex flex-wrap gap-2 border-t p-3"><Button size="sm" variant="outline" onClick={() => setEditing(vehicle)}><Pencil aria-hidden="true" />Editar</Button><Button size="sm" variant="ghost" onClick={() => setQrVehicle(vehicle)}><Printer aria-hidden="true" />Imprimir QR</Button></div></Card>)}</div>
      {query.hasNextPage ? <div className="mt-4 text-center"><Button variant="outline" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>{query.isFetchingNextPage ? "Carregando…" : "Carregar mais veículos"}</Button></div> : null}
    </>}
    <VehicleFormDialog open={createOpen} onOpenChange={setCreateOpen} />
    <VehicleFormDialog open={Boolean(editing)} onOpenChange={(open) => { if (!open) setEditing(undefined); }} vehicle={editing} />
    {qrVehicle ? <VehicleQrDialog vehicle={qrVehicle} open onOpenChange={(open) => { if (!open) setQrVehicle(undefined); }} /> : null}
  </div>;
}
