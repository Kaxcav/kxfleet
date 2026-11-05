import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearch } from "@tanstack/react-router";
import { AlertOctagon, BellRing, CheckCircle2, ClipboardCheck, Unlock, Wrench } from "lucide-react";
import { toast } from "sonner";
import {
  Alert, AlertDescription, AlertTitle, Badge, Button, Card, CardContent, CardDescription,
  CardHeader, CardTitle, EmptyState, KpiTile, Progress, StatusBadge,
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { api } from "../../lib/api";
import { bootstrapQueryOptions } from "../../lib/auth";
import {
  calendarDate, dateTimeEnd, dateTimeStart, invalidateBusiness, unwrap,
  useBusinessContext, type Nonconformity,
} from "../shared/api";
import { routeWithSearch } from "../shared/links";
import { ErrorState, formatDateTime, FreshnessWarning, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { formatPercent } from "./module-utils";

type NcAction = "work_order" | "resolved";

export function GestaoDiariaPage() {
  const search = useSearch({ strict: false });
  const queryClient = useQueryClient();
  const { tenantId, timeZone } = useBusinessContext();
  const bootstrapQuery = useQuery(bootstrapQueryOptions(search.tenant));
  const today = calendarDate(new Date(), timeZone);
  const query = useQuery({
    queryKey: ["gestao-diaria", tenantId, search.unit, today],
    queryFn: async () => {
      const period = { from: dateTimeStart(today, timeZone), to: dateTimeEnd(today, timeZone) };
      const [summary, opened, inProgress, alerts] = await Promise.all([
        unwrap(api.GET("/today", { params: { query: { unit: search.unit } } })),
        unwrap(api.GET("/nonconformities", { params: { query: { ...period, unit_id: search.unit, status: "open", limit: 100 } } })),
        unwrap(api.GET("/nonconformities", { params: { query: { ...period, unit_id: search.unit, status: "in_progress", limit: 100 } } })),
        unwrap(api.GET("/alerts", { params: { query: { unit_id: search.unit, status: "triggered", limit: 50 } } })),
      ]);
      return { summary, opened, inProgress, alerts };
    },
  });
  const ncAction = useMutation({
    mutationFn: async ({ nc, action }: { nc: Nonconformity; action: NcAction }) => {
      if (action === "work_order") {
        await unwrap(api.POST("/nonconformities/{id}/work-order", { params: { path: { id: nc.id } }, body: { title: `Correção de ${nc.item_code.replaceAll("_", " ")} — ${nc.vehicle_plate ?? nc.vehicle_id}`, note: "OS aberta pelo quadro de Gestão Diária." } }));
      } else {
        await unwrap(api.PATCH("/nonconformities/{id}", { params: { path: { id: nc.id } }, body: { status: "resolved", note: "NC resolvida pelo quadro de Gestão Diária." } }));
      }
    },
    onSuccess: (_, variables) => {
      toast.success(variables.action === "work_order" ? "Ordem de serviço criada e NC movida para andamento." : "Não conformidade resolvida.");
      invalidateBusiness(queryClient);
    },
    onError: (error) => toast.error(error.message),
  });
  const unblock = useMutation({
    mutationFn: (vehicleId: string) => unwrap(api.POST("/vehicles/{id}/unblock", { params: { path: { id: vehicleId } } })),
    onSuccess: () => { toast.success("Veículo desbloqueado e liberado para a operação."); invalidateBusiness(queryClient); },
    onError: (error) => toast.error(error.message),
  });

  if (query.isPending) return <><ModuleHeader slug="gestao-diaria" title="Gestão diária" description="Turno, desvios e liberação de frota em uma única fila operacional." /><PageSkeleton cards={4} /></>;
  if (query.error) return <><ModuleHeader slug="gestao-diaria" title="Gestão diária" description="Turno, desvios e liberação de frota em uma única fila operacional." /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

  const { summary, opened, inProgress, alerts } = query.data;
  const data = summary;
  const ncs = [...opened.items, ...inProgress.items].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const blocked = data.attention.filter((item) => item.vehicle.status === "blocked");
  const cadence = data.summary.expected > 0 ? Math.min(100, (data.summary.checklists_today / data.summary.expected) * 100) : 0;
  const rejectionRate = data.summary.checklists_today > 0 ? (data.summary.rejected_today / data.summary.checklists_today) * 100 : 0;
  const units = (bootstrapQuery.data?.units ?? []).filter((unit) => !search.unit || unit.id === search.unit);

  return <div>
    <ModuleHeader slug="gestao-diaria" title="Gestão diária" description={`Quadro operacional de ${today.split("-").reverse().join("/")}, atualizado ${formatDateTime(data.generated_at)}.`} actions={<Badge variant="outline"><ClipboardCheck aria-hidden="true" />Dados ao vivo</Badge>} />
    <FreshnessWarning seconds={data.freshness_s} />
    <section aria-label="Resumo do turno" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTile label="Cadência do turno" value={formatPercent(cadence)} intent={cadence >= 90 ? "ok" : "warn"} href={routeWithSearch("/checklists", search, { period: "today", from: undefined, to: undefined })} />
      <KpiTile label="NCs abertas hoje" value={opened.items.length} intent={opened.items.length > 0 ? "fail" : "ok"} href={routeWithSearch("/nao-conformidades", search, { status: "open", period: "today", from: undefined, to: undefined })} />
      <KpiTile label="OS em andamento" value={inProgress.items.length} intent={inProgress.items.length > 0 ? "warn" : "ok"} href={routeWithSearch("/nao-conformidades", search, { status: "in_progress", period: "today", from: undefined, to: undefined })} />
      <KpiTile label="Reprovação no dia" value={formatPercent(rejectionRate)} intent={rejectionRate > 5 ? "fail" : "ok"} href={routeWithSearch("/checklists", search, { result: "rejected", period: "today", from: undefined, to: undefined })} />
    </section>

    <div className="mt-6 grid items-start gap-6 xl:grid-cols-[1.5fr_1fr]">
      <Card>
        <CardHeader><CardTitle>Quadro do turno por unidade</CardTitle><CardDescription>Vistorias recentes, desvios do dia e alertas acionáveis por unidade.</CardDescription></CardHeader>
        <CardContent>{units.length === 0 ? <EmptyState title="Nenhuma unidade no recorte" description="Selecione outra unidade no filtro global para montar o quadro do turno." /> : <Table><TableHeader><TableRow><TableHead>Unidade</TableHead><TableHead>Vistorias recentes</TableHead><TableHead>NCs abertas</TableHead><TableHead>OS em andamento</TableHead><TableHead>Alertas</TableHead></TableRow></TableHeader><TableBody>{units.map((unit) => {
          const recent = data.recent_checklists.filter((item) => item.unit_name === unit.name).length;
          const openCount = opened.items.filter((item) => item.unit_id === unit.id).length;
          const progressCount = inProgress.items.filter((item) => item.unit_id === unit.id).length;
          const alertCount = alerts.items.filter((item) => item.unit_id === unit.id).length;
          return <TableRow key={unit.id}><TableCell><Link to="/modulos/gestao-diaria" search={(previous) => ({ ...previous, unit: unit.id })} className="font-medium hover:underline">{unit.name}</Link><span className="block text-xs text-muted-foreground">{unit.code}</span></TableCell><TableCell className="font-mono tabular-nums">{recent}</TableCell><TableCell className="font-mono tabular-nums">{openCount}</TableCell><TableCell className="font-mono tabular-nums">{progressCount}</TableCell><TableCell>{alertCount > 0 ? <Badge variant="destructive">{alertCount}</Badge> : <Badge variant="secondary">Sem alertas</Badge>}</TableCell></TableRow>;
        })}</TableBody></Table>}</CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Metas de cadência do turno</CardTitle><CardDescription>Acompanhamento da cadência configurada para a frota ativa.</CardDescription></CardHeader>
        <CardContent className="space-y-5">
          <div><div className="mb-2 flex items-center justify-between gap-3 text-sm"><span>Vistorias realizadas</span><strong className="font-mono tabular-nums">{data.summary.checklists_today} de {data.summary.expected}</strong></div><Progress value={cadence} aria-label={`Cadência realizada: ${formatPercent(cadence)}`} /></div>
          <dl className="grid grid-cols-2 gap-4 text-sm"><div><dt className="text-muted-foreground">Meta de cadência</dt><dd className="mt-1 font-medium">100% dos previstos</dd></div><div><dt className="text-muted-foreground">Restantes no turno</dt><dd className="mt-1 font-mono tabular-nums">{Math.max(0, data.summary.expected - data.summary.checklists_today)}</dd></div><div><dt className="text-muted-foreground">Fora da cadência</dt><dd className="mt-1 font-mono text-status-warn tabular-nums">{data.summary.vehicles_overdue}</dd></div><div><dt className="text-muted-foreground">NCs críticas abertas</dt><dd className="mt-1 font-mono text-status-fail tabular-nums">{data.summary.critical_nc_open}</dd></div></dl>
        </CardContent>
      </Card>
    </div>

    <div className="mt-6 grid items-start gap-6 xl:grid-cols-[1.5fr_1fr]">
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><Wrench className="size-5" aria-hidden="true" />Fila de NCs e ordens de serviço</CardTitle><CardDescription>Ocorrências abertas no dia, com criação de OS e resolução sem sair do quadro.</CardDescription></CardHeader>
        <CardContent>{ncs.length === 0 ? <EmptyState icon={CheckCircle2} title="Nenhuma NC aberta hoje" description="A fila está limpa neste recorte. Consulte as vistorias para confirmar a cadência do turno." action={<Button variant="outline" asChild><Link to="/checklists" search={{ period: "today" }}>Ver vistorias de hoje</Link></Button>} /> : <ul className="divide-y">{ncs.map((nc) => <li key={nc.id} className="py-4 first:pt-0 last:pb-0"><div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><strong className="font-mono tabular-nums">{nc.vehicle_plate ?? nc.vehicle_id}</strong><StatusBadge status={nc.severity} /><StatusBadge status={nc.status} /></div><Link to="/checklists/$id" params={{ id: nc.checklist_id }} className="mt-2 inline-block font-medium hover:underline">{nc.item_code.replaceAll("_", " ")}</Link><p className="mt-1 text-sm text-muted-foreground">{nc.unit_name ?? "Unidade não identificada"} · {nc.nc_category_code ?? "Sem categoria"} · {formatDateTime(nc.created_at)}</p></div><div className="flex shrink-0 flex-wrap gap-2">{nc.status === "open" ? <Button size="sm" disabled={ncAction.isPending} onClick={() => ncAction.mutate({ nc, action: "work_order" })}><Wrench aria-hidden="true" />Criar OS</Button> : null}<Button size="sm" variant="outline" disabled={ncAction.isPending} onClick={() => ncAction.mutate({ nc, action: "resolved" })}><CheckCircle2 aria-hidden="true" />Resolver NC</Button></div></div></li>)}</ul>}</CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><AlertOctagon className="size-5 text-status-critical" aria-hidden="true" />Bloqueados no pátio</CardTitle><CardDescription>{data.summary.vehicles_blocked} veículo(s) bloqueado(s) no recorte.</CardDescription></CardHeader>
        <CardContent>{blocked.length === 0 ? <EmptyState icon={CheckCircle2} title="Pátio sem bloqueios" description="Nenhum veículo bloqueado exige liberação neste momento." action={<Button variant="outline" asChild><Link to="/veiculos" search={{ status: "active" }}>Ver frota ativa</Link></Button>} /> : <ul className="space-y-4">{blocked.map((item) => <li key={item.vehicle.id} className="rounded-lg border p-3"><div className="flex items-center justify-between gap-2"><Link to="/veiculos/$id" params={{ id: item.vehicle.id }} className="font-mono font-semibold hover:underline">{item.vehicle.plate}</Link><StatusBadge status="blocked" /></div><p className="my-3 text-sm text-muted-foreground">{item.reason}</p><Button size="sm" variant="outline" className="w-full" disabled={unblock.isPending} onClick={() => unblock.mutate(item.vehicle.id)}><Unlock aria-hidden="true" />Desbloquear veículo</Button></li>)}</ul>}</CardContent>
      </Card>
    </div>

    <Card className="mt-6">
      <CardHeader><CardTitle className="flex items-center gap-2"><BellRing className="size-5" aria-hidden="true" />Alertas que afetam o turno</CardTitle><CardDescription>Eventos disparados e ainda não reconhecidos.</CardDescription></CardHeader>
      <CardContent>{alerts.items.length === 0 ? <EmptyState title="Nenhum alerta pendente" description="As regras operacionais não possuem alertas aguardando tratativa." action={<Button variant="outline" asChild><Link to="/alertas">Abrir central de alertas</Link></Button>} /> : <ul className="divide-y">{alerts.items.slice(0, 8).map((alert) => <li key={alert.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"><div><div className="flex flex-wrap items-center gap-2"><StatusBadge status={alert.severity} /><strong className="text-sm">{alert.rule_name ?? "Alerta operacional"}</strong></div><p className="mt-1 text-sm text-muted-foreground">{alert.subject_label ?? alert.subject_id} · observado {alert.explanation.observed ?? "—"} · referência {alert.explanation.baseline ?? "—"}</p></div><Button size="sm" variant="ghost" asChild><Link to="/alertas" search={{ status: "triggered" }}>Tratar alerta</Link></Button></li>)}</ul>}</CardContent>
    </Card>
    {ncAction.error || unblock.error ? <Alert variant="destructive" className="mt-4"><AlertTitle>Ação não concluída</AlertTitle><AlertDescription>{(ncAction.error ?? unblock.error)?.message}</AlertDescription></Alert> : null}
  </div>;
}
