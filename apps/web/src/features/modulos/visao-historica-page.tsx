import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearch } from "@tanstack/react-router";
import { ArrowRight, CalendarRange, CheckCircle2, ClipboardCheck, History, TriangleAlert } from "lucide-react";
import {
  Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState,
  KpiTile, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  StatusBadge, Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { api } from "../../lib/api";
import { opsApi } from "../../lib/ops-api";
import {
  addCalendarDays, calendarDate, dateTimeEnd, dateTimeStart, unwrap, useBusinessContext,
  type Dashboard, type WidgetId,
} from "../shared/api";
import { routeWithSearch } from "../shared/links";
import { ErrorState, formatDateTime, FreshnessWarning, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import {
  availability, formatDecimal, formatPercent, relativeChange, rowNumber, rowText,
  widgetNumber, widgetRows,
} from "./module-utils";

const currentWidgets: WidgetId[] = ["kpi_total", "kpi_rejected", "kpi_nc_index", "kpi_days_between", "by_unit", "nc_by_type", "nc_by_period"];
const comparisonWidgets: WidgetId[] = ["kpi_total", "kpi_rejected", "kpi_nc_index", "kpi_days_between"];
const monthlyWidgets: WidgetId[] = ["kpi_total", "kpi_nc", "kpi_nc_index"];
const requiredCategories = ["Contra-golpe", "Borrachão", "Laudo de opacidade", "Proteção EVA", "Selo de vistoria", "Óleo", "Para-brisa", "Cabos de aço", "Pneus"];

interface Period { from: string; to: string }
interface MonthlyIndex extends Period { index: number; total: number; opened: number }

function assertWidgets(data: Dashboard, widgets: WidgetId[]): void {
  for (const id of widgets) {
    const result = data.results[id];
    if (!result) throw new Error(`O indicador ${id} não foi retornado pela API.`);
    if (result.error) throw new Error(result.error.detail ?? result.error.title ?? `Falha ao calcular ${id}.`);
  }
}

async function queryDashboard(period: Period, unit: string | undefined, widgets: WidgetId[]): Promise<Dashboard> {
  const data = await unwrap(api.POST("/dashboards/{id}/query", { params: { path: { id: "00000000-0000-4000-8000-000000000101" } }, body: { ...period, unit_ids: unit ? [unit] : [], widgets } }));
  assertWidgets(data, widgets);
  return data;
}

function monthPeriods(period: Period): Period[] {
  const periods: Period[] = [];
  let cursor = new Date(`${period.from.slice(0, 8)}01T00:00:00.000Z`);
  const finalMonth = period.to.slice(0, 7);
  while (cursor.toISOString().slice(0, 7) <= finalMonth) {
    const monthStart = cursor.toISOString().slice(0, 10);
    const next = new Date(cursor);
    next.setUTCMonth(next.getUTCMonth() + 1);
    const monthEnd = addCalendarDays(next.toISOString().slice(0, 10), -1);
    periods.push({ from: monthStart < period.from ? period.from : monthStart, to: monthEnd > period.to ? period.to : monthEnd });
    cursor = next;
  }
  return periods;
}

function monthLabel(date: string): string {
  return new Intl.DateTimeFormat("pt-BR", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`)).replace(".", "");
}

function categoryKey(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");
}

export function VisaoHistoricaPage() {
  const search = useSearch({ strict: false });
  const { tenantId, timeZone } = useBusinessContext();
  const [days, setDays] = useState<90 | 180>(180);
  const end = calendarDate(new Date(), timeZone);
  const period = { from: addCalendarDays(end, -(days - 1)), to: end };
  const previousPeriod = { from: addCalendarDays(period.from, -days), to: addCalendarDays(period.from, -1) };
  const query = useQuery({
    queryKey: ["visao-historica", tenantId, search.unit, period.from, period.to],
    queryFn: async () => {
      const months = monthPeriods(period);
      const [current, previous, recent, monthly] = await Promise.all([
        queryDashboard(period, search.unit, currentWidgets),
        queryDashboard(previousPeriod, search.unit, comparisonWidgets),
        unwrap(api.GET("/checklists", { params: { query: { unit_id: search.unit, from: dateTimeStart(period.from, timeZone), to: dateTimeEnd(period.to, timeZone), limit: 8 } } })),
        Promise.all(months.map(async (month): Promise<MonthlyIndex> => {
          const data = await queryDashboard(month, search.unit, monthlyWidgets);
          return { ...month, index: widgetNumber(data.results.kpi_nc_index), total: widgetNumber(data.results.kpi_total), opened: widgetNumber(data.results.kpi_nc) };
        })),
      ]);
      return { current, previous, recent: recent.items, monthly };
    },
  });
  const boardsQuery = useQuery({
    queryKey: ["visao-historica-ofensores", tenantId],
    queryFn: opsApi.listBoards,
  });

  const title = "Visão histórica";
  const description = "Disponibilidade, cadência e não conformidades da frota em perspectiva de longo prazo.";
  const rangeSelector = <div className="flex items-center gap-2"><Label htmlFor="historical-range" className="sr-only">Janela histórica</Label><Select value={String(days)} onValueChange={(value) => setDays(value === "90" ? 90 : 180)}><SelectTrigger id="historical-range" aria-label="Janela histórica" className="bg-card"><CalendarRange aria-hidden="true" /><SelectValue /></SelectTrigger><SelectContent><SelectItem value="90">Últimos 90 dias</SelectItem><SelectItem value="180">Últimos 180 dias</SelectItem></SelectContent></Select></div>;

  if (query.isPending) return <><ModuleHeader slug="visao-historica" title={title} description={description} actions={rangeSelector} /><PageSkeleton cards={4} /></>;
  if (query.error) return <><ModuleHeader slug="visao-historica" title={title} description={description} actions={rangeSelector} /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

  const { current, previous, recent, monthly } = query.data;
  const total = widgetNumber(current.results.kpi_total);
  const rejected = widgetNumber(current.results.kpi_rejected);
  const previousTotal = widgetNumber(previous.results.kpi_total);
  const currentAvailability = availability(total, rejected);
  const previousAvailability = availability(previousTotal, widgetNumber(previous.results.kpi_rejected));
  const ncIndex = widgetNumber(current.results.kpi_nc_index);
  const previousNcIndex = widgetNumber(previous.results.kpi_nc_index);
  const daysBetween = widgetNumber(current.results.kpi_days_between);
  const previousDaysBetween = widgetNumber(previous.results.kpi_days_between);
  const units = widgetRows(current.results.by_unit).map((row) => ({ row, total: rowNumber(row, "total"), rejected: rowNumber(row, "rejected") })).sort((a, b) => b.total - a.total);
  const sourceCategories = widgetRows(current.results.nc_by_type);
  const matchedCategories = new Set<number>();
  const categories = requiredCategories.map((label) => {
    const index = sourceCategories.findIndex((row) => categoryKey(rowText(row, "label", "")) === categoryKey(label));
    const match = sourceCategories[index];
    if (index >= 0 && match) {
      matchedCategories.add(index);
      return match;
    }
    return { label, opened: 0, resolved: 0, critical: 0, nc_category_id: "" };
  });
  categories.push(...sourceCategories.filter((_, index) => !matchedCategories.has(index)));
  categories.sort((a, b) => rowNumber(b, "opened") - rowNumber(a, "opened"));
  const maxMonthlyIndex = Math.max(...monthly.map((month) => month.index), 0);
  const monthlyInsight = monthly.length > 0 ? `O índice mais recente é ${formatDecimal(monthly[monthly.length - 1]?.index ?? 0, 2)} NC por vistoria; o maior da janela é ${formatDecimal(maxMonthlyIndex, 2)}.` : "Não há meses com dados na janela.";
  const offenders = [...(boardsQuery.data?.offenders ?? [])].sort((a, b) => b.breaches - a.breaches || b.mttr_hours - a.mttr_hours);
  const totalBreaches = offenders.reduce((sum, offender) => sum + offender.breaches, 0);
  const totalRecurrences = offenders.reduce((sum, offender) => sum + offender.recurrent_count, 0);
  const averageDelay = offenders.length > 0 ? offenders.reduce((sum, offender) => sum + offender.avg_delay_hours, 0) / offenders.length : 0;
  const averageMttr = offenders.length > 0 ? offenders.reduce((sum, offender) => sum + offender.mttr_hours, 0) / offenders.length : 0;
  const recurrenceIndex = totalBreaches > 0 ? Math.min(100, (totalRecurrences / totalBreaches) * 100) : 0;

  return <div>
    <ModuleHeader slug="visao-historica" title={title} description={description} actions={<><Badge variant="outline"><History aria-hidden="true" />Agregados reais</Badge>{rangeSelector}</>} />
    <FreshnessWarning seconds={current.freshness_s} />
    <p className="mb-4 text-sm text-muted-foreground">Período atual: {period.from.split("-").reverse().join("/")} a {period.to.split("-").reverse().join("/")}. Comparação com os {days} dias imediatamente anteriores.</p>
    {total === 0 ? <EmptyState icon={History} title="Sem histórico nesta janela" description="Não há vistorias aceitas no período e na unidade selecionados. Amplie a janela ou altere o filtro global." action={<Button onClick={() => setDays(180)} disabled={days === 180}>Analisar 180 dias</Button>} /> : <>
      <section aria-label="Comparativo histórico" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile label="Disponibilidade operacional" value={formatPercent(currentAvailability)} delta={relativeChange(currentAvailability, previousAvailability)} intent={currentAvailability >= 95 ? "ok" : "warn"} />
        <KpiTile label="Índice de NC" value={`${formatDecimal(ncIndex, 2)} NC/vistoria`} delta={relativeChange(ncIndex, previousNcIndex)} intent={ncIndex <= previousNcIndex ? "ok" : "warn"} href={routeWithSearch("/nao-conformidades", search, { from: period.from, to: period.to, period: undefined })} />
        <KpiTile label="Dias entre vistorias" value={`${formatDecimal(daysBetween, 1)} dias`} delta={relativeChange(daysBetween, previousDaysBetween)} intent={daysBetween <= previousDaysBetween ? "ok" : "warn"} href={routeWithSearch("/checklists", search, { from: period.from, to: period.to, period: undefined })} />
        <KpiTile label="Vistorias na janela" value={total} delta={relativeChange(total, previousTotal)} intent="neutral" href={routeWithSearch("/checklists", search, { from: period.from, to: period.to, period: undefined })} />
      </section>
      <p className="mt-3 text-xs leading-5 text-muted-foreground">Disponibilidade operacional é o percentual de vistorias sem reprovação no período; não representa telemetria de pátio. A comparação anterior usa a mesma fórmula e duração.</p>

      <div className="mt-6 grid items-start gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Evolução mensal do índice de NC</CardTitle><CardDescription>NCs abertas divididas pelas vistorias aceitas em cada mês. Clique em um mês para investigar.</CardDescription></CardHeader>
          <CardContent>
            <p className="mb-4 text-sm text-muted-foreground">{monthlyInsight}</p>
            {monthly.every((month) => month.total === 0) ? <EmptyState title="Sem evolução mensal" description="Não há volume suficiente para calcular o índice nestes meses." /> : <Table><TableHeader><TableRow><TableHead>Mês</TableHead><TableHead>Índice de NC</TableHead><TableHead>NCs</TableHead><TableHead>Vistorias</TableHead><TableHead><span className="sr-only">Drill-down</span></TableHead></TableRow></TableHeader><TableBody>{monthly.map((month) => <TableRow key={month.from}><TableCell className="font-medium capitalize">{monthLabel(month.from)}</TableCell><TableCell><div className="flex min-w-36 items-center gap-2"><div className="h-2 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true"><div className="h-full rounded-full bg-primary" style={{ width: `${maxMonthlyIndex > 0 ? (month.index / maxMonthlyIndex) * 100 : 0}%` }} /></div><span className="font-mono text-xs tabular-nums">{formatDecimal(month.index, 2)}</span></div></TableCell><TableCell className="font-mono tabular-nums">{month.opened}</TableCell><TableCell className="font-mono tabular-nums">{month.total}</TableCell><TableCell><Button size="sm" variant="ghost" asChild><a href={routeWithSearch("/nao-conformidades", search, { from: month.from, to: month.to, period: undefined })} aria-label={`Investigar NCs de ${monthLabel(month.from)}`}>Abrir<ArrowRight aria-hidden="true" /></a></Button></TableCell></TableRow>)}</TableBody></Table>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Ranking histórico por unidade</CardTitle><CardDescription>Volume e disponibilidade operacional calculados pelo widget by_unit.</CardDescription></CardHeader>
          <CardContent>{units.length === 0 ? <EmptyState title="Sem unidades ranqueadas" description="O recorte não possui vistorias agregadas por unidade." /> : <Table><TableHeader><TableRow><TableHead>Posição</TableHead><TableHead>Unidade</TableHead><TableHead>Vistorias</TableHead><TableHead>Reprovadas</TableHead><TableHead>Disponibilidade</TableHead></TableRow></TableHeader><TableBody>{units.map(({ row, total: unitTotal, rejected: unitRejected }, index) => <TableRow key={rowText(row, "unit_id", String(index))}><TableCell className="font-mono text-muted-foreground">{index + 1}º</TableCell><TableCell><a href={routeWithSearch("/checklists", search, { unit_id: rowText(row, "unit_id", ""), from: period.from, to: period.to, period: undefined })} className="font-medium hover:underline">{rowText(row, "unit_name", "Unidade não identificada")}</a></TableCell><TableCell className="font-mono tabular-nums">{unitTotal}</TableCell><TableCell className="font-mono tabular-nums">{unitRejected}</TableCell><TableCell><Badge variant={availability(unitTotal, unitRejected) >= 95 ? "secondary" : "destructive"}>{formatPercent(availability(unitTotal, unitRejected))}</Badge></TableCell></TableRow>)}</TableBody></Table>}</CardContent>
        </Card>
      </div>

      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><TriangleAlert className="size-5" aria-hidden="true" />Ranking por categoria de avaria</CardTitle><CardDescription>Ocorrências do widget nc_by_type, incluindo as categorias críticas da frota mesmo quando estão zeradas.</CardDescription></CardHeader>
          <CardContent>{categories.every((row) => rowNumber(row, "opened") === 0) ? <EmptyState icon={CheckCircle2} title="Nenhuma avaria na janela" description="As categorias acompanhadas não registraram NCs no período." action={<Button variant="outline" asChild><Link to="/nao-conformidades">Abrir central de NCs</Link></Button>} /> : <Table><TableHeader><TableRow><TableHead>Categoria</TableHead><TableHead>Abertas</TableHead><TableHead>Resolvidas</TableHead><TableHead>Críticas</TableHead><TableHead><span className="sr-only">Drill-down</span></TableHead></TableRow></TableHeader><TableBody>{categories.map((row, index) => {
            const categoryId = rowText(row, "nc_category_id", "");
            const href = routeWithSearch("/nao-conformidades", search, { nc_category_id: categoryId || undefined, from: period.from, to: period.to, period: undefined });
            return <TableRow key={`${rowText(row, "label")}-${index}`}><TableCell className="font-medium">{rowText(row, "label", "Sem categoria")}</TableCell><TableCell className="font-mono tabular-nums">{rowNumber(row, "opened")}</TableCell><TableCell className="font-mono tabular-nums">{rowNumber(row, "resolved")}</TableCell><TableCell className="font-mono tabular-nums">{rowNumber(row, "critical")}</TableCell><TableCell><Button variant="ghost" size="sm" asChild><a href={href} aria-label={`Investigar ${rowText(row, "label", "categoria")}`}>Ver NCs<ArrowRight aria-hidden="true" /></a></Button></TableCell></TableRow>;
          })}</TableBody></Table>}</CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><ClipboardCheck className="size-5" aria-hidden="true" />Vistorias mais recentes</CardTitle><CardDescription>Registros reais do recorte para abrir a evidência completa.</CardDescription></CardHeader>
          <CardContent>{recent.length === 0 ? <EmptyState title="Nenhuma vistoria recente" description="Não há registros para exibir neste recorte." action={<Button variant="outline" asChild><Link to="/checklists">Abrir vistorias</Link></Button>} /> : <ul className="divide-y">{recent.map((item) => <li key={item.id}><Link to="/checklists/$id" params={{ id: item.id }} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0 hover:bg-accent/40 focus-visible:outline-2 focus-visible:outline-ring"><div><div className="flex flex-wrap items-center gap-2"><strong className="font-mono text-sm">{item.vehicle_plate ?? "Veículo não identificado"}</strong><StatusBadge status={item.result} /></div><p className="mt-1 text-xs text-muted-foreground">{item.unit_name ?? "Unidade não identificada"} · {formatDateTime(item.completed_at)}</p></div><ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /></Link></li>)}</ul>}</CardContent>
        </Card>
      </div>
    </>}

    <Card className="mt-6">
      <CardHeader><CardTitle className="flex items-center gap-2"><TriangleAlert className="size-5" aria-hidden="true" />Matriz Histórica de Ofensores de SLA &amp; MTTR por Categoria/Ativo</CardTitle><CardDescription>Consolidação do motor operacional por ativo e categoria, com violações, atraso médio, tempo médio de reparo e reincidência.</CardDescription></CardHeader>
      <CardContent>
        {boardsQuery.isPending ? <div className="rounded-lg border p-6 text-sm text-muted-foreground" role="status">Carregando a matriz histórica de ofensores...</div> : null}
        {boardsQuery.error ? <EmptyState title="Não foi possível carregar os ofensores" description={boardsQuery.error.message} action={<Button onClick={() => void boardsQuery.refetch()}>Tentar novamente</Button>} /> : null}
        {!boardsQuery.isPending && !boardsQuery.error && offenders.length === 0 ? <EmptyState icon={CheckCircle2} title="Nenhum ofensor histórico" description="O motor operacional não retornou violações de SLA ou recorrências para a matriz." /> : null}
        {offenders.length > 0 ? <>
          <dl className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-lg border p-3"><dt className="text-xs text-muted-foreground">Violações de SLA</dt><dd className="mt-1 font-mono text-xl font-semibold tabular-nums">{totalBreaches}</dd></div>
            <div className="rounded-lg border p-3"><dt className="text-xs text-muted-foreground">Atraso médio</dt><dd className="mt-1 font-mono text-xl font-semibold tabular-nums">{formatDecimal(averageDelay, 1)} h</dd></div>
            <div className="rounded-lg border p-3"><dt className="text-xs text-muted-foreground">MTTR médio</dt><dd className="mt-1 font-mono text-xl font-semibold tabular-nums">{formatDecimal(averageMttr, 1)} h</dd></div>
            <div className="rounded-lg border p-3"><dt className="text-xs text-muted-foreground">Índice de reincidência</dt><dd className="mt-1 font-mono text-xl font-semibold tabular-nums">{formatPercent(recurrenceIndex)}</dd></div>
          </dl>
          <Table><TableHeader><TableRow><TableHead>Ativo</TableHead><TableHead>Categoria</TableHead><TableHead>Unidade</TableHead><TableHead>Violações de SLA</TableHead><TableHead>Atraso médio em horas</TableHead><TableHead>MTTR em horas</TableHead><TableHead>Índice de reincidência</TableHead></TableRow></TableHeader><TableBody>{offenders.map((offender) => {
            const offenderRecurrence = offender.breaches > 0 ? Math.min(100, (offender.recurrent_count / offender.breaches) * 100) : 0;
            return <TableRow key={`${offender.subject_id}-${offender.category}`}><TableCell className="font-medium">{offender.subject_label}</TableCell><TableCell><Badge variant="outline">{offender.category}</Badge></TableCell><TableCell>{offender.unit_name}</TableCell><TableCell><Badge variant={offender.breaches > 0 ? "destructive" : "secondary"}>{offender.breaches}</Badge></TableCell><TableCell className="font-mono tabular-nums">{formatDecimal(offender.avg_delay_hours, 1)} h</TableCell><TableCell className="font-mono tabular-nums">{formatDecimal(offender.mttr_hours, 1)} h</TableCell><TableCell><span className="font-mono font-medium tabular-nums">{formatPercent(offenderRecurrence)}</span><span className="block text-xs text-muted-foreground">{offender.recurrent_count} recorrência(s)</span></TableCell></TableRow>;
          })}</TableBody></Table>
          <p className="mt-3 text-xs text-muted-foreground">O índice de reincidência relaciona as recorrências às violações de SLA de cada ativo, limitado a 100%. Atraso e MTTR são exibidos em horas.</p>
        </> : null}
      </CardContent>
    </Card>
  </div>;
}
