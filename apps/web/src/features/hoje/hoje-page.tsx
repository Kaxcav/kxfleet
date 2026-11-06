import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { AlertOctagon, ArrowRight, BellRing, CheckCircle2, Lock, Network, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  AttentionList,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  LiveFeed,
  StatusBadge,
  type AttentionAction,
  type AttentionListItem,
} from "ui";
import { api } from "../../lib/api";
import { ExecutiveDemoCarousel } from "../apresentacao/executive-carousel";
import { invalidateBusiness, unwrap, useBusinessContext, type AlertItem, type Today } from "../shared/api";
import { routeWithSearch } from "../shared/links";
import { ErrorState, formatDateTime, FreshnessWarning, PageHeader, PageSkeleton } from "../shared/states";

async function createWorkOrder(item: AttentionListItem): Promise<void> {
  const critical = await unwrap(
    api.GET("/nonconformities", {
      params: { query: { vehicle_id: item.vehicle.id, status: "open", severity: "critical", limit: 1 } },
    })
  );
  const page =
    critical.items.length > 0
      ? critical
      : await unwrap(
          api.GET("/nonconformities", {
            params: { query: { vehicle_id: item.vehicle.id, status: "open", limit: 1 } },
          })
        );
  const nc = page.items[0];
  if (!nc) {
    throw new Error(`Nenhuma NC aberta encontrada para ${item.vehicle.plate}. Abra a vistoria para revisar o conjunto.`);
  }
  await unwrap(
    api.POST("/nonconformities/{id}/work-order", {
      params: { path: { id: nc.id } },
      body: {
        title: `Correção técnica de ${nc.item_code.replaceAll("_", " ")} · ${item.vehicle.plate}`,
        note: item.reason,
      },
    })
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
    mutationFn: async ({ item, type }: { item: AttentionListItem; type: AttentionAction }) => {
      if (type === "create_work_order") return createWorkOrder(item);
      if (type === "block") {
        await unwrap(
          api.POST("/vehicles/{id}/block", {
            params: { path: { id: item.vehicle.id } },
            body: { reason: item.reason },
          })
        );
      }
      if (type === "unblock") {
        await unwrap(api.POST("/vehicles/{id}/unblock", { params: { path: { id: item.vehicle.id } } }));
      }
    },
    onSuccess: (_, variables) => {
      toast.success(
        variables.type === "create_work_order"
          ? "Ordem de serviço criada na oficina SADA."
          : variables.type === "block"
            ? "Conjunto cegonheiro bloqueado na portaria."
            : "Conjunto cegonheiro liberado para viagem."
      );
      invalidateBusiness(queryClient);
    },
    onError: (error) => toast.error(error.message),
  });
  const acknowledge = useMutation({
    mutationFn: (alert: AlertItem) => unwrap(api.POST("/alerts/{id}/ack", { params: { path: { id: alert.id } } })),
    onSuccess: () => {
      toast.success("Alerta operacional reconhecido.");
      invalidateBusiness(queryClient);
    },
    onError: (error) => toast.error(error.message),
  });

  if (query.isPending) return <PageSkeleton cards={5} />;
  if (query.error) {
    return (
      <>
        <PageHeader title="Central de Operações SADA" />
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </>
    );
  }
  const data: Today = query.data;
  const { summary } = data;
  const openChecklist = (item: AttentionListItem) =>
    void navigate({
      to: "/checklists",
      search: (previous) => ({
        ...previous,
        vehicle_id: item.vehicle.id,
        result: undefined,
        period: "today",
        from: undefined,
        to: undefined,
      }),
    });
  const onAction = (item: AttentionListItem, type: AttentionAction) => {
    if (type === "open_checklist") openChecklist(item);
    else action.mutate({ item, type });
  };
  const pendingKey =
    action.isPending && action.variables ? `${action.variables.item.vehicle.id}:${action.variables.type}` : undefined;

  return (
    <div className="space-y-6">
      {!search.tour && <ExecutiveDemoCarousel compact initialStep={1} />}

      <div className="flex flex-col justify-between gap-3 border-b border-border pb-4 md:flex-row md:items-end">
        <div>
          <div className="flex items-center gap-2 font-mono text-[11px] font-semibold text-primary">
            <span>SADA TRANSPORTES E LOGÍSTICA S.A.</span>
            <span>·</span>
            <span>TELEMETRIA DE PÁTIOS & FROTA CEGONHEIRA</span>
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
            Comando Diário de Operação
          </h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Monitoramento em tempo real de vistorias pré-viagem, bloqueios de rampa, desvios críticos e conformidade LGPD.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" asChild className="h-8 text-xs">
            <Link to="/orquestrador">
              <Network className="size-3.5 text-primary" />
              Fluxo DAG de Checklists
            </Link>
          </Button>
          <Button size="sm" variant="outline" asChild className="h-8 text-xs">
            <Link to="/configuracoes/auditoria">
              <Lock className="size-3.5 text-primary" />
              Cofre LGPD & Testes DLP
            </Link>
          </Button>
          <Button size="sm" asChild className="h-8 text-xs font-semibold">
            <Link to="/checklists">
              <CheckCircle2 className="size-3.5" />
              Executar Vistoria Técnica
            </Link>
          </Button>
        </div>
      </div>

      <FreshnessWarning seconds={data.freshness_s} />

      {/* 1px Architectural Hairline Telemetry Matrix (Anti-Slop Precision Grid) */}
      <section
        aria-label="Indicadores de hoje"
        className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-border bg-border xl:grid-cols-5"
      >
        <a
          href={routeWithSearch("/checklists", search, { period: "today", from: undefined, to: undefined })}
          className="group bg-card p-4 transition-colors hover:bg-accent/40"
        >
          <div className="flex items-center justify-between font-mono text-[11px] text-muted-foreground">
            <span>VISTORIAS NO TURNO</span>
            <span className="text-primary">META DIÁRIA</span>
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums tracking-tight text-foreground">
            {summary.checklists_today}
            <span className="text-base font-normal text-muted-foreground">/{summary.expected}</span>
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground group-hover:text-foreground">
            Conjuntos inspecionados nos polos SADA →
          </p>
        </a>

        <a
          href={routeWithSearch("/checklists", search, { result: "rejected", period: "today", from: undefined, to: undefined })}
          className="group bg-card p-4 transition-colors hover:bg-accent/40"
        >
          <div className="flex items-center justify-between font-mono text-[11px] text-muted-foreground">
            <span>LAUDOS REPROVADOS</span>
            <span className={summary.rejected_today > 0 ? "text-destructive font-semibold" : "text-primary"}>
              {summary.rejected_today > 0 ? "ATENÇÃO" : "NOMINAL"}
            </span>
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums tracking-tight text-foreground">
            {summary.rejected_today}
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground group-hover:text-foreground">
            Retidos em triagem técnica de pátio →
          </p>
        </a>

        <a
          href={routeWithSearch("/nao-conformidades", search, { status: "open", severity: "critical" })}
          className="group bg-card p-4 transition-colors hover:bg-accent/40"
        >
          <div className="flex items-center justify-between font-mono text-[11px] text-muted-foreground">
            <span>NC CRÍTICAS ABERTAS</span>
            <span className={summary.critical_nc_open > 0 ? "text-destructive font-semibold" : "text-primary"}>
              SLA OFICINA
            </span>
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums tracking-tight text-foreground">
            {summary.critical_nc_open}
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground group-hover:text-foreground">
            Avarias severas exigindo O.S. imediata →
          </p>
        </a>

        <a
          href={routeWithSearch("/veiculos", search, { status: "blocked" })}
          className="group bg-card p-4 transition-colors hover:bg-accent/40"
        >
          <div className="flex items-center justify-between font-mono text-[11px] text-muted-foreground">
            <span>FROTA BLOQUEADA</span>
            <span className="text-amber-600 dark:text-amber-400 font-semibold">TRAVA PORTARIA</span>
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums tracking-tight text-foreground">
            {summary.vehicles_blocked}
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground group-hover:text-foreground">
            Impedidos de saída no portão fiscal →
          </p>
        </a>

        <a
          href={routeWithSearch("/veiculos", search, { attention: "overdue" })}
          className="group col-span-2 bg-card p-4 transition-colors hover:bg-accent/40 xl:col-span-1"
        >
          <div className="flex items-center justify-between font-mono text-[11px] text-muted-foreground">
            <span>PENDENTES DE INSPEÇÃO</span>
            <span className="text-muted-foreground">&gt; 48H</span>
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums tracking-tight text-foreground">
            {summary.vehicles_overdue}
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground group-hover:text-foreground">
            Cegonheiras aguardando checklist pré-viagem →
          </p>
        </a>
      </section>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card className="border-border shadow-none">
          <CardHeader className="border-b border-border py-3.5">
            <CardTitle className="flex items-center justify-between text-sm font-semibold">
              <span className="flex items-center gap-2">
                <AlertOctagon className="size-4 text-status-critical" aria-hidden="true" />
                Fila de Intervenção Imediata (Pátio & Oficina)
              </span>
              <span className="font-mono text-[11px] font-normal text-muted-foreground">
                PRIORIDADE CRÍTICA
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            <AttentionList items={data.attention} onAction={onAction} pendingKey={pendingKey} />
          </CardContent>
        </Card>

        <Card className="border-border shadow-none">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 border-b border-border py-3.5">
            <CardTitle className="text-sm font-semibold">
              Telemetria de Vistorias Recentes
            </CardTitle>
            <Button variant="ghost" size="sm" asChild className="h-7 text-xs">
              <a href={routeWithSearch("/checklists", search)}>
                Abrir grade completa
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </a>
            </Button>
          </CardHeader>
          <CardContent className="pt-4">
            <LiveFeed
              events={data.recent_checklists}
              onOpen={(id) => void navigate({ to: "/checklists/$id", params: { id } })}
            />
          </CardContent>
        </Card>
      </div>

      <Card className="border-border shadow-none">
        <CardHeader className="flex flex-row items-center justify-between space-y-0 border-b border-border py-3.5">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            <BellRing className="size-4 text-primary" aria-hidden="true" />
            Alertas de Anomalia & Regras Operacionais SADA
          </CardTitle>
          <Button variant="ghost" size="sm" asChild className="h-7 text-xs">
            <a href={routeWithSearch("/alertas", search, { status: "triggered" })}>
              Gerenciar regras
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </a>
          </Button>
        </CardHeader>
        <CardContent className="pt-4">
          {data.alerts_open.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Nenhum desvio estatístico ativo. Todos os polos SADA operam dentro dos limites de SLA.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {data.alerts_open.map((alert) => (
                <li
                  key={alert.id}
                  className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 md:flex-row md:items-center"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={alert.severity} />
                      <strong className="text-xs font-semibold">
                        {alert.rule_name ?? "Alerta operacional SADA"}
                      </strong>
                    </div>
                    <p className="mt-1 font-mono text-xs text-muted-foreground">
                      {alert.subject_label ?? alert.subject_id} · observado{" "}
                      {alert.explanation.observed ?? "0"} · baseline{" "}
                      {alert.explanation.baseline ?? "0"}
                    </p>
                    <time className="font-mono text-[11px] text-muted-foreground" dateTime={alert.triggered_at}>
                      {formatDateTime(alert.triggered_at)}
                    </time>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    disabled={acknowledge.isPending}
                    onClick={() => acknowledge.mutate(alert)}
                  >
                    <ShieldCheck className="size-3.5 text-primary" />
                    Reconhecer desvio
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {action.error ? (
        <Alert variant="destructive" className="mt-4">
          <AlertTitle>Ação não concluída</AlertTitle>
          <AlertDescription>{action.error.message}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}
