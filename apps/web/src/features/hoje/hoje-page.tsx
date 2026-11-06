import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { AlertOctagon, ArrowRight, BellRing } from "lucide-react";
import { toast } from "sonner";
import {
  Alert, AlertDescription, AlertTitle, AttentionList, Button, Card, CardContent, CardHeader, CardTitle,
  KpiTile, LiveFeed, StatusBadge,
  type AttentionAction, type AttentionListItem,
} from "ui";
import { api } from "../../lib/api";
import { ExecutiveDemoCarousel } from "../apresentacao/executive-carousel";
import { invalidateBusiness, unwrap, useBusinessContext, type AlertItem, type Today } from "../shared/api";
import { routeWithSearch } from "../shared/links";
import { ErrorState, formatDateTime, FreshnessWarning, PageHeader, PageSkeleton } from "../shared/states";

async function createWorkOrder(item: AttentionListItem): Promise<void> {
  const critical = await unwrap(api.GET("/nonconformities", { params: { query: { vehicle_id: item.vehicle.id, status: "open", severity: "critical", limit: 1 } } }));
  const page = critical.items.length > 0 ? critical : await unwrap(api.GET("/nonconformities", { params: { query: { vehicle_id: item.vehicle.id, status: "open", limit: 1 } } }));
  const nc = page.items[0];
  if (!nc) throw new Error(`Nenhuma NC aberta encontrada para ${item.vehicle.plate}. Abra a vistoria para revisar o veículo.`);
  await unwrap(api.POST("/nonconformities/{id}/work-order", { params: { path: { id: nc.id } }, body: { title: `Correção de ${nc.item_code.replaceAll("_", " ")} — ${item.vehicle.plate}`, note: item.reason } }));
}

export function HojePage() {
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const query = useQuery({ queryKey: ["today", tenantId, search.unit], queryFn: () => unwrap(api.GET("/today", { params: { query: { unit: search.unit } } })) });
  const action = useMutation({
    mutationFn: async ({ item, type }: { item: AttentionListItem; type: AttentionAction }) => {
      if (type === "create_work_order") return createWorkOrder(item);
      if (type === "block") await unwrap(api.POST("/vehicles/{id}/block", { params: { path: { id: item.vehicle.id } }, body: { reason: item.reason } }));
      if (type === "unblock") await unwrap(api.POST("/vehicles/{id}/unblock", { params: { path: { id: item.vehicle.id } } }));
    },
    onSuccess: (_, variables) => {
      toast.success(variables.type === "create_work_order" ? "Ordem de serviço criada. A NC está em andamento." : variables.type === "block" ? "Veículo bloqueado." : "Veículo desbloqueado.");
      invalidateBusiness(queryClient);
    },
    onError: (error) => toast.error(error.message),
  });
  const acknowledge = useMutation({
    mutationFn: (alert: AlertItem) => unwrap(api.POST("/alerts/{id}/ack", { params: { path: { id: alert.id } } })),
    onSuccess: () => { toast.success("Alerta reconhecido."); invalidateBusiness(queryClient); },
    onError: (error) => toast.error(error.message),
  });

  if (query.isPending) return <PageSkeleton cards={5} />;
  if (query.error) return <><PageHeader title="Hoje" /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;
  const data: Today = query.data;
  const { summary } = data;
  const openChecklist = (item: AttentionListItem) => void navigate({ to: "/checklists", search: (previous) => ({ ...previous, vehicle_id: item.vehicle.id, result: undefined, period: "today", from: undefined, to: undefined }) });
  const onAction = (item: AttentionListItem, type: AttentionAction) => { if (type === "open_checklist") openChecklist(item); else action.mutate({ item, type }); };
  const pendingKey = action.isPending && action.variables ? `${action.variables.item.vehicle.id}:${action.variables.type}` : undefined;

  return (
    <div>
      {!search.tour && <ExecutiveDemoCarousel compact initialStep={1} />}
      <PageHeader title="Hoje" description="Gestão por exceção da operação em tempo real." />
      <FreshnessWarning seconds={data.freshness_s} />
      <section aria-label="Indicadores de hoje" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <KpiTile label="Vistorias hoje" value={`${summary.checklists_today}/${summary.expected}`} intent="neutral" href={routeWithSearch("/checklists", search, { period: "today", from: undefined, to: undefined })} />
        <KpiTile label="Reprovadas" value={summary.rejected_today} intent={summary.rejected_today > 0 ? "fail" : "ok"} href={routeWithSearch("/checklists", search, { result: "rejected", period: "today", from: undefined, to: undefined })} />
        <KpiTile label="NC críticas abertas" value={summary.critical_nc_open} intent={summary.critical_nc_open > 0 ? "fail" : "ok"} href={routeWithSearch("/nao-conformidades", search, { status: "open", severity: "critical" })} />
        <KpiTile label="Bloqueados" value={summary.vehicles_blocked} intent={summary.vehicles_blocked > 0 ? "warn" : "ok"} href={routeWithSearch("/veiculos", search, { status: "blocked" })} />
        <KpiTile label="Sem vistoria" value={summary.vehicles_overdue} intent={summary.vehicles_overdue > 0 ? "warn" : "ok"} href={routeWithSearch("/veiculos", search, { attention: "overdue" })} />
      </section>
      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><AlertOctagon className="size-5 text-status-critical" aria-hidden="true" />Atenção agora</CardTitle></CardHeader>
          <CardContent><AttentionList items={data.attention} onAction={onAction} pendingKey={pendingKey} /></CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0"><CardTitle>Últimos checklists</CardTitle><Button variant="ghost" size="sm" asChild><a href={routeWithSearch("/checklists", search)}>Ver todos<ArrowRight aria-hidden="true" /></a></Button></CardHeader>
          <CardContent><LiveFeed events={data.recent_checklists} onOpen={(id) => void navigate({ to: "/checklists/$id", params: { id } })} /></CardContent>
        </Card>
      </div>
      <Card className="mt-6">
        <CardHeader className="flex flex-row items-center justify-between space-y-0"><CardTitle className="flex items-center gap-2"><BellRing className="size-5" aria-hidden="true" />Alertas abertos</CardTitle><Button variant="ghost" size="sm" asChild><a href={routeWithSearch("/alertas", search, { status: "triggered" })}>Ver todos<ArrowRight aria-hidden="true" /></a></Button></CardHeader>
        <CardContent>
          {data.alerts_open.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum alerta disparado. A operação está dentro das regras configuradas.</p> : <ul className="divide-y">{data.alerts_open.map((alert) => <li key={alert.id} className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 md:flex-row md:items-center"><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><StatusBadge status={alert.severity} /><strong className="text-sm">{alert.rule_name ?? "Alerta operacional"}</strong></div><p className="mt-1 text-sm text-muted-foreground">{alert.subject_label ?? alert.subject_id} · observado {alert.explanation.observed ?? "—"} · baseline {alert.explanation.baseline ?? "—"}</p><time className="text-xs text-muted-foreground" dateTime={alert.triggered_at}>{formatDateTime(alert.triggered_at)}</time></div><Button size="sm" variant="outline" disabled={acknowledge.isPending} onClick={() => acknowledge.mutate(alert)}>Reconhecer</Button></li>)}</ul>}
        </CardContent>
      </Card>
      {action.error ? <Alert variant="destructive" className="mt-4"><AlertTitle>Ação não concluída</AlertTitle><AlertDescription>{action.error.message}</AlertDescription></Alert> : null}
    </div>
  );
}
