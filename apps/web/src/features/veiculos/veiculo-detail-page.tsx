import { useState } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { ArrowLeft, Ban, LockOpen, Pencil, Printer, Wrench } from "lucide-react";
import { toast } from "sonner";
import { Button, Card, CardContent, CardHeader, CardTitle, HealthScore, Separator, StatusBadge, VehicleChip, VehicleQr } from "ui";
import { api } from "../../lib/api";
import { invalidateBusiness, unwrap, useBusinessContext } from "../shared/api";
import { ErrorState, formatDateTime, PageHeader, PageSkeleton, WidgetSkeleton } from "../shared/states";
import { VehicleFormDialog } from "./vehicle-form-dialog";
import { VehicleQrDialog } from "./vehicle-qr-dialog";

const eventLabels: Record<string, string> = { "checklist.submitted": "Vistoria registrada", "nonconformity.opened": "NC aberta", "nonconformity.resolved": "NC resolvida", "nonconformity.dismissed": "NC descartada", "vehicle.blocked": "Veículo bloqueado", "vehicle.unblocked": "Veículo desbloqueado", "work_order.created": "OS criada", "work_order.done": "OS concluída" };
export function VeiculoDetailPage() {
  const { id } = useParams({ from: "/_authenticated/veiculos/$id" });
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const [editOpen, setEditOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const vehicle = useQuery({ queryKey: ["vehicle", tenantId, id], queryFn: () => unwrap(api.GET("/vehicles/{id}", { params: { path: { id } } })) });
  const health = useQuery({ queryKey: ["vehicle-health", tenantId, id], queryFn: () => unwrap(api.GET("/vehicles/{id}/health", { params: { path: { id } } })) });
  const timeline = useInfiniteQuery({ queryKey: ["vehicle-timeline", tenantId, id], initialPageParam: undefined as string | undefined, queryFn: ({ pageParam }) => unwrap(api.GET("/vehicles/{id}/timeline", { params: { path: { id } }, query: { cursor: pageParam, limit: 20 } })), getNextPageParam: (last) => last.next_cursor ?? undefined });
  const ncs = useQuery({ queryKey: ["vehicle-ncs", tenantId, id], queryFn: () => unwrap(api.GET("/nonconformities", { params: { query: { vehicle_id: id, limit: 50 } } })) });
  const stateMutation = useMutation({ mutationFn: (blocked: boolean) => unwrap(blocked ? api.POST("/vehicles/{id}/unblock", { params: { path: { id } } }) : api.POST("/vehicles/{id}/block", { params: { path: { id } }, body: { reason: "Bloqueio manual pelo detalhe do veículo" } })), onSuccess: () => { toast.success("Estado do veículo atualizado."); invalidateBusiness(queryClient); }, onError: (error) => toast.error(error.message) });
  if (vehicle.isPending) return <PageSkeleton cards={2} />;
  if (vehicle.error) return <><PageHeader title="Detalhe do veículo" /><ErrorState error={vehicle.error} onRetry={() => void vehicle.refetch()} /></>;
  const data = vehicle.data;
  const events = timeline.data?.pages.flatMap((page) => page.items) ?? [];
  const orders = events.filter((event) => event.type.startsWith("work_order."));
  return <div>
    <Button variant="ghost" size="sm" className="mb-3" asChild><Link to="/veiculos"><ArrowLeft aria-hidden="true" />Voltar para veículos</Link></Button>
    <PageHeader title={data.plate} description={`${[data.brand, data.model].filter(Boolean).join(" ") || "Modelo não informado"}${data.year ? ` · ${data.year}` : ""}`} actions={<><StatusBadge status={data.status} /><Button variant="outline" onClick={() => setEditOpen(true)}><Pencil aria-hidden="true" />Editar</Button><Button variant="outline" onClick={() => setQrOpen(true)}><Printer aria-hidden="true" />Imprimir QR</Button>{["active", "blocked"].includes(data.status) ? <Button variant="outline" disabled={stateMutation.isPending} onClick={() => stateMutation.mutate(data.status === "blocked")}>{data.status === "blocked" ? <LockOpen aria-hidden="true" /> : <Ban aria-hidden="true" />}{data.status === "blocked" ? "Desbloquear" : "Bloquear"}</Button> : null}</>} />
    <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
      <div className="space-y-6">
        <Card><CardHeader><CardTitle>Health score</CardTitle></CardHeader><CardContent>{health.isPending ? <WidgetSkeleton /> : health.error ? <ErrorState error={health.error} onRetry={() => void health.refetch()} /> : <><HealthScore score={health.data.health_score} components={health.data.components} /><Separator className="my-5" /><dl className="grid grid-cols-3 gap-3 text-sm"><div><dt className="text-xs text-muted-foreground">NCs abertas</dt><dd className="mt-1 font-mono text-xl tabular-nums">{health.data.open_nc ?? 0}</dd></div><div><dt className="text-xs text-muted-foreground">NCs críticas</dt><dd className="mt-1 font-mono text-xl tabular-nums">{health.data.open_nc_critical ?? 0}</dd></div><div><dt className="text-xs text-muted-foreground">Última vistoria</dt><dd className="mt-1">{formatDateTime(health.data.last_checklist_at)}</dd></div></dl></>}</CardContent></Card>
        <Card><CardHeader><CardTitle>Timeline</CardTitle></CardHeader><CardContent>{timeline.isPending ? <WidgetSkeleton /> : timeline.error ? <ErrorState error={timeline.error} onRetry={() => void timeline.refetch()} /> : events.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum evento registrado para este veículo.</p> : <><ol className="relative ml-2 space-y-5 border-l pl-5">{events.map((event, index) => <li key={`${event.type}-${event.occurred_at}-${index}`} className="relative"><span className="absolute -left-[27px] top-1 size-3 rounded-full border-2 border-card bg-primary" /><div className="flex flex-wrap items-center gap-2"><strong className="text-sm">{eventLabels[event.type] ?? event.type}</strong>{event.result ? <StatusBadge status={event.result} /> : null}{event.severity ? <StatusBadge status={event.severity} /> : null}</div><p className="mt-1 text-sm text-muted-foreground">{event.description ?? "Evento operacional registrado."}</p><time className="text-xs text-muted-foreground" dateTime={event.occurred_at}>{formatDateTime(event.occurred_at)}</time>{event.checklist_id ? <Link to="/checklists/$id" params={{ id: event.checklist_id }} className="ml-3 text-xs text-primary underline">Abrir vistoria</Link> : null}</li>)}</ol>{timeline.hasNextPage ? <Button className="mt-4" variant="outline" disabled={timeline.isFetchingNextPage} onClick={() => void timeline.fetchNextPage()}>Carregar eventos anteriores</Button> : null}</>}</CardContent></Card>
        <Card><CardHeader><CardTitle>Não conformidades</CardTitle></CardHeader><CardContent>{ncs.isPending ? <WidgetSkeleton /> : ncs.error ? <ErrorState error={ncs.error} onRetry={() => void ncs.refetch()} /> : ncs.data.items.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma NC registrada.</p> : <ul className="divide-y">{ncs.data.items.map((nc) => <li key={nc.id} className="py-3 first:pt-0 last:pb-0"><div className="flex flex-wrap items-center gap-2"><Link to="/checklists/$id" params={{ id: nc.checklist_id }} className="font-medium hover:underline">{nc.item_code.replaceAll("_", " ")}</Link><StatusBadge status={nc.severity} /><StatusBadge status={nc.status} /></div><p className="mt-1 text-xs text-muted-foreground">{formatDateTime(nc.created_at)}{nc.work_order_id ? ` · OS ${nc.work_order_id}` : ""}</p></li>)}</ul>}</CardContent></Card>
      </div>
      <aside className="space-y-6"><Card><CardHeader><CardTitle>Identificação</CardTitle></CardHeader><CardContent><VehicleChip plate={data.plate} fleetNumber={data.fleet_number} kind={data.kind} /><VehicleQr className="mt-4" qrCode={data.qr_code} plate={data.plate} fleetNumber={data.fleet_number} kind={data.kind} /></CardContent></Card><Card><CardHeader><CardTitle className="flex items-center gap-2"><Wrench className="size-5" aria-hidden="true" />Ordens de serviço</CardTitle></CardHeader><CardContent>{orders.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma OS na timeline carregada.</p> : <ul className="space-y-3">{orders.map((order, index) => <li key={`${order.work_order_id}-${index}`}><p className="text-sm font-medium">{order.description ?? "Ordem de serviço"}</p><p className="text-xs text-muted-foreground">{formatDateTime(order.occurred_at)}</p><code className="text-xs">{order.work_order_id}</code></li>)}</ul>}</CardContent></Card></aside>
    </div>
    <VehicleFormDialog open={editOpen} onOpenChange={setEditOpen} vehicle={data} />
    <VehicleQrDialog vehicle={data} open={qrOpen} onOpenChange={setQrOpen} />
  </div>;
}
