import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { AlertOctagon, ArrowRight, BellRing, ClipboardCheck, Eye } from "lucide-react";
import { Button, Card, CardContent, CardHeader, CardTitle, StatusBadge, type AttentionAction, type AttentionListItem } from "ui";
import { api } from "../../lib/api";
import { invalidateBusiness, unwrap, useBusinessContext, type AlertItem, type Nonconformity, type Today } from "../shared/api";
import { UserError } from "../shared/errors";
import { notify } from "../shared/notify";
import type { AppSearch } from "../shared/search";
import { ErrorState, formatDateTime, FreshnessWarning, PageHeader, PageSkeleton } from "../shared/states";
import { invalidateOrders } from "../modulos/os/os-data";
import { isNcWorkOrderConflict, NC_WORK_ORDER_CONFLICT_MESSAGE, ncWorkOrderTitle } from "../nc/nc-logic";
import { formatAlertInlineSummary } from "../alertas/alert-format";
import { AttentionQueue, type AttentionQueueItem } from "./attention-queue";
import { checklistsTodaySuffix, resolveAttentionChecklistTarget } from "./hoje-format";
import { RecentChecklists } from "./recent-checklists";

async function openNonconformityOf(item: AttentionListItem): Promise<Nonconformity> {
  const critical = await unwrap(
    api.GET("/nonconformities", { params: { query: { vehicle_id: item.vehicle.id, status: "open", severity: "critical", limit: 1 } } }),
  );
  const page = critical.items.length > 0
    ? critical
    : await unwrap(api.GET("/nonconformities", { params: { query: { vehicle_id: item.vehicle.id, status: "open", limit: 1 } } }));
  const nc = page.items[0];
  if (!nc) {
    throw new UserError(`Não há não conformidade aberta para ${item.vehicle.plate}, então não foi criada a O.S. Abra o checklist do veículo para conferir.`);
  }
  return nc;
}

async function createWorkOrder(item: AttentionListItem): Promise<void> {
  const nc = await openNonconformityOf(item);
  await unwrap(
    api.POST("/nonconformities/{id}/work-order", {
      params: { path: { id: nc.id } },
      body: { title: ncWorkOrderTitle(nc, item.vehicle.plate), note: item.reason },
    }),
  );
}

type SummaryLink = { status?: AppSearch["status"]; severity?: AppSearch["severity"]; result?: AppSearch["result"]; attention?: string; period?: AppSearch["period"] };

function SummaryCard({ to, filter, label, value, suffix, hint, className }: {
  to: string; filter: SummaryLink; label: string; value: number; suffix?: string; hint: string; className?: string;
}) {
  return (
    <Link
      to={to}
      search={(previous: AppSearch) => ({ ...previous, ...filter, from: undefined, to: undefined })}
      className={`group bg-card p-5 transition-colors hover:bg-accent/40 focus-visible:outline-2 focus-visible:outline-ring ${className ?? ""}`}
    >
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div className="mt-2.5 text-3xl font-bold tabular-nums tracking-[-0.03em] text-foreground">
        {value}
        {suffix ? <span className="ml-1.5 text-sm font-medium text-muted-foreground">{suffix}</span> : null}
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground group-hover:text-foreground">{hint} →</p>
    </Link>
  );
}

