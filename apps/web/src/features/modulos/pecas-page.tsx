import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CheckCircle2, Package, Plus, Truck } from "lucide-react";
import { toast } from "sonner";
import {
  Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Dialog,
  DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, EmptyState,
  Input, KpiTile, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { api } from "../../lib/api";
import { unwrap, useBusinessContext, type Vehicle } from "../shared/api";
import { FilterSelect } from "../shared/filters";
import { ErrorState, formatDateTime, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { formatCurrency, formatDecimal } from "./module-utils";

type RequestStatus = "pending" | "approved" | "received";
interface Part { id: string; name: string; category: string; sku: string; cost: number; slaHours: number; supplier: string }
interface PartRequest { id: string; partId: string; vehicleId: string; quantity: number; status: RequestStatus; createdAt: string }

const catalog: Part[] = [
  { id: "contra-golpe", name: "Kit contra-golpe", category: "Contra-golpe", sku: "CG-290-01", cost: 890, slaHours: 4, supplier: "Rodobens Comercial" },
  { id: "borrachao", name: "Borrachão de para-lama", category: "Borrachão", sku: "BR-UN-14", cost: 145.9, slaHours: 8, supplier: "Caminhão Peças BR" },
  { id: "freio", name: "Kit freio de serviço", category: "Freio de serviço", sku: "FR-22-095", cost: 1280, slaHours: 4, supplier: "Diesel Norte" },
  { id: "para-brisa", name: "Para-brisa laminado", category: "Para-brisa", sku: "PB-LAM-440", cost: 2190, slaHours: 12, supplier: "Vidros Estrada" },
  { id: "cabos", name: "Jogo de cabos de aço", category: "Cabos de aço", sku: "CA-ACO-08", cost: 460, slaHours: 8, supplier: "Implementos Sul" },
  { id: "pneus", name: "Pneu 295/80 R22.5", category: "Pneus", sku: "PN-29580-R225", cost: 2380, slaHours: 6, supplier: "Pneus Forte" },
  { id: "oleo", name: "Filtro e óleo de motor", category: "Óleo", sku: "OL-10W40-KIT", cost: 735, slaHours: 4, supplier: "Lubrificantes Centro" },
];
const requestStatuses = [{ value: "pending", label: "Pendente" }, { value: "approved", label: "Aprovada" }, { value: "received", label: "Recebida" }];
const statusLabels: Record<RequestStatus, string> = { pending: "Pendente", approved: "Aprovada", received: "Recebida" };

function seededRequests(vehicles: Vehicle[]): PartRequest[] {
  const statuses: RequestStatus[] = ["pending", "approved", "received"];
  return vehicles.slice(0, 3).map((vehicle, index) => ({ id: `REQ-${String(index + 1).padStart(4, "0")}`, partId: catalog[index]?.id ?? catalog[0]?.id ?? "contra-golpe", vehicleId: vehicle.id, quantity: index + 1, status: statuses[index] ?? "pending", createdAt: new Date(Date.now() - (index + 1) * 3_600_000).toISOString() }));
}

export function PecasPage() {
  const { tenantId } = useBusinessContext();
  const [status, setStatus] = useState<RequestStatus | undefined>();
  const [localRequests, setLocalRequests] = useState<PartRequest[]>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [partId, setPartId] = useState(catalog[0]?.id ?? "contra-golpe");
  const [vehicleId, setVehicleId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const query = useQuery({
    queryKey: ["pecas-vehicles", tenantId],
    queryFn: () => unwrap(api.GET("/vehicles", { params: { query: { limit: 100 } } })),
  });
  const vehicles = useMemo(() => query.data?.items ?? [], [query.data]);
  const requests = useMemo(() => [...localRequests, ...seededRequests(vehicles)], [localRequests, vehicles]);
  const filtered = requests.filter((request) => !status || request.status === status);
  const pendingValue = requests.filter((request) => request.status === "pending").reduce((sum, request) => sum + (catalog.find((part) => part.id === request.partId)?.cost ?? 0) * request.quantity, 0);
  const averageSla = catalog.reduce((sum, part) => sum + part.slaHours, 0) / catalog.length;

  const openRequest = (selectedPart?: string) => {
    setPartId(selectedPart ?? catalog[0]?.id ?? "contra-golpe");
    setVehicleId(vehicles[0]?.id ?? "");
    setQuantity(1);
    setDialogOpen(true);
  };
  const submitRequest = () => {
    const part = catalog.find((item) => item.id === partId);
    const vehicle = vehicles.find((item) => item.id === vehicleId);
    if (!part || !vehicle || quantity < 1) return;
    const request: PartRequest = { id: `REQ-${String(requests.length + 1).padStart(4, "0")}`, partId, vehicleId, quantity, status: "pending", createdAt: new Date().toISOString() };
    setLocalRequests((current) => [request, ...current]);
    setDialogOpen(false);
    setStatus(undefined);
    toast.success(`${request.id} registrada nesta prévia para ${vehicle.plate}.`);
  };

  if (query.isPending) return <><ModuleHeader slug="pecas" title="Peças" description="Catálogo técnico e requisições vinculadas à frota." /><PageSkeleton cards={4} /></>;
  if (query.error) return <><ModuleHeader slug="pecas" title="Peças" description="Catálogo técnico e requisições vinculadas à frota." /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;
  if (vehicles.length === 0) return <><ModuleHeader slug="pecas" title="Peças" description="Catálogo técnico e requisições vinculadas à frota." /><EmptyState icon={Truck} title="Nenhum veículo disponível" description="Cadastre um veículo no tenant antes de criar uma requisição de peças." action={<Button onClick={() => void query.refetch()}>Atualizar frota</Button>} /></>;

  return <div>
    <ModuleHeader slug="pecas" title="Peças" description="Catálogo conectado às categorias reais de NC e às requisições da frota." actions={<Button onClick={() => openRequest()}><Plus aria-hidden="true" />Nova requisição</Button>} />
    <section aria-label="Resumo de peças" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTile label="Itens no catálogo" value={catalog.length} intent="neutral" />
      <KpiTile label="Requisições pendentes" value={requests.filter((request) => request.status === "pending").length} intent="warn" />
      <KpiTile label="Valor pendente" value={formatCurrency(pendingValue)} intent="neutral" />
      <KpiTile label="SLA médio de aprovação" value={`${formatDecimal(averageSla, 1)} h`} intent={averageSla <= 8 ? "ok" : "warn"} />
    </section>

    <Card className="mt-6">
      <CardHeader><CardTitle className="flex items-center gap-2"><Package className="size-5" aria-hidden="true" />Catálogo por categoria de NC</CardTitle><CardDescription>Preços e prazos ilustrativos da prévia; a requisição usa veículos reais do tenant.</CardDescription></CardHeader>
      <CardContent className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{catalog.map((part) => <article key={part.id} className="rounded-lg border p-4"><div className="flex items-start justify-between gap-3"><div><Badge variant="secondary">{part.category}</Badge><h3 className="mt-3 font-semibold">{part.name}</h3><p className="mt-1 font-mono text-xs text-muted-foreground">{part.sku}</p></div><Package className="size-5 text-muted-foreground" aria-hidden="true" /></div><dl className="mt-4 space-y-2 text-sm"><div className="flex justify-between gap-3"><dt className="text-muted-foreground">Custo unitário</dt><dd className="font-mono font-medium tabular-nums">{formatCurrency(part.cost)}</dd></div><div className="flex justify-between gap-3"><dt className="text-muted-foreground">SLA de aprovação</dt><dd>{part.slaHours} h</dd></div><div className="flex justify-between gap-3"><dt className="text-muted-foreground">Fornecedor</dt><dd className="text-right">{part.supplier}</dd></div></dl><Button variant="outline" size="sm" className="mt-4 w-full" onClick={() => openRequest(part.id)}><Plus aria-hidden="true" />Requisitar peça</Button></article>)}</CardContent>
    </Card>

    <Card className="mt-6">
      <CardHeader><CardTitle>Requisições da frota</CardTitle><CardDescription>Solicitações ilustrativas com veículo, custo e situação de aprovação.</CardDescription></CardHeader>
      <CardContent>
        <div className="mb-4"><FilterSelect id="part-request-status" label="Filtrar requisições por status" value={status} allLabel="Todos os status" options={requestStatuses} onChange={(value) => setStatus(value as RequestStatus | undefined)} /></div>
        {filtered.length === 0 ? <EmptyState icon={Package} title="Nenhuma requisição neste status" description="Altere o filtro ou registre uma nova solicitação para um veículo." action={<Button onClick={() => openRequest()}><Plus aria-hidden="true" />Nova requisição</Button>} /> : <Table><TableHeader><TableRow><TableHead>Requisição</TableHead><TableHead>Peça</TableHead><TableHead>Veículo</TableHead><TableHead>Quantidade</TableHead><TableHead>Total</TableHead><TableHead>SLA</TableHead><TableHead>Status</TableHead><TableHead>Solicitada em</TableHead></TableRow></TableHeader><TableBody>{filtered.map((request) => {
          const part = catalog.find((item) => item.id === request.partId);
          const vehicle = vehicles.find((item) => item.id === request.vehicleId);
          if (!part || !vehicle) return null;
          return <TableRow key={request.id}><TableCell className="font-mono text-xs">{request.id}</TableCell><TableCell><strong>{part.name}</strong><span className="block text-xs text-muted-foreground">{part.sku}</span></TableCell><TableCell><Link to="/veiculos/$id" params={{ id: vehicle.id }} className="font-mono font-medium hover:underline">{vehicle.plate}</Link><span className="block text-xs text-muted-foreground">{vehicle.fleet_number ?? "Sem frota"}</span></TableCell><TableCell className="font-mono tabular-nums">{request.quantity}</TableCell><TableCell className="font-mono tabular-nums">{formatCurrency(part.cost * request.quantity)}</TableCell><TableCell>{part.slaHours} h</TableCell><TableCell><Badge variant={request.status === "received" ? "secondary" : request.status === "pending" ? "destructive" : "outline"}>{statusLabels[request.status]}</Badge></TableCell><TableCell><time dateTime={request.createdAt}>{formatDateTime(request.createdAt)}</time></TableCell></TableRow>;
        })}</TableBody></Table>}
      </CardContent>
    </Card>

    <Dialog open={dialogOpen} onOpenChange={setDialogOpen}><DialogContent><DialogHeader><DialogTitle>Nova requisição de peça</DialogTitle><DialogDescription>O registro é local nesta prévia e demonstra o vínculo entre catálogo, frota e aprovação.</DialogDescription></DialogHeader><div className="space-y-4"><div><Label htmlFor="request-part">Peça</Label><Select value={partId} onValueChange={setPartId}><SelectTrigger id="request-part" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent>{catalog.map((part) => <SelectItem key={part.id} value={part.id}>{part.name} — {formatCurrency(part.cost)}</SelectItem>)}</SelectContent></Select></div><div><Label htmlFor="request-vehicle">Veículo</Label><Select value={vehicleId} onValueChange={setVehicleId}><SelectTrigger id="request-vehicle" className="mt-2 w-full"><SelectValue placeholder="Selecione um veículo" /></SelectTrigger><SelectContent>{vehicles.map((vehicle) => <SelectItem key={vehicle.id} value={vehicle.id}>{vehicle.plate}{vehicle.fleet_number ? ` · ${vehicle.fleet_number}` : ""}</SelectItem>)}</SelectContent></Select></div><div><Label htmlFor="request-quantity">Quantidade</Label><Input id="request-quantity" type="number" min={1} max={99} value={quantity} onChange={(event) => setQuantity(Number.isFinite(event.target.valueAsNumber) ? Math.max(1, Math.trunc(event.target.valueAsNumber)) : 1)} className="mt-2" /></div></div><DialogFooter><Button variant="outline" onClick={() => setDialogOpen(false)}>Cancelar</Button><Button disabled={!vehicleId || quantity < 1} onClick={submitRequest}><CheckCircle2 aria-hidden="true" />Registrar requisição</Button></DialogFooter></DialogContent></Dialog>
  </div>;
}
