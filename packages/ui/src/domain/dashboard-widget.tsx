import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import { ArrowUpRight, ChartNoAxesColumn, RefreshCw } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "../components/ui/alert";
import { Button } from "../components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "../components/ui/chart";
import { EmptyState } from "./empty-state";

export type DashboardWidgetType = "kpi" | "bar" | "hbar" | "line" | "area" | "table";
export interface DashboardRow { label: string; value: number; secondary?: number; [key: string]: string | number | undefined }
export interface DashboardWidgetData { value?: number; rows: DashboardRow[]; valueLabel?: string }
interface DashboardWidgetProps {
  title: string;
  type: DashboardWidgetType;
  data?: DashboardWidgetData;
  error?: string;
  onDrill(row?: DashboardRow): void;
  onRetry?(): void;
  className?: string;
}

const chartConfig = { value: { label: "Quantidade", color: "var(--chart-1)" }, secondary: { label: "Comparativo", color: "var(--chart-2)" } } satisfies ChartConfig;
const formatter = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });

function asDashboardRow(value: unknown): DashboardRow | undefined {
  if (typeof value !== "object" || value === null || !("label" in value) || !("value" in value)) return undefined;
  const row = value as Record<string, unknown>;
  return typeof row.label === "string" && typeof row.value === "number" ? row as DashboardRow : undefined;
}

export function chartRowFromClick(state: unknown, rows: DashboardRow[]): DashboardRow | undefined {
  const direct = asDashboardRow(state);
  if (direct) return direct;
  if (typeof state === "object" && state !== null) {
    if ("payload" in state) {
      const nested = asDashboardRow(state.payload);
      if (nested) return nested;
    }
    if ("activePayload" in state) {
      const active = state.activePayload;
      if (Array.isArray(active)) {
        for (const entry of active) {
          if (typeof entry !== "object" || entry === null || !("payload" in entry)) continue;
          const nested = asDashboardRow(entry.payload);
          if (nested) return nested;
        }
      }
    }
  }
  return rows[0];
}

function WidgetTable({ rows, onDrill }: { rows: DashboardRow[]; onDrill(row: DashboardRow): void }) {
  return <div className="max-h-64 overflow-auto"><table className="w-full text-xs"><thead><tr><th className="p-2 text-left">Categoria</th><th className="p-2 text-right">Valor</th>{rows.some((row) => row.secondary !== undefined) ? <th className="p-2 text-right">Comparativo</th> : null}</tr></thead><tbody>{rows.map((row) => <tr key={`${row.label}-${row.value}`} className="border-t hover:bg-accent/50 focus-within:bg-accent/50"><td className="p-2"><button type="button" className="text-left focus-visible:outline-2 focus-visible:outline-ring" onClick={() => onDrill(row)}>{row.label}</button></td><td className="p-2 text-right font-mono tabular-nums">{formatter.format(row.value)}</td>{rows.some((item) => item.secondary !== undefined) ? <td className="p-2 text-right font-mono tabular-nums">{row.secondary === undefined ? "--" : formatter.format(row.secondary)}</td> : null}</tr>)}</tbody></table></div>;
}

function SeriesChart({ type, rows, onDrill }: { type: Exclude<DashboardWidgetType, "kpi" | "table">; rows: DashboardRow[]; onDrill(row?: DashboardRow): void }) {
  const select = (state: unknown) => onDrill(chartRowFromClick(state, rows));
  const axes = <><CartesianGrid horizontal={type !== "hbar"} vertical={type === "hbar"} /><XAxis type={type === "hbar" ? "number" : "category"} dataKey={type === "hbar" ? undefined : "label"} tickLine={false} axisLine={false} /><YAxis type={type === "hbar" ? "category" : "number"} dataKey={type === "hbar" ? "label" : undefined} width={type === "hbar" ? 110 : 36} tickLine={false} axisLine={false} /><ChartTooltip content={<ChartTooltipContent />} /></>;
  return <ChartContainer config={chartConfig} className="h-64 w-full aspect-auto">
    {type === "line" ? <LineChart data={rows} onClick={select}>{axes}<Line type="monotone" dataKey="value" stroke="var(--color-value)" strokeWidth={2} dot={{ r: 4 }} /></LineChart> : type === "area" ? <AreaChart data={rows} onClick={select}>{axes}<Area type="monotone" dataKey="value" stroke="var(--color-value)" fill="var(--color-value)" fillOpacity={0.18} /></AreaChart> : <BarChart data={rows} layout={type === "hbar" ? "vertical" : "horizontal"}>{axes}<Bar dataKey="value" fill="var(--color-value)" radius={4} onClick={select} />{rows.some((row) => row.secondary !== undefined) ? <Bar dataKey="secondary" fill="var(--color-secondary)" radius={4} onClick={select} /> : null}</BarChart>}
  </ChartContainer>;
}

export function DashboardWidget({ title, type, data, error, onDrill, onRetry, className }: DashboardWidgetProps) {
  const rows = data?.rows ?? [];
  const summary = type === "kpi" ? `${title}: ${formatter.format(data?.value ?? 0)}` : `${title}: ${rows.length} categorias, maior valor ${formatter.format(Math.max(0, ...rows.map((row) => row.value)))}`;
  return <Card className={className} data-widget={title}>
    <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0"><CardTitle className="text-sm">{title}</CardTitle><Button variant="ghost" size="sm" onClick={() => onDrill(rows[0])} aria-label={`Detalhar ${title}`}>Detalhar<ArrowUpRight aria-hidden="true" /></Button></CardHeader>
    <CardContent>
      {error ? <Alert variant="destructive"><AlertTitle>Não foi possível calcular</AlertTitle><AlertDescription>{error}</AlertDescription>{onRetry ? <Button className="mt-3" size="sm" variant="outline" onClick={onRetry}><RefreshCw aria-hidden="true" />Tentar novamente</Button> : null}</Alert> : type === "kpi" ? <button type="button" className="w-full text-left focus-visible:outline-2 focus-visible:outline-ring" onClick={() => onDrill()} aria-label={summary}><span className="font-mono text-4xl font-semibold tabular-nums">{formatter.format(data?.value ?? 0)}</span>{data?.valueLabel ? <span className="ml-2 text-sm text-muted-foreground">{data.valueLabel}</span> : null}</button> : rows.length === 0 ? <EmptyState icon={ChartNoAxesColumn} title="Sem dados no período" description="Ajuste os filtros ou aguarde novos checklists." /> : type === "table" ? <div role="region" aria-label={summary}><WidgetTable rows={rows} onDrill={onDrill} /></div> : <>
        <div role="img" aria-label={summary}><SeriesChart type={type} rows={rows} onDrill={onDrill} /></div>
        <details className="mt-3 text-xs"><summary className="cursor-pointer text-muted-foreground">Ver dados em tabela</summary><div className="mt-2"><WidgetTable rows={rows} onDrill={onDrill} /></div></details>
      </>}
    </CardContent>
  </Card>;
}