export function HojePage() {
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const query = useQuery({
    queryKey: ["today", tenantId, search.unit],
    queryFn: () => unwrap(api.GET("/today", { params: { query: { unit: search.unit } } })),
  });
  const action = useMutation({
    mutationFn: async ({ item, type, reason }: { item: AttentionListItem; type: AttentionAction; reason?: string }) => {
      if (type === "create_work_order") return createWorkOrder(item);
      if (type === "block") {
        await unwrap(api.POST("/vehicles/{id}/block", { params: { path: { id: item.vehicle.id } }, body: { reason: reason ?? item.reason } }));
      }
      if (type === "unblock") {
        await unwrap(api.POST("/vehicles/{id}/unblock", { params: { path: { id: item.vehicle.id } } }));
      }
    },
    onSuccess: (_, { item, type }) => {
      const plate = item.vehicle.plate;
      notify.success(
        type === "create_work_order" ? `O.S. criada para ${plate}.` : type === "block" ? `Ativo ${plate} bloqueado.` : `Ativo ${plate} liberado.`,
      );
      invalidateBusiness(queryClient);
      if (type === "create_work_order") invalidateOrders(queryClient);
    },
    onError: (error, { type }) => {
      if (type === "create_work_order" && isNcWorkOrderConflict(error)) {
        invalidateBusiness(queryClient);
        invalidateOrders(queryClient);
        notify.warning(NC_WORK_ORDER_CONFLICT_MESSAGE);
        return;
      }
      notify.error(error, "Não foi possível concluir a ação. Tente de novo.");
    },
  });
  const acknowledge = useMutation({
    mutationFn: (alert: AlertItem) => unwrap(api.POST("/alerts/{id}/ack", { params: { path: { id: alert.id } } })),
    onSuccess: (_, alert) => {
      notify.success(`Alerta "${alert.rule_name ?? alert.subject_label ?? "sem nome"}" marcado como visto.`);
      invalidateBusiness(queryClient);
    },
    onError: (error) => notify.error(error, "Não foi possível marcar o alerta como visto."),
  });

  if (query.isPending) return <PageSkeleton cards={5} />;
  if (query.error) {
    return (
      <>
        <PageHeader title="Início" />
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </>
    );
  }
  const data: Today = query.data;
  const { summary } = data;
  const openChecklist = (item: AttentionQueueItem) => {
    const target = resolveAttentionChecklistTarget(item);
    const preserveScope = (previous: AppSearch): AppSearch => ({ tenant: previous.tenant, unit: previous.unit });
    if (target.to === "/checklists/$id") {
      void navigate({ to: "/checklists/$id", params: target.params, search: preserveScope });
      return;
    }
    void navigate({ to: "/veiculos/$id", params: target.params, search: preserveScope });
  };
  const onAction = (item: AttentionQueueItem, type: AttentionAction, reason?: string) => {
    if (type === "open_checklist") openChecklist(item);
    else action.mutate({ item, type, reason });
  };
  const pendingKey = action.isPending && action.variables ? `${action.variables.item.vehicle.id}:${action.variables.type}` : undefined;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Início"
        description="Situação da frota hoje: o que precisa da sua atenção."
        actions={
          <>
            <Button variant="outline" asChild>
              <Link to="/alertas" search={(previous: AppSearch): AppSearch => ({ ...previous, status: "triggered" })}>Ver alertas</Link>
            </Button>
            <Button asChild>
              <Link to="/checklists" search={(previous: AppSearch): AppSearch => ({ ...previous, period: "today", from: undefined, to: undefined })}>
                <ClipboardCheck aria-hidden="true" />
                Ver checklists de hoje
              </Link>
            </Button>
          </>
        }
      />

      <FreshnessWarning seconds={data.freshness_s} />

      <section aria-label="Resumo de hoje" data-tour="inicio-resumo" className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border/80 bg-border/80 xl:grid-cols-5">
        <SummaryCard to="/checklists" filter={{ period: "today" }} label="Checklists feitos hoje" value={summary.checklists_today} suffix={checklistsTodaySuffix(summary.expected)} hint="Ver checklists" />
        <SummaryCard to="/checklists" filter={{ result: "rejected", period: "today" }} label="Checklists reprovados hoje" value={summary.rejected_today} hint="Ver reprovados" />
        <SummaryCard to="/nao-conformidades" filter={{ status: "open", severity: "critical" }} label="Não conformidades críticas abertas" value={summary.critical_nc_open} hint="Ver e abrir O.S." />
        <SummaryCard to="/veiculos" filter={{ status: "blocked" }} label="Ativos bloqueados" value={summary.vehicles_blocked} hint="Ativos que não podem sair" />
        <SummaryCard to="/veiculos" filter={{ attention: "overdue" }} label="Sem checklist há mais de 48 h" value={summary.vehicles_overdue} hint="Ver ativos" className="col-span-2 xl:col-span-1" />
      </section>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card data-tour="inicio-acao" className="rounded-xl border-border/80 shadow-none">
          <CardHeader className="border-b border-border/70 py-4">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <AlertOctagon className="size-4 text-status-critical" aria-hidden="true" />
              Ativos que precisam de ação agora
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            <AttentionQueue items={data.attention} onAction={onAction} pendingKey={pendingKey} />
          </CardContent>
        </Card>

        <Card className="rounded-xl border-border/80 shadow-none">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 border-b border-border/70 py-4">
            <CardTitle className="text-sm font-semibold">Checklists recentes</CardTitle>
            <Button variant="ghost" size="sm" asChild className="h-7 text-xs font-medium">
              <Link to="/checklists" search={(previous: AppSearch) => previous}>
                Ver todos
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent className="pt-4">
            <RecentChecklists events={data.recent_checklists} onOpen={(id) => void navigate({ to: "/checklists/$id", params: { id } })} />
          </CardContent>
        </Card>
      </div>

      <Card data-tour="inicio-alertas" className="rounded-xl border-border/80 shadow-none">
        <CardHeader className="flex flex-row items-center justify-between space-y-0 border-b border-border/70 py-4">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            <BellRing className="size-4 text-primary" aria-hidden="true" />
            Alertas abertos
          </CardTitle>
          <Button variant="ghost" size="sm" asChild className="h-7 text-xs font-medium">
            <Link to="/alertas" search={(previous: AppSearch): AppSearch => ({ ...previous, status: "triggered" })}>
              Ver todos os alertas
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </Button>
        </CardHeader>
        <CardContent className="pt-4">
          {data.alerts_open.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhum alerta aberto. Tudo certo por aqui.</p>
          ) : (
            <ul className="divide-y divide-border/70">
              {data.alerts_open.map((alert) => (
                <li key={alert.id} className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 md:flex-row md:items-center">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={alert.severity} />
                      <strong className="text-sm font-semibold">{alert.rule_name ?? "Alerta"}</strong>
                    </div>
                    <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                      {formatAlertInlineSummary(alert)}
                    </p>
                    <time className="text-xs tabular-nums text-muted-foreground" dateTime={alert.triggered_at}>{formatDateTime(alert.triggered_at)}</time>
                  </div>
                  <Button size="sm" variant="outline" disabled={acknowledge.isPending} onClick={() => acknowledge.mutate(alert)}>
                    <Eye aria-hidden="true" />
                    Marcar como visto
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
