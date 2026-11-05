import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearch } from "@tanstack/react-router";
import { CalendarClock, CheckCircle2, Clock3, LockOpen, Wrench } from "lucide-react";
import { toast } from "sonner";
import {
  Alert, AlertDescription, AlertTitle, Badge, Button, Card, CardContent, CardDescription,
  CardHeader, CardTitle, EmptyState, KpiTile, StatusBadge, Table, TableBody, TableCell,
  TableHead, TableHeader, TableRow,
} from "ui";
import { api } from "../../lib/api";
import { invalidateBusiness, unwrap, useBusinessContext, type Nonconformity } from "../shared/api";
import { FilterSelect } from "../shared/filters";
import { ErrorState, formatDateTime, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { formatHours } from "./module-utils";

type ServiceKind = "corrective" | "preventive";
interface ServiceOrder { id: string; kind: ServiceKind; vehicleId: string; plate: string; unitName: string; title: string; workshop: string; startedAt: string; checklistId?: string; nc?: Nonconformity }
const workshops = ["Oficina Central — Box 01", "Diesel Norte — Box 03", "Oficina Betim — Box 02", "Parada Rápida — Box 04"];
const kindOptions = [{ value: "corrective", label: "Corretivas" }, { value: "preventive", label: "Preventivas" }];

export function ServicosPage() {
  const search = useSearch({ strict: false });
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const [kind, setKind] = useState<ServiceKind | undefined>();
  const query = useQuery({
    queryKey: ["servicos", tenantId, search.unit],
    queryFn: async () => {
      const [ncs, vehicles] = await Promise.all([
        unwrap(api.GET("/nonconformities", { params: { query: { unit_id: search.unit, status: "in_progress", limit: 100 } } })),
        unwrap(api.GET("/vehicles", { params: { query: { unit_id: search.unit, limit: 100 } } })),
      ]);
      return { ncs: ncs.items, vehicles: vehicles.items };
    },
  });
  const release = useMutation({
    mutationFn: async (order: ServiceOrder) => {
      if (!order.nc) throw new Error("A liberação pela API está disponível para OS corretivas vinculadas a uma NC.");
      await unwrap(api.PATCH("/nonconformities/{id}", { params: { path: { id: order.nc.id } }, body: { status: "resolved", note: "Manutenção concluída e veículo liberado pelo quadro de Serviços." } }));
      const vehicle = query.data?.vehicles.find((item) => item.id === order.vehicleId);
      try {
        if (vehicle?.status === "blocked") await unwrap(api.POST("/vehicles/{id}/unblock", { params: { path: { id: vehicle.id } } }));
        if (vehicle?.status === "maintenance") await unwrap(api.PATCH("/vehicles/{id}", { params: { path: { id: vehicle.id } }, body: { status: "active" } }));
      } catch (error) {
        const reason = error instanceof Error ? error.message : "falha desconhecida";
        throw new Error(`A NC foi resolvida, mas o veículo não foi liberado: ${reason}. Abra o detalhe do veículo para concluir a liberação.`);
      }
      return vehicle?.status;
    },
    onSuccess: (previousStatus) => {
      toast.success(previousStatus === "blocked" || previousStatus === "maintenance" ? "NC resolvida e veículo liberado para a operação." : "NC resolvida. O veículo já estava liberado.");
    },
    onError: (error) => toast.error(error.message),
    onSettled: () => invalidateBusiness(queryClient),
  });

  if (query.isPending) return <><ModuleHeader slug="servicos" title="Serviços" description="Corretivas, preventivas e liberação da frota." /><PageSkeleton cards={4} /></>;
  if (query.error) return <><ModuleHeader slug="servicos" title="Serviços" description="Corretivas, preventivas e liberação da frota." /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

  const { ncs, vehicles } = query.data;
  const corrective: ServiceOrder[] = ncs.filter((nc) => Boolean(nc.work_order_id)).sort((a, b) => a.created_at.localeCompare(b.created_at)).map((nc, index) => ({ id: nc.work_order_id ?? nc.id, kind: "corrective", vehicleId: nc.vehicle_id, plate: nc.vehicle_plate ?? nc.vehicle_id, unitName: nc.unit_name ?? "Unidade não identificada", title: nc.item_code.replaceAll("_", " "), workshop: workshops[index % workshops.length] ?? workshops[0] ?? "Oficina responsável", startedAt: nc.created_at, checklistId: nc.checklist_id, nc }));
  const preventive: ServiceOrder[] = vehicles.filter((vehicle) => vehicle.kind === "tractor" && vehicle.status === "active").slice(0, 4).map((vehicle, index) => ({ id: `PREV-${vehicle.fleet_number ?? vehicle.plate}`, kind: "preventive", vehicleId: vehicle.id, plate: vehicle.plate, unitName: "Programação da unidade", title: index % 2 === 0 ? "Revisão preventiva de 20.000 km" : "Inspeção de freios e segurança", workshop: workshops[index % workshops.length] ?? workshops[0] ?? "Oficina responsável", startedAt: new Date(query.dataUpdatedAt + (index + 1) * 3 * 86_400_000).toISOString() }));
  const orders = [...corrective, ...preventive];
  const filtered = orders.filter((order) => !kind || order.kind === kind);
  const elapsed = corrective.map((order) => Math.max(0, (query.dataUpdatedAt - new Date(order.startedAt).getTime()) / 3_600_000));
  const mttr = elapsed.length > 0 ? elapsed.reduce((sum, value) => sum + value, 0) / elapsed.length : 0;
  const blocked = vehicles.filter((vehicle) => vehicle.status === "blocked" || vehicle.status === "maintenance").length;

  return <div>
    <ModuleHeader slug="servicos" title="Serviços" description="Quadro de OS corretivas reais e preventivas programadas, da oficina à liberação." actions={<Badge variant="outline"><Wrench aria-hidden="true" />{corrective.length} corretivas com NC real</Badge>} />
    <section aria-label="Resumo de serviços" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTile label="OS corretivas em andamento" value={corrective.length} intent={corrective.length > 0 ? "warn" : "ok"} />
      <KpiTile label="Preventivas programadas" value={preventive.length} intent="neutral" />
      <KpiTile label="MTTR em curso" value={formatHours(mttr)} intent={mttr > 24 ? "fail" : "ok"} />
      <KpiTile label="Veículos indisponíveis" value={blocked} intent={blocked > 0 ? "fail" : "ok"} />
    </section>
    <p className="mt-3 text-xs leading-5 text-muted-foreground">O MTTR em curso mede o tempo desde a abertura da NC até agora. Oficinas e preventivas são dados ilustrativos da prévia; a resolução da NC e a liberação do veículo usam a API.</p>

    <Card className="mt-6">
      <CardHeader><CardTitle className="flex items-center gap-2"><Wrench className="size-5" aria-hidden="true" />Quadro de Ordens de Serviço</CardTitle><CardDescription>Corretivas originadas por NCs em andamento e preventivas futuras.</CardDescription></CardHeader>
      <CardContent><div className="mb-4"><FilterSelect id="service-kind" label="Filtrar OS por tipo" value={kind} allLabel="Todas as OS" options={kindOptions} onChange={(value) => setKind(value as ServiceKind | undefined)} /></div>{filtered.length === 0 ? <EmptyState icon={CheckCircle2} title="Nenhuma OS neste quadro" description={orders.length === 0 ? "Não há corretivas em andamento nem preventivas programadas neste recorte." : "Não há ordens do tipo selecionado. Altere o filtro para ver os demais serviços."} action={orders.length === 0 ? <Button variant="outline" asChild><Link to="/nao-conformidades" search={{ status: "open" }}>Abrir NCs para criar OS</Link></Button> : <Button onClick={() => setKind(undefined)}>Ver todas as OS</Button>} /> : <Table><TableHeader><TableRow><TableHead>OS</TableHead><TableHead>Tipo</TableHead><TableHead>Veículo</TableHead><TableHead>Serviço</TableHead><TableHead>Oficina responsável</TableHead><TableHead>Início / previsão</TableHead><TableHead>Tempo em box</TableHead><TableHead>Status</TableHead><TableHead>Ação</TableHead></TableRow></TableHeader><TableBody>{filtered.map((order) => {
        const hours = Math.max(0, (query.dataUpdatedAt - new Date(order.startedAt).getTime()) / 3_600_000);
        return <TableRow key={`${order.kind}-${order.id}`}><TableCell>{order.checklistId ? <Link to="/checklists/$id" params={{ id: order.checklistId }} className="font-mono text-xs hover:underline" title="Abrir vistoria de origem">{order.id.slice(0, 8)}</Link> : <span className="font-mono text-xs">{order.id}</span>}</TableCell><TableCell><Badge variant={order.kind === "corrective" ? "destructive" : "secondary"}>{order.kind === "corrective" ? "Corretiva" : "Preventiva"}</Badge></TableCell><TableCell><Link to="/veiculos/$id" params={{ id: order.vehicleId }} className="font-mono font-medium hover:underline">{order.plate}</Link><span className="block text-xs text-muted-foreground">{order.unitName}</span></TableCell><TableCell>{order.title}</TableCell><TableCell>{order.workshop}</TableCell><TableCell><time dateTime={order.startedAt}>{formatDateTime(order.startedAt)}</time></TableCell><TableCell>{order.kind === "corrective" ? <span className="inline-flex items-center gap-1 font-mono tabular-nums"><Clock3 className="size-3.5" aria-hidden="true" />{formatHours(hours)}</span> : <span className="inline-flex items-center gap-1 text-muted-foreground"><CalendarClock className="size-3.5" aria-hidden="true" />Programada</span>}</TableCell><TableCell><StatusBadge status={order.kind === "corrective" ? "in_progress" : "open"} /></TableCell><TableCell>{order.kind === "corrective" ? <Button size="sm" variant="outline" disabled={release.isPending} onClick={() => release.mutate(order)}><LockOpen aria-hidden="true" />Resolver NC e liberar</Button> : <Button size="sm" variant="ghost" asChild><Link to="/veiculos/$id" params={{ id: order.vehicleId }}>Ver veículo</Link></Button>}</TableCell></TableRow>;
      })}</TableBody></Table>}</CardContent>
    </Card>

    <Card className="mt-6"><CardHeader><CardTitle>Capacidade por oficina</CardTitle><CardDescription>Distribuição das ordens exibidas no quadro.</CardDescription></CardHeader><CardContent className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">{workshops.map((workshop) => {
      const assigned = orders.filter((order) => order.workshop === workshop);
      const active = assigned.filter((order) => order.kind === "corrective").length;
      return <article key={workshop} className="rounded-lg border p-4"><Wrench className="size-5 text-muted-foreground" aria-hidden="true" /><h3 className="mt-3 font-medium">{workshop}</h3><dl className="mt-3 grid grid-cols-2 gap-3 text-sm"><div><dt className="text-xs text-muted-foreground">Em box</dt><dd className="mt-1 font-mono text-xl tabular-nums">{active}</dd></div><div><dt className="text-xs text-muted-foreground">Programadas</dt><dd className="mt-1 font-mono text-xl tabular-nums">{assigned.length - active}</dd></div></dl></article>;
    })}</CardContent></Card>
    {release.error ? <Alert variant="destructive" className="mt-4"><AlertTitle>Não foi possível liberar o veículo</AlertTitle><AlertDescription>{release.error.message}</AlertDescription></Alert> : null}
  </div>;
}
