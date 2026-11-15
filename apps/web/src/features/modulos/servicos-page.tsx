import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearch } from "@tanstack/react-router";
import { CheckCircle2, Clock3, ExternalLink, GitBranch, LockOpen, MapPin, MessageSquare, Plus, Star, Wrench } from "lucide-react";
import { toast } from "sonner";
import {
  Alert, AlertDescription, AlertTitle, Badge, Button, Card, CardContent, CardDescription,
  CardHeader, CardTitle, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader,
  DialogTitle, EmptyState, Input, KpiTile, Label, Progress, Select, SelectContent, SelectItem,
  SelectTrigger, SelectValue,
} from "ui";
import { api } from "../../lib/api";
import { opsApi, type ServiceCenter, type ServiceOrderItem } from "../../lib/ops-api";
import { invalidateBusiness, unwrap, useBusinessContext, type Nonconformity, type Vehicle } from "../shared/api";
import { FilterSelect } from "../shared/filters";
import { ErrorState, formatDateTime, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { formatCurrency, formatDecimal, formatHours } from "./module-utils";

type ServiceKind = ServiceOrderItem["kind"];
type ServiceStep = ServiceOrderItem["step"];
interface ServicesData { ncs: Nonconformity[]; vehicles: Vehicle[]; orders: ServiceOrderItem[]; centers: ServiceCenter[] }

const kindOptions = [{ value: "corrective", label: "Corretivas" }, { value: "preventive", label: "Preventivas" }];
const stages: { id: "open" | "in_progress" | "waiting_parts" | "completed"; label: string }[] = [
  { id: "open", label: "Aberta" },
  { id: "in_progress", label: "Em Execução" },
  { id: "waiting_parts", label: "Aguardando Peças" },
  { id: "completed", label: "Concluída" },
];
const stepLabels: Record<ServiceStep, string> = { open: "Aberta", in_progress: "Em Execução", waiting_parts: "Aguardando Peças", waiting_approval: "Aguardando Aprovação", completed: "Concluída" };
const nextSteps: Partial<Record<ServiceStep, ServiceStep>> = { open: "in_progress", in_progress: "waiting_parts", waiting_parts: "completed", waiting_approval: "completed" };

function boardStep(step: ServiceStep): (typeof stages)[number]["id"] {
  return step === "waiting_approval" ? "waiting_parts" : step;
}

function RatingStars({ rating }: { rating: number }) {
  return <span className="inline-flex items-center gap-0.5" aria-label={`${formatDecimal(rating, 1)} de 5 estrelas`}>{Array.from({ length: 5 }, (_, index) => <Star key={index} className={`size-4 ${index < Math.round(rating) ? "fill-current text-status-ok" : "text-muted-foreground"}`} aria-hidden="true" />)}<span className="ml-1 font-mono text-xs tabular-nums">{formatDecimal(rating, 1)}</span></span>;
}

export function ServicosPage() {
  const search = useSearch({ strict: false });
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const [kind, setKind] = useState<ServiceKind | undefined>();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [chatOrderId, setChatOrderId] = useState<string | undefined>();
  const [title, setTitle] = useState("");
  const [serviceKind, setServiceKind] = useState<ServiceKind>("corrective");
  const [category, setCategory] = useState("Freios");
  const [vehicleId, setVehicleId] = useState("");
  const [workshopId, setWorkshopId] = useState("");
  const [parentId, setParentId] = useState("none");
  const [ncId, setNcId] = useState("none");
  const [odometer, setOdometer] = useState(0);
  const [estimatedCost, setEstimatedCost] = useState(0);
  const [slaHours, setSlaHours] = useState(8);
  const [centerDialogOpen, setCenterDialogOpen] = useState(false);
  const [centerName, setCenterName] = useState("");
  const [centerCnpj, setCenterCnpj] = useState("");
  const [centerCity, setCenterCity] = useState("");
  const [centerState, setCenterState] = useState("");
  const [centerPhone, setCenterPhone] = useState("");
  const [centerSegments, setCenterSegments] = useState("");
  const [centerBoxes, setCenterBoxes] = useState(1);

  const resetCenterForm = () => {
    setCenterName("");
    setCenterCnpj("");
    setCenterCity("");
    setCenterState("");
    setCenterPhone("");
    setCenterSegments("");
    setCenterBoxes(1);
  };

  const createCenter = useMutation({
    mutationFn: (payload: Partial<ServiceCenter>) => opsApi.createServiceCenter(payload),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ["servicos", tenantId, search.unit] });
      setCenterDialogOpen(false);
      resetCenterForm();
      toast.success(`Oficina "${created.name}" cadastrada com sucesso.`);
    },
    onError: (error) => toast.error(`Não foi possível cadastrar a oficina: ${error.message}`),
  });

  const submitCenter = () => {
    if (!centerName.trim()) {
      toast.error("Informe o nome da oficina.");
      return;
    }
    const segments = centerSegments
      .split(",")
      .map((segment) => segment.trim())
      .filter(Boolean);
    createCenter.mutate({
      name: centerName.trim(),
      cnpj: centerCnpj.trim(),
      city: centerCity.trim(),
      state: centerState.trim().toUpperCase(),
      phone: centerPhone.trim(),
      segments: segments.length > 0 ? segments : ["Geral"],
      capacity_boxes: centerBoxes,
    });
  };
  const query = useQuery<ServicesData>({
    queryKey: ["servicos", tenantId, search.unit],
    queryFn: async () => {
      const [ncs, vehicles, serviceOrders] = await Promise.all([
        unwrap(api.GET("/nonconformities", { params: { query: { unit_id: search.unit, status: "in_progress", limit: 100 } } })),
        unwrap(api.GET("/vehicles", { params: { query: { unit_id: search.unit, limit: 100 } } })),
        opsApi.listServiceOrders(),
      ]);
      return { ncs: ncs.items, vehicles: vehicles.items, orders: serviceOrders.items, centers: serviceOrders.service_centers };
    },
  });
  const createOrder = useMutation({
    mutationFn: (payload: Partial<ServiceOrderItem>) => opsApi.createServiceOrder(payload),
    onSuccess: (created) => {
      queryClient.setQueryData<ServicesData>(["servicos", tenantId, search.unit], (current) => current ? { ...current, orders: [created, ...current.orders.map((order) => order.id === created.parent_id ? { ...order, children_count: order.children_count + 1 } : order)] } : current);
      setDialogOpen(false);
      toast.success(`${created.code} criada e vinculada a ${created.vehicle_plate}.`);
    },
    onError: (error) => toast.error(`Não foi possível criar a OS: ${error.message}`),
  });
  const advanceOrder = useMutation({
    mutationFn: ({ id, step }: { id: string; step: ServiceStep }) => opsApi.advanceServiceOrder(id, step),
    onSuccess: (updated) => {
      queryClient.setQueryData<ServicesData>(["servicos", tenantId, search.unit], (current) => current ? { ...current, orders: current.orders.map((order) => order.id === updated.id ? updated : order) } : current);
      toast.success(`${updated.code} avançou para ${stepLabels[updated.step]}.`);
    },
    onError: (error) => toast.error(`Não foi possível avançar a OS: ${error.message}`),
  });
  const revokeOsLink = useMutation({
    mutationFn: (id: string) => opsApi.revokePortalToken("os", id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["servicos", tenantId, search.unit] });
      toast.success("Link do portal externo da OS revogado.");
    },
    onError: (error) => toast.error(`Não foi possível revogar o link: ${error.message}`),
  });
  const release = useMutation({
    mutationFn: async (order: ServiceOrderItem) => {
      const nc = query.data?.ncs.find((item) => item.id === order.nc_id);
      if (!nc) throw new Error("A liberação pela API está disponível para OS corretivas vinculadas a uma NC em andamento.");
      await unwrap(api.PATCH("/nonconformities/{id}", { params: { path: { id: nc.id } }, body: { status: "resolved", note: `Manutenção concluída pela ${order.code}.` } }));
      const vehicle = query.data?.vehicles.find((item) => item.id === order.vehicle_id);
      try {
        if (vehicle?.status === "blocked") await unwrap(api.POST("/vehicles/{id}/unblock", { params: { path: { id: vehicle.id } } }));
        if (vehicle?.status === "maintenance") await unwrap(api.PATCH("/vehicles/{id}", { params: { path: { id: vehicle.id } }, body: { status: "active" } }));
      } catch (error) {
        const reason = error instanceof Error ? error.message : "falha desconhecida";
        throw new Error(`A NC foi resolvida, mas o veículo não foi liberado: ${reason}. Abra o detalhe do veículo para concluir a liberação.`);
      }
      return vehicle?.status;
    },
    onSuccess: (previousStatus) => toast.success(previousStatus === "blocked" || previousStatus === "maintenance" ? "NC resolvida e veículo liberado para a operação." : "NC resolvida. O veículo já estava liberado."),
    onError: (error) => toast.error(error.message),
    onSettled: () => invalidateBusiness(queryClient),
  });

  if (query.isPending) return <><ModuleHeader slug="servicos" title="Serviços" description="Corretivas, preventivas e liberação da frota." /><PageSkeleton cards={4} /></>;
  if (query.error) return <><ModuleHeader slug="servicos" title="Serviços" description="Corretivas, preventivas e liberação da frota." /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

  const { ncs, vehicles, centers } = query.data;
  const orders = query.data.orders.filter((order) => !search.unit || order.unit_id === search.unit);
  const filtered = orders.filter((order) => !kind || order.kind === kind);
  const activeCorrective = orders.filter((order) => order.kind === "corrective" && order.step !== "completed");
  const preventive = orders.filter((order) => order.kind === "preventive" && order.step !== "completed");
  const elapsed = activeCorrective.map((order) => Math.max(0, (query.dataUpdatedAt - new Date(order.started_at).getTime()) / 3_600_000));
  const mttr = elapsed.length > 0 ? elapsed.reduce((sum, value) => sum + value, 0) / elapsed.length : 0;
  const blocked = vehicles.filter((vehicle) => vehicle.status === "blocked" || vehicle.status === "maintenance").length;
  const chatOrder = orders.find((order) => order.id === chatOrderId);

  const openCreate = (parent?: ServiceOrderItem) => {
    const vehicle = vehicles.find((item) => item.id === parent?.vehicle_id) ?? vehicles[0];
    setTitle(parent ? `Serviço complementar — ${parent.category}` : "");
    setServiceKind(parent?.kind ?? "corrective");
    setCategory(parent?.category ?? "Freios");
    setVehicleId(vehicle?.id ?? "");
    setWorkshopId(parent?.workshop_id ?? centers[0]?.id ?? "");
    setParentId(parent?.id ?? "none");
    setNcId(parent?.nc_id ?? "none");
    setOdometer(parent?.odometer_km ?? vehicle?.odometer_km ?? 0);
    setEstimatedCost(0);
    setSlaHours(8);
    setDialogOpen(true);
  };
  const submitOrder = () => {
    const vehicle = vehicles.find((item) => item.id === vehicleId);
    const workshop = centers.find((center) => center.id === workshopId);
    const parent = orders.find((order) => order.id === parentId);
    const nc = ncs.find((item) => item.id === ncId);
    if (!title.trim() || !vehicle || !workshop) {
      toast.error("Informe o serviço, o veículo e a oficina responsável.");
      return;
    }
    const unitName = parent?.unit_name ?? nc?.unit_name ?? orders.find((order) => order.vehicle_id === vehicle.id)?.unit_name ?? "Unidade não identificada";
    createOrder.mutate({
      title: title.trim(), kind: serviceKind, category: category.trim() || "Geral", vehicle_id: vehicle.id,
      vehicle_plate: vehicle.plate, unit_id: vehicle.unit_id ?? parent?.unit_id ?? nc?.unit_id ?? "",
      unit_name: unitName, parent_id: parent?.id, nc_id: nc?.id, workshop_id: workshop.id,
      workshop_name: workshop.name, odometer_km: odometer, estimated_cost: estimatedCost, sla_hours: slaHours,
    });
  };

  return <div>
    <ModuleHeader slug="servicos" title="Serviços" description="OS Pai e Filha, execução por etapas, oficinas georreferenciadas e liberação da frota." actions={<><Badge variant="outline"><Wrench aria-hidden="true" />{ncs.length} NC(s) em andamento</Badge><Button onClick={() => setCenterDialogOpen(true)}><Plus aria-hidden="true" />Nova oficina</Button><Button onClick={() => openCreate()} disabled={vehicles.length === 0 || centers.length === 0}><Plus aria-hidden="true" />Nova OS</Button></>} />
    <section aria-label="Resumo de serviços" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTile label="OS corretivas em andamento" value={activeCorrective.length} intent={activeCorrective.length > 0 ? "warn" : "ok"} />
      <KpiTile label="Preventivas em andamento" value={preventive.length} intent="neutral" />
      <KpiTile label="MTTR em curso" value={formatHours(mttr)} intent={mttr > 24 ? "fail" : "ok"} />
      <KpiTile label="Veículos indisponíveis" value={blocked} intent={blocked > 0 ? "fail" : "ok"} />
    </section>

    <Card className="mt-6">
      <CardHeader><CardTitle className="flex items-center gap-2"><Wrench className="size-5" aria-hidden="true" />Quadro de Ordens de Serviço</CardTitle><CardDescription>Avance na sequência Aberta → Em Execução → Aguardando Peças → Concluída. OS Filhas permanecem vinculadas à OS Pai.</CardDescription></CardHeader>
      <CardContent><div className="mb-4"><FilterSelect id="service-kind" label="Filtrar OS por tipo" value={kind} allLabel="Todas as OS" options={kindOptions} onChange={(value) => setKind(value as ServiceKind | undefined)} /></div>
        {filtered.length === 0 ? <EmptyState icon={CheckCircle2} title="Nenhuma OS neste quadro" description={orders.length === 0 ? "Não há ordens de serviço neste recorte." : "Não há ordens do tipo selecionado. Altere o filtro para ver os demais serviços."} action={orders.length === 0 ? <Button onClick={() => openCreate()} disabled={vehicles.length === 0 || centers.length === 0}><Plus aria-hidden="true" />Criar OS</Button> : <Button onClick={() => setKind(undefined)}>Ver todas as OS</Button>} /> : <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-4">{stages.map((stage) => {
          const stageOrders = filtered.filter((order) => boardStep(order.step) === stage.id);
          return <section key={stage.id} aria-label={`OS em ${stage.label}`} className="rounded-lg border bg-muted/20 p-3"><div className="mb-3 flex items-center justify-between gap-2"><h3 className="font-medium">{stage.label}</h3><Badge variant="secondary">{stageOrders.length}</Badge></div>{stageOrders.length === 0 ? <p className="py-8 text-center text-xs text-muted-foreground">Nenhuma OS nesta etapa.</p> : <div className="space-y-3">{stageOrders.map((order) => {
            const targetStep = nextSteps[order.step];
            const parent = orders.find((candidate) => candidate.id === order.parent_id);
            const nc = ncs.find((item) => item.id === order.nc_id);
            const hours = Math.max(0, (query.dataUpdatedAt - new Date(order.started_at).getTime()) / 3_600_000);
            return <article key={order.id} className="rounded-md border bg-card p-3">
              <div className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs font-semibold">{order.code}</span><Badge variant={order.kind === "corrective" ? "destructive" : "secondary"}>{order.kind === "corrective" ? "Corretiva" : "Preventiva"}</Badge>{order.parent_id ? <Badge variant="outline"><GitBranch aria-hidden="true" />OS Filha</Badge> : order.children_count > 0 ? <Badge variant="outline"><GitBranch aria-hidden="true" />OS Pai · {order.children_count}</Badge> : null}</div>
              <h4 className="mt-3 text-sm font-semibold">{order.title}</h4><p className="mt-1 text-xs text-muted-foreground">{order.category} · {order.workshop_name}</p>
              {parent ? <p className="mt-2 text-xs text-muted-foreground">Vinculada à OS Pai <span className="font-mono">{parent.code}</span></p> : null}
              <div className="mt-3 flex items-center justify-between gap-2"><Link to="/veiculos/$id" params={{ id: order.vehicle_id }} className="font-mono text-sm font-medium hover:underline">{order.vehicle_plate}</Link><span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Clock3 className="size-3.5" aria-hidden="true" />{formatHours(hours)}</span></div><p className="mt-1 text-xs text-muted-foreground">{order.unit_name} · {new Intl.NumberFormat("pt-BR").format(order.odometer_km)} km</p>
              {nc ? <Link to="/checklists/$id" params={{ id: nc.checklist_id }} className="mt-2 inline-block text-xs hover:underline">NC: {nc.item_code.replaceAll("_", " ")}</Link> : null}
              <dl className="mt-3 grid grid-cols-2 gap-2 text-xs"><div><dt className="text-muted-foreground">Previsto</dt><dd className="mt-1 font-mono">{formatCurrency(order.estimated_cost)}</dd></div><div><dt className="text-muted-foreground">Realizado</dt><dd className="mt-1 font-mono">{formatCurrency(order.actual_cost)}</dd></div></dl>
              <div className="mt-3 flex flex-wrap gap-2"><Button size="xs" variant="outline" onClick={() => setChatOrderId(order.id)}><MessageSquare aria-hidden="true" />Chat ({order.chat_messages.length})</Button>{order.external_token ? <Button size="xs" variant="outline" asChild><a href={`/os-externa/${order.external_token}`} target="_blank" rel="noreferrer"><ExternalLink aria-hidden="true" />Portal externo sem login</a></Button> : null}{order.external_token ? <Button size="xs" variant="ghost" disabled={revokeOsLink.isPending} onClick={() => { if (window.confirm("Revogar o link do portal externo desta OS? Quem tiver o link perde o acesso.")) revokeOsLink.mutate(order.id); }}>Revogar link</Button> : null}{!order.parent_id && order.step !== "completed" ? <Button size="xs" variant="ghost" onClick={() => openCreate(order)}><GitBranch aria-hidden="true" />Criar OS Filha</Button> : null}</div>
              {targetStep ? <Button size="sm" className="mt-3 w-full" disabled={advanceOrder.isPending} onClick={() => advanceOrder.mutate({ id: order.id, step: targetStep })}>Avançar para {stepLabels[targetStep]}</Button> : null}
              {order.step === "completed" && nc ? <Button size="sm" variant="outline" className="mt-3 w-full" disabled={release.isPending} onClick={() => release.mutate(order)}><LockOpen aria-hidden="true" />Resolver NC e liberar</Button> : null}
            </article>;
          })}</div>}</section>;
        })}</div>}
      </CardContent>
    </Card>

    <Card className="mt-6"><CardHeader><CardTitle className="flex items-center gap-2"><MapPin className="size-5" aria-hidden="true" />Rede Credenciada de Oficinas Georreferenciadas</CardTitle><CardDescription>Distância, avaliação, segmentos atendidos e ocupação dos boxes da rede homologada.</CardDescription></CardHeader><CardContent>{centers.length === 0 ? <EmptyState title="Nenhuma oficina credenciada" description="A rede de oficinas ainda não foi disponibilizada." /> : <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-4">{centers.map((center) => {
      const occupation = center.capacity_boxes > 0 ? Math.min(100, (center.active_orders / center.capacity_boxes) * 100) : 0;
      return <article key={center.id} className="rounded-lg border p-4"><div className="flex items-start justify-between gap-2"><Wrench className="size-5 text-muted-foreground" aria-hidden="true" />{center.homologated ? <Badge variant="secondary">Homologada</Badge> : <Badge variant="destructive">Não homologada</Badge>}</div><h3 className="mt-3 font-semibold">{center.name}</h3><p className="mt-1 text-xs text-muted-foreground">CNPJ {center.cnpj}</p><div className="mt-4 rounded-md border p-3"><p className="flex items-center gap-2 text-sm"><MapPin className="size-4 text-muted-foreground" aria-hidden="true" />{center.city}/{center.state} · {formatDecimal(center.distance_km, 1)} km</p><p className="mt-1 font-mono text-xs text-muted-foreground">Lat. {center.lat.toFixed(4)} · Long. {center.lng.toFixed(4)}</p><div className="mt-3"><RatingStars rating={center.rating} /></div></div><div className="mt-3 flex flex-wrap gap-1.5">{center.segments.map((segment) => <Badge key={segment} variant="outline">{segment}</Badge>)}</div><div className="mt-4"><div className="mb-2 flex justify-between gap-2 text-xs"><span className="text-muted-foreground">Ocupação de boxes</span><span className="font-mono tabular-nums">{center.active_orders}/{center.capacity_boxes}</span></div><Progress value={occupation} aria-label={`${center.name}: ${center.active_orders} de ${center.capacity_boxes} boxes ocupados`} /></div><p className="mt-3 text-xs text-muted-foreground">{center.phone}</p></article>;
    })}</div>}</CardContent></Card>

    {release.error ? <Alert variant="destructive" className="mt-4"><AlertTitle>Não foi possível liberar o veículo</AlertTitle><AlertDescription>{release.error.message}</AlertDescription></Alert> : null}

    <Dialog open={dialogOpen} onOpenChange={setDialogOpen}><DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"><DialogHeader><DialogTitle>{parentId === "none" ? "Nova Ordem de Serviço" : "Nova OS Filha"}</DialogTitle><DialogDescription>Vincule frota, NC, oficina e hierarquia. A OS será criada na etapa Aberta.</DialogDescription></DialogHeader><div className="grid gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2"><Label htmlFor="service-title">Serviço</Label><Input id="service-title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Descreva o serviço a executar" className="mt-2" /></div>
      <div><Label htmlFor="service-type">Tipo</Label><Select value={serviceKind} onValueChange={(value) => setServiceKind(value as ServiceKind)}><SelectTrigger id="service-type" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="corrective">Corretiva</SelectItem><SelectItem value="preventive">Preventiva</SelectItem></SelectContent></Select></div>
      <div><Label htmlFor="service-category">Categoria</Label><Input id="service-category" value={category} onChange={(event) => setCategory(event.target.value)} className="mt-2" /></div>
      <div><Label htmlFor="service-vehicle">Veículo</Label><Select value={vehicleId} onValueChange={(value) => { setVehicleId(value); setOdometer(vehicles.find((vehicle) => vehicle.id === value)?.odometer_km ?? 0); }}><SelectTrigger id="service-vehicle" className="mt-2 w-full"><SelectValue placeholder="Selecione o veículo" /></SelectTrigger><SelectContent>{vehicles.map((vehicle) => <SelectItem key={vehicle.id} value={vehicle.id}>{vehicle.plate}{vehicle.fleet_number ? ` · ${vehicle.fleet_number}` : ""}</SelectItem>)}</SelectContent></Select></div>
      <div><Label htmlFor="service-workshop">Oficina credenciada</Label><Select value={workshopId} onValueChange={setWorkshopId}><SelectTrigger id="service-workshop" className="mt-2 w-full"><SelectValue placeholder="Selecione a oficina" /></SelectTrigger><SelectContent>{centers.map((center) => <SelectItem key={center.id} value={center.id}>{center.name} · {formatDecimal(center.distance_km, 1)} km</SelectItem>)}</SelectContent></Select></div>
      <div><Label htmlFor="service-parent">OS Pai</Label><Select value={parentId} onValueChange={setParentId}><SelectTrigger id="service-parent" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">Sem OS Pai</SelectItem>{orders.filter((order) => !order.parent_id && order.step !== "completed").map((order) => <SelectItem key={order.id} value={order.id}>{order.code} · {order.vehicle_plate}</SelectItem>)}</SelectContent></Select></div>
      <div><Label htmlFor="service-nc">Não conformidade</Label><Select value={ncId} onValueChange={setNcId}><SelectTrigger id="service-nc" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">Sem NC vinculada</SelectItem>{ncs.map((nc) => <SelectItem key={nc.id} value={nc.id}>{nc.vehicle_plate ?? nc.vehicle_id} · {nc.item_code.replaceAll("_", " ")}</SelectItem>)}</SelectContent></Select></div>
      <div><Label htmlFor="service-odometer">Odômetro (km)</Label><Input id="service-odometer" type="number" min={0} value={odometer} onChange={(event) => setOdometer(Number.isFinite(event.target.valueAsNumber) ? Math.max(0, Math.trunc(event.target.valueAsNumber)) : 0)} className="mt-2" /></div>
      <div><Label htmlFor="service-sla">SLA (horas)</Label><Input id="service-sla" type="number" min={1} value={slaHours} onChange={(event) => setSlaHours(Number.isFinite(event.target.valueAsNumber) ? Math.max(1, Math.trunc(event.target.valueAsNumber)) : 8)} className="mt-2" /></div>
      <div><Label htmlFor="service-cost">Custo estimado (R$)</Label><Input id="service-cost" type="number" min={0} step="0.01" value={estimatedCost} onChange={(event) => setEstimatedCost(Number.isFinite(event.target.valueAsNumber) ? Math.max(0, event.target.valueAsNumber) : 0)} className="mt-2" /></div>
    </div><DialogFooter><Button variant="outline" onClick={() => setDialogOpen(false)}>Cancelar</Button><Button disabled={!title.trim() || !vehicleId || !workshopId || createOrder.isPending} onClick={submitOrder}><CheckCircle2 aria-hidden="true" />{createOrder.isPending ? "Criando..." : "Criar Ordem de Serviço"}</Button></DialogFooter></DialogContent></Dialog>

    <Dialog open={Boolean(chatOrder)} onOpenChange={(open) => { if (!open) setChatOrderId(undefined); }}><DialogContent><DialogHeader><DialogTitle>Histórico de chat da OS</DialogTitle><DialogDescription>{chatOrder?.code} · Mensagens trocadas com a oficina e a equipe interna.</DialogDescription></DialogHeader>{chatOrder?.chat_messages.length ? <ol className="max-h-96 space-y-4 overflow-y-auto">{chatOrder.chat_messages.map((message) => <li key={message.id} className="rounded-lg border p-3"><div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">{message.sender}</strong><Badge variant="outline">{message.role}</Badge></div><p className="mt-2 text-sm">{message.text}</p><time className="mt-2 block text-xs text-muted-foreground" dateTime={message.created_at}>{formatDateTime(message.created_at)}</time></li>)}</ol> : <EmptyState icon={MessageSquare} title="Nenhuma mensagem" description="O histórico desta OS ainda não possui mensagens." />}</DialogContent></Dialog>

    <Dialog open={centerDialogOpen} onOpenChange={(open) => { setCenterDialogOpen(open); if (!open) resetCenterForm(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Nova oficina</DialogTitle>
          <DialogDescription>Cadastre uma oficina para compor a rede credenciada e receber ordens de serviço.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Label htmlFor="center-name">Nome *</Label>
            <Input id="center-name" value={centerName} onChange={(event) => setCenterName(event.target.value)} placeholder="Ex: Oficina Mecânica Central" className="mt-2" />
          </div>
          <div>
            <Label htmlFor="center-cnpj">CNPJ</Label>
            <Input id="center-cnpj" value={centerCnpj} onChange={(event) => setCenterCnpj(event.target.value)} placeholder="00.000.000/0000-00" className="mt-2" />
          </div>
          <div>
            <Label htmlFor="center-phone">Telefone</Label>
            <Input id="center-phone" value={centerPhone} onChange={(event) => setCenterPhone(event.target.value)} placeholder="(11) 99999-9999" className="mt-2" />
          </div>
          <div>
            <Label htmlFor="center-city">Cidade</Label>
            <Input id="center-city" value={centerCity} onChange={(event) => setCenterCity(event.target.value)} placeholder="Ex: São Paulo" className="mt-2" />
          </div>
          <div>
            <Label htmlFor="center-state">UF (Estado)</Label>
            <Input id="center-state" maxLength={2} value={centerState} onChange={(event) => setCenterState(event.target.value.toUpperCase())} placeholder="SP" className="mt-2" />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="center-segments">Segmentos (separados por vírgula)</Label>
            <Input id="center-segments" value={centerSegments} onChange={(event) => setCenterSegments(event.target.value)} placeholder="Ex: Freios, Suspensão, Motor" className="mt-2" />
          </div>
          <div>
            <Label htmlFor="center-boxes">Boxes</Label>
            <Input id="center-boxes" type="number" min={1} value={centerBoxes} onChange={(event) => setCenterBoxes(Number.isFinite(event.target.valueAsNumber) ? Math.max(1, Math.trunc(event.target.valueAsNumber)) : 1)} className="mt-2" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => { setCenterDialogOpen(false); resetCenterForm(); }}>Cancelar</Button>
          <Button disabled={!centerName.trim() || createCenter.isPending} onClick={submitCenter}>
            <CheckCircle2 aria-hidden="true" />{createCenter.isPending ? "Salvando..." : "Salvar oficina"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}
