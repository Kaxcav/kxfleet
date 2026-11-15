import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
import { opsApi, type PartCatalogItem, type PartRequestItem } from "../../lib/ops-api";
import { unwrap, useBusinessContext, type Vehicle } from "../shared/api";
import { FilterSelect } from "../shared/filters";
import { ErrorState, formatDateTime, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { formatCurrency, formatDecimal } from "./module-utils";

type RequestStatus = PartRequestItem["status"];
type CreatePartRequestPayload = Parameters<typeof opsApi.createPartRequest>[0];
interface PartsData { vehicles: Vehicle[]; catalog: PartCatalogItem[]; requests: PartRequestItem[] }

const requestStatuses: { value: RequestStatus; label: string }[] = [
  { value: "pending", label: "Pendente" },
  { value: "approved", label: "Aprovada" },
  { value: "received", label: "Recebida" },
  { value: "rejected", label: "Rejeitada" },
];
const statusLabels: Record<RequestStatus, string> = { pending: "Pendente", approved: "Aprovada", received: "Recebida", rejected: "Rejeitada" };

export function PecasPage() {
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const [status, setStatus] = useState<RequestStatus | undefined>();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [partId, setPartId] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [partDialogOpen, setPartDialogOpen] = useState(false);
  const [partSku, setPartSku] = useState("");
  const [partName, setPartName] = useState("");
  const [partCategory, setPartCategory] = useState("");
  const [partBrand, setPartBrand] = useState("");
  const [partUnitCost, setPartUnitCost] = useState(0);
  const [partSlaHours, setPartSlaHours] = useState(24);
  const [partSupplierName, setPartSupplierName] = useState("");
  const [partAbcCurve, setPartAbcCurve] = useState<"A" | "B" | "C">("C");
  const [partNcCategoryCode, setPartNcCategoryCode] = useState("");

  const resetPartForm = () => {
    setPartSku("");
    setPartName("");
    setPartCategory("");
    setPartBrand("");
    setPartUnitCost(0);
    setPartSlaHours(24);
    setPartSupplierName("");
    setPartAbcCurve("C");
    setPartNcCategoryCode("");
  };
  const query = useQuery<PartsData>({
    queryKey: ["pecas", tenantId],
    queryFn: async () => {
      const [vehicles, parts] = await Promise.all([
        unwrap(api.GET("/vehicles", { params: { query: { limit: 100 } } })),
        opsApi.listPartsAndRequests(),
      ]);
      return { vehicles: vehicles.items, catalog: parts.catalog, requests: parts.requests };
    },
  });
  const createRequest = useMutation({
    mutationFn: (payload: CreatePartRequestPayload) => opsApi.createPartRequest(payload),
    onSuccess: (created) => {
      queryClient.setQueryData<PartsData>(["pecas", tenantId], (current) => current ? { ...current, requests: [created, ...current.requests] } : current);
      setDialogOpen(false);
      setStatus(undefined);
      toast.success(`${created.code} registrada para ${created.vehicle_plate}.`);
    },
    onError: (error) => toast.error(`Não foi possível registrar a requisição: ${error.message}`),
  });
  const createPart = useMutation({
    mutationFn: (payload: Partial<PartCatalogItem>) => opsApi.createPartCatalogItem(payload),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ["pecas", tenantId] });
      setPartDialogOpen(false);
      resetPartForm();
      toast.success(`Peça ${created.name} cadastrada com sucesso.`);
    },
    onError: (error) => toast.error(`Não foi possível cadastrar a peça: ${error.message}`),
  });

  if (query.isPending) return <><ModuleHeader slug="pecas" title="Peças" description="Catálogo técnico e requisições vinculadas à frota." /><PageSkeleton cards={4} /></>;
  if (query.error) return <><ModuleHeader slug="pecas" title="Peças" description="Catálogo técnico e requisições vinculadas à frota." /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

  const { vehicles, catalog, requests } = query.data;
  const filtered = requests.filter((request) => !status || request.status === status);
  const pendingValue = requests.filter((request) => request.status === "pending").reduce((sum, request) => sum + request.total_cost, 0);
  const averageSla = catalog.length > 0 ? catalog.reduce((sum, part) => sum + part.sla_hours, 0) / catalog.length : 0;

  const openRequest = (selectedPart?: string) => {
    setPartId(selectedPart ?? catalog[0]?.id ?? "");
    setVehicleId(vehicles[0]?.id ?? "");
    setQuantity(1);
    setDialogOpen(true);
  };
  const submitRequest = () => {
    const vehicle = vehicles.find((item) => item.id === vehicleId);
    if (!partId || !vehicle || quantity < 1) {
      toast.error("Selecione a peça, o veículo e uma quantidade válida.");
      return;
    }
    createRequest.mutate({ part_id: partId, vehicle_id: vehicle.id, vehicle_plate: vehicle.plate, unit_id: vehicle.unit_id ?? undefined, quantity });
  };
  const submitPart = () => {
    if (!partSku.trim() || !partName.trim()) {
      toast.error("Informe o SKU e o nome da peça.");
      return;
    }
    createPart.mutate({
      sku: partSku.trim(),
      name: partName.trim(),
      category: partCategory.trim() || "Geral",
      brand: partBrand.trim(),
      unit_cost: partUnitCost,
      sla_hours: partSlaHours,
      supplier_name: partSupplierName.trim(),
      abc_curve: partAbcCurve,
      nc_category_code: partNcCategoryCode.trim(),
    });
  };

  if (vehicles.length === 0) return <><ModuleHeader slug="pecas" title="Peças" description="Catálogo técnico e requisições vinculadas à frota." /><EmptyState icon={Truck} title="Nenhum veículo disponível" description="Cadastre um veículo no tenant antes de criar uma requisição de peças." action={<Button onClick={() => void query.refetch()}>Atualizar frota</Button>} /></>;

  return <div>
    <ModuleHeader slug="pecas" title="Peças" description="Catálogo técnico, curva ABC e requisições conectadas aos veículos reais do tenant." actions={<>
      <Button onClick={() => setPartDialogOpen(true)}><Plus aria-hidden="true" />Nova peça</Button>
      <Button onClick={() => openRequest()} disabled={catalog.length === 0}><Plus aria-hidden="true" />Nova requisição</Button>
    </>} />
    <section aria-label="Resumo de peças" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTile label="Itens no catálogo" value={catalog.length} intent="neutral" />
      <KpiTile label="Requisições pendentes" value={requests.filter((request) => request.status === "pending").length} intent="warn" />
      <KpiTile label="Valor pendente" value={formatCurrency(pendingValue)} intent="neutral" />
      <KpiTile label="SLA médio de aprovação" value={`${formatDecimal(averageSla, 1)} h`} intent={averageSla <= 8 ? "ok" : "warn"} />
    </section>

    <Card className="mt-6">
      <CardHeader><CardTitle className="flex items-center gap-2"><Package className="size-5" aria-hidden="true" />Catálogo por categoria de NC</CardTitle><CardDescription>Fabricante, curva ABC, custo e fornecedor de referência de cada peça.</CardDescription></CardHeader>
      <CardContent>{catalog.length === 0 ? <EmptyState icon={Package} title="Catálogo vazio" description="Nenhuma peça foi disponibilizada para este tenant." /> : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{catalog.map((part) => <article key={part.id} className="rounded-lg border p-4">
        <div className="flex items-start justify-between gap-3"><div className="flex flex-wrap gap-2"><Badge variant="secondary">{part.category}</Badge><Badge variant="outline">Curva {part.abc_curve}</Badge></div><Package className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" /></div>
        <h3 className="mt-3 font-semibold">{part.name}</h3><p className="mt-1 font-mono text-xs text-muted-foreground">{part.sku}</p>
        <dl className="mt-4 space-y-2 text-sm">
          <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Fabricante</dt><dd className="text-right font-medium">{part.brand}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Custo unitário</dt><dd className="font-mono font-medium tabular-nums">{formatCurrency(part.unit_cost)}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-muted-foreground">SLA de aprovação</dt><dd>{part.sla_hours} h</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Fornecedor</dt><dd className="text-right">{part.supplier_name}</dd></div>
        </dl>
        <Button variant="outline" size="sm" className="mt-4 w-full" onClick={() => openRequest(part.id)}><Plus aria-hidden="true" />Requisitar peça</Button>
      </article>)}</div>}</CardContent>
    </Card>

    <Card className="mt-6">
      <CardHeader><CardTitle>Requisições da frota</CardTitle><CardDescription>Solicitações com peça, veículo, OS, custo e situação de aprovação.</CardDescription></CardHeader>
      <CardContent>
        <div className="mb-4"><FilterSelect id="part-request-status" label="Filtrar requisições por status" value={status} allLabel="Todos os status" options={requestStatuses} onChange={(value) => setStatus(value as RequestStatus | undefined)} /></div>
        {filtered.length === 0 ? <EmptyState icon={Package} title="Nenhuma requisição neste status" description="Altere o filtro ou registre uma nova solicitação para um veículo." action={<Button onClick={() => openRequest()}><Plus aria-hidden="true" />Nova requisição</Button>} /> : <Table><TableHeader><TableRow><TableHead>Requisição</TableHead><TableHead>Peça</TableHead><TableHead>Veículo</TableHead><TableHead>Quantidade</TableHead><TableHead>Total</TableHead><TableHead>OS</TableHead><TableHead>Status</TableHead><TableHead>Solicitada em</TableHead></TableRow></TableHeader><TableBody>{filtered.map((request) => <TableRow key={request.id}>
          <TableCell className="font-mono text-xs">{request.code}</TableCell>
          <TableCell><strong>{request.part_name}</strong><span className="block font-mono text-xs text-muted-foreground">{request.part_sku}</span></TableCell>
          <TableCell><Link to="/veiculos/$id" params={{ id: request.vehicle_id }} className="font-mono font-medium hover:underline">{request.vehicle_plate}</Link><span className="block text-xs text-muted-foreground">{request.unit_name}</span></TableCell>
          <TableCell className="font-mono tabular-nums">{request.quantity}</TableCell>
          <TableCell className="font-mono tabular-nums">{formatCurrency(request.total_cost)}</TableCell>
          <TableCell className="font-mono text-xs">{request.work_order_code ?? "—"}</TableCell>
          <TableCell><Badge variant={request.status === "received" ? "secondary" : request.status === "approved" ? "outline" : "destructive"}>{statusLabels[request.status]}</Badge></TableCell>
          <TableCell><time dateTime={request.created_at}>{formatDateTime(request.created_at)}</time></TableCell>
        </TableRow>)}</TableBody></Table>}
      </CardContent>
    </Card>

    <Dialog open={dialogOpen} onOpenChange={setDialogOpen}><DialogContent><DialogHeader><DialogTitle>Nova requisição de peça</DialogTitle><DialogDescription>A requisição será enviada à operação e vinculada ao veículo selecionado.</DialogDescription></DialogHeader><div className="space-y-4">
      <div><Label htmlFor="request-part">Peça</Label><Select value={partId} onValueChange={setPartId}><SelectTrigger id="request-part" className="mt-2 w-full"><SelectValue placeholder="Selecione uma peça" /></SelectTrigger><SelectContent>{catalog.map((part) => <SelectItem key={part.id} value={part.id}>{part.name} — {formatCurrency(part.unit_cost)}</SelectItem>)}</SelectContent></Select></div>
      <div><Label htmlFor="request-vehicle">Veículo</Label><Select value={vehicleId} onValueChange={setVehicleId}><SelectTrigger id="request-vehicle" className="mt-2 w-full"><SelectValue placeholder="Selecione um veículo" /></SelectTrigger><SelectContent>{vehicles.map((vehicle) => <SelectItem key={vehicle.id} value={vehicle.id}>{vehicle.plate}{vehicle.fleet_number ? ` · ${vehicle.fleet_number}` : ""}</SelectItem>)}</SelectContent></Select></div>
      <div><Label htmlFor="request-quantity">Quantidade</Label><Input id="request-quantity" type="number" min={1} max={999} value={quantity} onChange={(event) => setQuantity(Number.isFinite(event.target.valueAsNumber) ? Math.max(1, Math.trunc(event.target.valueAsNumber)) : 1)} className="mt-2" /></div>
    </div><DialogFooter><Button variant="outline" onClick={() => setDialogOpen(false)}>Cancelar</Button><Button disabled={!partId || !vehicleId || quantity < 1 || createRequest.isPending} onClick={submitRequest}><CheckCircle2 aria-hidden="true" />{createRequest.isPending ? "Registrando..." : "Registrar requisição"}</Button></DialogFooter></DialogContent></Dialog>

    <Dialog open={partDialogOpen} onOpenChange={(open) => { setPartDialogOpen(open); if (!open) resetPartForm(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Nova peça</DialogTitle>
          <DialogDescription>Cadastre uma nova peça no catálogo técnico do tenant.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="part-sku">SKU *</Label>
            <Input id="part-sku" value={partSku} onChange={(event) => setPartSku(event.target.value)} placeholder="Ex: FL-BRK-001" className="mt-2" />
          </div>
          <div>
            <Label htmlFor="part-name">Nome *</Label>
            <Input id="part-name" value={partName} onChange={(event) => setPartName(event.target.value)} placeholder="Ex: Pastilha de freio" className="mt-2" />
          </div>
          <div>
            <Label htmlFor="part-category">Categoria</Label>
            <Input id="part-category" value={partCategory} onChange={(event) => setPartCategory(event.target.value)} placeholder="Ex: Freios" className="mt-2" />
          </div>
          <div>
            <Label htmlFor="part-brand">Fabricante</Label>
            <Input id="part-brand" value={partBrand} onChange={(event) => setPartBrand(event.target.value)} placeholder="Ex: Fras-le" className="mt-2" />
          </div>
          <div>
            <Label htmlFor="part-cost">Custo unitário (R$)</Label>
            <Input id="part-cost" type="number" min={0} step="0.01" value={partUnitCost} onChange={(event) => setPartUnitCost(Number.isFinite(event.target.valueAsNumber) ? Math.max(0, event.target.valueAsNumber) : 0)} className="mt-2" />
          </div>
          <div>
            <Label htmlFor="part-sla">SLA de aprovação (horas)</Label>
            <Input id="part-sla" type="number" min={0} value={partSlaHours} onChange={(event) => setPartSlaHours(Number.isFinite(event.target.valueAsNumber) ? Math.max(0, Math.trunc(event.target.valueAsNumber)) : 0)} className="mt-2" />
          </div>
          <div>
            <Label htmlFor="part-supplier">Fornecedor</Label>
            <Input id="part-supplier" value={partSupplierName} onChange={(event) => setPartSupplierName(event.target.value)} placeholder="Ex: Distribuidora Silva" className="mt-2" />
          </div>
          <div>
            <Label htmlFor="part-abc">Curva ABC</Label>
            <Select value={partAbcCurve} onValueChange={(value) => setPartAbcCurve(value as "A" | "B" | "C")}>
              <SelectTrigger id="part-abc" className="mt-2 w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="A">Curva A</SelectItem>
                <SelectItem value="B">Curva B</SelectItem>
                <SelectItem value="C">Curva C</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="part-nc-category">Código da categoria de NC</Label>
            <Input id="part-nc-category" value={partNcCategoryCode} onChange={(event) => setPartNcCategoryCode(event.target.value)} placeholder="Ex: freios_pastilha" className="mt-2" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => { setPartDialogOpen(false); resetPartForm(); }}>Cancelar</Button>
          <Button disabled={!partSku.trim() || !partName.trim() || createPart.isPending} onClick={submitPart}>
            <CheckCircle2 aria-hidden="true" />{createPart.isPending ? "Salvando..." : "Salvar peça"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}
