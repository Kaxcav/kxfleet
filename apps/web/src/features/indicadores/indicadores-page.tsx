import { useMemo, useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import {
  DashboardWidget,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Input,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Badge,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Label,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  Skeleton,
} from "ui";
import { api } from "../../lib/api";
import {
  dateTimeEnd,
  dateTimeStart,
  periodDates,
  unwrap,
  useBusinessContext,
  type Dashboard,
  type WidgetId,
} from "../shared/api";
import { ErrorState, formatNumber, FreshnessWarning, PageHeader, WidgetSkeleton } from "../shared/states";
import { drillTarget, normalizeWidget, widgetsByTab, type DashboardTab } from "./widgets";
import { BarChart3, Plus, ShieldAlert, Lightbulb, Trash2, Copy, RefreshCw } from "lucide-react";
import { ConfirmDialog } from "../shared/confirm-dialog";
import { friendlyError } from "../shared/errors";
import { CHECKLIST_RESULT_LABELS, SEVERITY_LABELS, labelOf, plural } from "../shared/labels";
import { notify } from "../shared/notify";
import { useEnterpriseStore, type CustomBiWidgetConfig } from "../../lib/enterprise-lgpd";
import { EnterpriseExcelGrid, type EnterpriseExcelGridColumn } from "../shared/enterprise-excel-grid";
import { opsApi, type BiDataPoint, type BiDimension, type BiMetric } from "../../lib/ops-api";
import { TOUR } from "../treinamento/tour-ids";

type ExtendedTab = DashboardTab | "bi-studio";
type BiChartType = CustomBiWidgetConfig["chartType"];

interface StoredBiWidgetConfig {
  id: string;
  title: string;
  templateVersionId?: string;
  templateId?: string;
  templateName: string;
  itemCode?: string;
  itemLabel?: string;
  dimension: BiDimension;
  metric: BiMetric;
  chartType: BiChartType;
}

interface BiExcelRow {
  id: string;
  widgetTitle: string;
  metric: string;
  dimension: string;
  label: string;
  value: number;
  count: number;
  anomaly: string;
}

const VALID_METRICS: readonly BiMetric[] = ["rejection_rate", "avg_numeric_value", "nok_count", "total_count"];
const VALID_DIMENSIONS: readonly BiDimension[] = ["unit", "result", "severity"];

const METRIC_LABELS: Record<BiMetric, string> = {
  rejection_rate: "Taxa de reprovação (%)",
  avg_numeric_value: "Média dos valores numéricos",
  nok_count: "Itens reprovados",
  total_count: "Itens avaliados",
};

const DIMENSION_LABELS: Record<BiDimension, string> = {
  unit: "Filial",
  result: "Resultado",
  severity: "Severidade",
};

function isValidMetric(value: unknown): value is BiMetric {
  return typeof value === "string" && (VALID_METRICS as readonly string[]).includes(value);
}

function isValidDimension(value: unknown): value is BiDimension {
  return typeof value === "string" && (VALID_DIMENSIONS as readonly string[]).includes(value);
}

function formatDimensionLabel(dimension: BiDimension, raw: string): string {
  if (dimension === "result") return raw in CHECKLIST_RESULT_LABELS ? labelOf(CHECKLIST_RESULT_LABELS, raw) : raw;
  if (dimension === "severity") return raw in SEVERITY_LABELS ? labelOf(SEVERITY_LABELS, raw) : raw;
  return raw;
}

function formatMetricValue(metric: BiMetric, value: number): string {
  if (metric === "rejection_rate") return `${value.toFixed(2)}%`;
  if (metric === "avg_numeric_value") return Number.isInteger(value) ? String(value) : value.toFixed(2);
  return String(Math.round(value));
}

/** Detalhe técnico do valor fora do normal, só para a dica (tooltip). */
function insightHint(dataPoints: BiDataPoint[]): string {
  const top = dataPoints.filter((dp) => dp.anomaly).sort((x, y) => Math.abs(y.zscore) - Math.abs(x.zscore))[0];
  return top ? `Distância da média normal: ${top.zscore >= 0 ? "+" : ""}${top.zscore.toFixed(2)} desvios` : "";
}

function deriveRealInsight(metric: BiMetric, dimension: BiDimension, dataPoints: BiDataPoint[]): string | null {
  if (dataPoints.length === 0) return null;
  let topAnomaly: BiDataPoint | undefined;
  for (const dp of dataPoints) {
    if (!dp.anomaly) continue;
    if (!topAnomaly || Math.abs(dp.zscore) > Math.abs(topAnomaly.zscore)) {
      topAnomaly = dp;
    }
  }
  if (!topAnomaly) return null;
  const label = formatDimensionLabel(dimension, topAnomaly.label);
  return `Valor fora do normal em "${label}": ${formatMetricValue(metric, topAnomaly.value)} (${plural(topAnomaly.count, "item", "itens")}).`;
}

const tabs: { id: ExtendedTab; label: string }[] = [
  { id: "bi-studio", label: "Meus gráficos" },
  { id: "vistorias", label: "Checklists" },
  { id: "nao-conformidades", label: "Não conformidades" },
  { id: "veiculos", label: "Ativos" },
  { id: "operadores", label: "Operadores" },
];

const DASHBOARD_TAB_UUID: Record<DashboardTab, string> = {
  vistorias: "00000000-0000-4000-8000-000000000101",
  "nao-conformidades": "00000000-0000-4000-8000-000000000102",
  veiculos: "00000000-0000-4000-8000-000000000103",
  operadores: "00000000-0000-4000-8000-000000000104",
};

function validTab(value: string | undefined): ExtendedTab {
  return tabs.some((tab) => tab.id === value) ? (value as ExtendedTab) : "bi-studio";
}

function generateId(): string {
  return Math.random().toString(36).substring(2, 9);
}

const ALL_VALUE = "__all__";

export function IndicadoresPage() {
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const tab = validTab(search.tab);

  const { tenantId, timeZone } = useBusinessContext();
  const dates = periodDates(search.period ?? "30d", search.from, search.to, timeZone);
  const fromIso = dateTimeStart(dates.from, timeZone);
  const toIso = dateTimeEnd(dates.to, timeZone);

  const query = useQuery<Dashboard>({
    queryKey: ["dashboard", tab, tenantId, search.unit, dates.from, dates.to],
    queryFn: async (): Promise<Dashboard> => {
      const dashTab = tab as DashboardTab;
      // Painel de indicadores NÃO inventa número: zero vistorias é o estado
      // normal de um cliente novo, e falha de consulta precisa aparecer como
      // falha.
      return unwrap(
        api.POST("/dashboards/{id}/query", {
          params: { path: { id: DASHBOARD_TAB_UUID[dashTab] } },
          body: {
            ...dates,
            unit_ids: search.unit ? [search.unit] : [],
            widgets: widgetsByTab[dashTab].map((widget) => widget.id),
          },
        })
      );
    },
    enabled: tab !== "bi-studio",
  });

  const referenceQuery = useQuery({
    queryKey: ["reference", tenantId],
    queryFn: () => unwrap(api.GET("/sync/reference", { params: { query: {} } })),
    enabled: tab === "bi-studio",
  });

  const templateVersionOptions = useMemo(() => {
    const out: {
      versionId: string;
      templateId: string;
      templateName: string;
      label: string;
      items: { code: string; label: string; confidential: boolean }[];
    }[] = [];
    for (const ref of referenceQuery.data?.templates ?? []) {
      for (const ver of ref.versions) {
        const items: { code: string; label: string; confidential: boolean }[] = [];
        for (const section of ver.schema?.sections ?? []) {
          for (const item of section.items ?? []) {
            items.push({
              code: item.code,
              label: item.label,
              confidential: Boolean(item.confidential),
            });
          }
        }
        out.push({
          versionId: ver.id,
          templateId: ref.template.id,
          templateName: ref.template.name,
          label: `${ref.template.name} · v${ver.version}${ver.status === "published" ? " (Publicada)" : ""}`,
          items,
        });
      }
    }
    return out;
  }, [referenceQuery.data]);

  const { state, update } = useEnterpriseStore();
  const customBiWidgets = useMemo(
    () => (Array.isArray(state.customBiWidgets) ? (state.customBiWidgets as unknown as StoredBiWidgetConfig[]) : []),
    [state.customBiWidgets]
  );

  const [isWidgetBuilderOpen, setIsWidgetBuilderOpen] = useState(false);
  const [isDlpWarningOpen, setIsDlpWarningOpen] = useState(false);
  const [widgetToDelete, setWidgetToDelete] = useState<StoredBiWidgetConfig | undefined>();

  const [wbTitle, setWbTitle] = useState("");
  const [wbTemplateVersionId, setWbTemplateVersionId] = useState<string>(ALL_VALUE);
  const [wbItemCode, setWbItemCode] = useState<string>(ALL_VALUE);
  const [wbMetric, setWbMetric] = useState<BiMetric>("rejection_rate");
  const [wbDimension, setWbDimension] = useState<BiDimension>("unit");
  const [wbType, setWbType] = useState<BiChartType>("bar");

  const availableItems = useMemo(() => {
    if (wbTemplateVersionId !== ALL_VALUE) {
      const found = templateVersionOptions.find((opt) => opt.versionId === wbTemplateVersionId);
      return found?.items ?? [];
    }
    const seen = new Map<string, { code: string; label: string; confidential: boolean }>();
    for (const opt of templateVersionOptions) {
      for (const item of opt.items) {
        if (!seen.has(item.code)) {
          seen.set(item.code, item);
        }
      }
    }
    return Array.from(seen.values());
  }, [templateVersionOptions, wbTemplateVersionId]);

  const widgetQueries = useQueries({
    queries: customBiWidgets.map((w) => {
      const valid = isValidMetric(w.metric) && isValidDimension(w.dimension);
      return {
        queryKey: [
          "bi-aggregate",
          tenantId,
          w.id,
          w.templateVersionId ?? "",
          w.templateId ?? "",
          w.itemCode ?? "",
          w.metric,
          w.dimension,
          fromIso,
          toIso,
        ],
        queryFn: () =>
          opsApi.aggregateBi({
            ...(w.templateVersionId ? { templateVersionId: w.templateVersionId } : {}),
            ...(w.templateId ? { templateId: w.templateId } : {}),
            ...(w.itemCode ? { itemCode: w.itemCode } : {}),
            metric: w.metric,
            dimension: w.dimension,
            from: fromIso,
            to: toIso,
          }),
        enabled: tab === "bi-studio" && valid,
      };
    }),
  });

  const drill = (id: WidgetId, row?: Parameters<typeof drillTarget>[1]) => {
    const target = drillTarget(id, row);
    void navigate({
      to: target.path,
      search: (previous) => ({
        tenant: previous.tenant,
        unit: previous.unit,
        period: previous.period,
        from: previous.from,
        to: previous.to,
        ...target.filters,
      }),
    });
  };

  const handleTemplateVersionChange = (nextVersionId: string) => {
    setWbTemplateVersionId(nextVersionId);
    setWbItemCode(ALL_VALUE);
  };

  const handleCreateWidget = () => {
    const selectedVersion =
      wbTemplateVersionId !== ALL_VALUE
        ? templateVersionOptions.find((opt) => opt.versionId === wbTemplateVersionId)
        : undefined;
    const selectedItem =
      wbItemCode !== ALL_VALUE ? availableItems.find((item) => item.code === wbItemCode) : undefined;

    if (selectedItem?.confidential) {
      setIsDlpWarningOpen(true);
      return;
    }

    const fallbackTitle = `${METRIC_LABELS[wbMetric]} por ${DIMENSION_LABELS[wbDimension]}${
      selectedItem ? ` · ${selectedItem.label}` : ""
    }`;

    const newWidget: StoredBiWidgetConfig = {
      id: `bi-w-${generateId()}`,
      title: wbTitle.trim() || fallbackTitle,
      ...(selectedVersion ? { templateVersionId: selectedVersion.versionId, templateId: selectedVersion.templateId } : {}),
      templateName: selectedVersion?.templateName ?? "Todos os formulários",
      ...(selectedItem ? { itemCode: selectedItem.code, itemLabel: selectedItem.label } : {}),
      dimension: wbDimension,
      metric: wbMetric,
      chartType: wbType,
    };

    update((p) => {
      const current = Array.isArray(p.customBiWidgets) ? (p.customBiWidgets as unknown as StoredBiWidgetConfig[]) : [];
      const next: StoredBiWidgetConfig[] = [newWidget, ...current];
      return { ...p, customBiWidgets: next as unknown as typeof p.customBiWidgets };
    });
    setIsWidgetBuilderOpen(false);
    setWbTitle("");
    notify.success(`Gráfico "${newWidget.title}" criado.`);
  };

  const deleteWidget = (target: StoredBiWidgetConfig) => {
    const id = target.id;
    update((p) => {
      const current = Array.isArray(p.customBiWidgets) ? (p.customBiWidgets as unknown as StoredBiWidgetConfig[]) : [];
      const next = current.filter((w) => w.id !== id);
      return { ...p, customBiWidgets: next as unknown as typeof p.customBiWidgets };
    });
    setWidgetToDelete(undefined);
    notify.success(`Gráfico "${target.title}" excluído.`);
  };

  const duplicateWidget = (w: StoredBiWidgetConfig) => {
    update((p) => {
      const current = Array.isArray(p.customBiWidgets) ? (p.customBiWidgets as unknown as StoredBiWidgetConfig[]) : [];
      const next: StoredBiWidgetConfig[] = [{ ...w, id: `bi-w-${generateId()}`, title: `${w.title} (Cópia)` }, ...current];
      return { ...p, customBiWidgets: next as unknown as typeof p.customBiWidgets };
    });
    notify.success(`Gráfico "${w.title}" duplicado.`);
  };

  const excelRows: BiExcelRow[] = customBiWidgets.flatMap((w, widgetIndex) => {
    if (!isValidMetric(w.metric) || !isValidDimension(w.dimension)) return [];
    const points = widgetQueries[widgetIndex]?.data?.dataPoints ?? [];
    return points.map((dp, i) => ({
      id: `${w.id}-${i}`,
      widgetTitle: w.title,
      metric: METRIC_LABELS[w.metric],
      dimension: DIMENSION_LABELS[w.dimension],
      label: formatDimensionLabel(w.dimension, dp.label),
      value: dp.value,
      count: dp.count,
      anomaly: dp.anomaly ? "Sim" : "Normal",
    }));
  });

  const excelCols: EnterpriseExcelGridColumn<BiExcelRow>[] = [
    { key: "widgetTitle", label: "Gráfico", getValue: (r) => r.widgetTitle },
    { key: "dimension", label: "Dimensão", getValue: (r) => r.dimension },
    { key: "label", label: "Grupo", getValue: (r) => r.label },
    { key: "metric", label: "Métrica", getValue: (r) => r.metric },
    // número cru para ordenar; na tela e nos arquivos, com vírgula decimal e ponto de milhar
    { key: "value", label: "Valor medido", getValue: (r) => r.value, renderCell: (r) => formatNumber(r.value) },
    { key: "count", label: "Itens", getValue: (r) => r.count, renderCell: (r) => formatNumber(r.count) },
    { key: "anomaly", label: "Fora do normal", getValue: (r) => r.anomaly },
  ];

  const activeDashTab: DashboardTab = tab === "bi-studio" ? "vistorias" : tab;

  return (
    <div className="pb-20">
      <PageHeader
        title="Indicadores"
        description={`Período de ${dates.from.split("-").reverse().join("/")} a ${dates.to.split("-").reverse().join("/")}. Monte seus próprios gráficos com as respostas dos checklists.`}
      />
      <Tabs
        value={tab}
        onValueChange={(value) =>
          void navigate({ to: "/indicadores", search: (previous) => ({ ...previous, tab: value }) })
        }
      >
        <TabsList className="mb-6 flex h-auto flex-wrap justify-start border-b border-border pb-2" data-tour={TOUR.indicadoresAbas}>
          {tabs.map((item) => (
            <TabsTrigger
              key={item.id}
              value={item.id}
              className={
                item.id === "bi-studio"
                  ? "bg-primary/10 text-primary hover:bg-primary/20 font-bold"
                  : ""
              }
            >
              {item.label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value={tab} data-tour={TOUR.indicadoresPaineis}>
          {tab === "bi-studio" ? (
            <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-semibold flex items-center gap-2">
                  <BarChart3 className="size-5 text-muted-foreground" aria-hidden="true" /> Meus gráficos
                </h3>
                <Button
                  onClick={() => setIsWidgetBuilderOpen(true)}
                  variant="outline"
                  className="border-primary/30 text-primary hover:bg-primary/10"
                >
                  <Plus className="mr-2 size-4" aria-hidden="true" /> Novo gráfico
                </Button>
              </div>

              {customBiWidgets.length === 0 ? (
                <div className="p-12 text-center rounded-xl border border-dashed text-muted-foreground border-border">
                  Você ainda não criou nenhum gráfico. Clique em &quot;Novo gráfico&quot; para montar o primeiro.
                </div>
              ) : (
                <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
                  {customBiWidgets.map((w, widgetIndex) => {
                    const validConfig = isValidMetric(w.metric) && isValidDimension(w.dimension);
                    const widgetQuery = widgetQueries[widgetIndex];
                    const dataPoints = widgetQuery?.data?.dataPoints ?? [];
                    const insightText = validConfig ? deriveRealInsight(w.metric, w.dimension, dataPoints) : null;

                    return (
                      <Card
                        key={w.id}
                        className="flex flex-col relative group hover:border-primary/50 transition-colors border-border"
                      >
                        <CardHeader className="pb-3 pr-10">
                          <CardTitle className="text-sm line-clamp-2" title={w.title}>
                            {w.title}
                          </CardTitle>
                          <Badge variant="outline" className="w-fit mt-1 text-[10px] text-muted-foreground border-border">
                            {validConfig
                              ? `${DIMENSION_LABELS[w.dimension]} | ${METRIC_LABELS[w.metric]}${
                                  w.itemLabel ? ` · ${w.itemLabel}` : w.itemCode ? ` · ${w.itemCode}` : ""
                                }`
                              : "Gráfico antigo"}
                          </Badge>
                        </CardHeader>
                        <CardContent className="flex-1 flex flex-col gap-3">
                          {!validConfig ? (
                            <div className="h-40 rounded bg-muted/60 flex items-center justify-center p-4 text-center text-xs text-muted-foreground">
                              Este gráfico antigo não funciona mais. Exclua-o e crie um novo gráfico.
                            </div>
                          ) : widgetQuery?.isPending ? (
                            <div className="h-40 rounded bg-muted/40 p-4 flex flex-col justify-end gap-2">
                              <Skeleton className="h-24 w-full" />
                              <Skeleton className="h-4 w-2/3" />
                            </div>
                          ) : widgetQuery?.isError ? (
                            <div className="h-40 rounded bg-destructive/5 border border-destructive/20 flex flex-col items-center justify-center gap-2 p-4 text-center text-sm text-destructive">
                              <span>
                                {friendlyError(widgetQuery.error, { fallback: "Não foi possível carregar este gráfico." })}
                              </span>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => void widgetQuery.refetch()}
                                className="h-7 text-xs"
                              >
                                <RefreshCw className="mr-1.5 size-3" aria-hidden="true" /> Tentar novamente
                              </Button>
                            </div>
                          ) : dataPoints.length === 0 ? (
                            <div className="h-40 rounded bg-muted/50 border border-dashed border-border flex items-center justify-center p-4 text-center text-xs text-muted-foreground">
                              Ainda não há checklists respondidos para este gráfico no período.
                            </div>
                          ) : (
                            <div className="min-h-40 rounded bg-muted flex items-end gap-2 p-4 justify-around overflow-x-auto">
                              {w.chartType === "table" ? (
                                <div className="w-full text-xs space-y-1 self-start">
                                  {dataPoints.map((dp, i) => (
                                    <div key={i} className="flex justify-between gap-2 border-b border-border pb-1">
                                      <span className="truncate">{formatDimensionLabel(w.dimension, dp.label)}</span>
                                      <span className="font-mono shrink-0">
                                        {formatMetricValue(w.metric, dp.value)} ({dp.count})
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              ) : w.chartType === "kpi" ? (
                                <div className="w-full self-center text-center space-y-2">
                                  <div className="text-2xl font-bold font-mono">
                                    {formatMetricValue(w.metric, (dataPoints[0]?.value ?? 0))}
                                  </div>
                                  <div className="text-xs text-muted-foreground">
                                    Maior grupo: {formatDimensionLabel(w.dimension, (dataPoints[0]?.label ?? ""))} (
                                    {plural(dataPoints[0]?.count ?? 0, "item", "itens")})
                                  </div>
                                  <div className="text-[11px] text-muted-foreground">
                                    {plural(dataPoints.length, "grupo", "grupos")} no período
                                  </div>
                                </div>
                              ) : w.chartType === "hbar" ? (
                                <div className="w-full space-y-2 self-center">
                                  {dataPoints.map((dp, i) => {
                                    const max = Math.max(...dataPoints.map((d) => d.value), 1);
                                    const widthPct = `${Math.max((dp.value / max) * 100, 6)}%`;
                                    const displayLabel = formatDimensionLabel(w.dimension, dp.label);
                                    return (
                                      <div key={i} className="space-y-0.5" title={`${displayLabel}: ${dp.value}`}>
                                        <div className="flex justify-between text-[11px]">
                                          <span className="truncate max-w-[65%]">{displayLabel}</span>
                                          <span className="font-mono font-semibold">
                                            {formatMetricValue(w.metric, dp.value)}
                                          </span>
                                        </div>
                                        <div className="h-2.5 w-full rounded bg-background overflow-hidden">
                                          <div
                                            className={`h-full rounded ${dp.anomaly ? "bg-status-fail" : "bg-status-ok"}`}
                                            style={{ width: widthPct }}
                                          />
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              ) : (
                                dataPoints.map((dp, i) => {
                                  const max = Math.max(...dataPoints.map((d) => d.value), 1);
                                  const h = `${Math.max((dp.value / max) * 100, 8)}%`;
                                  const displayLabel = formatDimensionLabel(w.dimension, dp.label);
                                  return (
                                    <div
                                      key={i}
                                      className="flex flex-col items-center gap-1 h-32 justify-end flex-1 min-w-[44px]"
                                      title={`${displayLabel}: ${formatMetricValue(w.metric, dp.value)} (${plural(dp.count, "item", "itens")})`}
                                    >
                                      <span className="font-mono text-[10px] font-semibold">
                                        {formatMetricValue(w.metric, dp.value)}
                                      </span>
                                      <div
                                        className={`w-full max-w-[36px] rounded-t-sm transition-all ${
                                          dp.anomaly ? "bg-status-fail" : "bg-status-ok"
                                        }`}
                                        style={{ height: h }}
                                      />
                                      <span className="text-[9px] text-muted-foreground truncate max-w-full">
                                        {displayLabel.substring(0, 12)}
                                      </span>
                                    </div>
                                  );
                                })
                              )}
                            </div>
                          )}
                          {insightText && (
                            <div className="mt-auto rounded-md bg-muted p-2 text-xs text-foreground border border-border flex items-start gap-1.5">
                              <Lightbulb className="size-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                              <span className="line-clamp-3" title={insightHint(dataPoints)}>{insightText}</span>
                            </div>
                          )}
                        </CardContent>
                        <div className="absolute top-3 right-3 flex flex-col gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100 transition-opacity bg-card p-1 rounded border border-border shadow-sm">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-8 pointer-coarse:size-10 text-muted-foreground hover:bg-muted"
                            onClick={() => duplicateWidget(w)}
                            title="Duplicar gráfico"
                            aria-label={`Duplicar gráfico ${w.title}`}
                          >
                            <Copy className="size-3" aria-hidden="true" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-8 pointer-coarse:size-10 text-destructive hover:bg-destructive/10"
                            onClick={() => setWidgetToDelete(w)}
                            title="Excluir gráfico"
                            aria-label={`Excluir gráfico ${w.title}`}
                          >
                            <Trash2 className="size-3" aria-hidden="true" />
                          </Button>
                        </div>
                      </Card>
                    );
                  })}
                </div>
              )}

              <div className="pt-6">
                <EnterpriseExcelGrid
                  title="Tabela dos gráficos"
                  subtitle="Os mesmos números dos gráficos acima, para filtrar e exportar em PDF, Excel ou CSV."
                  moduleName="indicadores-graficos"
                  rows={excelRows}
                  columns={excelCols}
                  getRowId={(r) => r.id}
                />
              </div>
            </div>
          ) : (
            <>
              {query.error ? (
                <ErrorState error={query.error} onRetry={() => void query.refetch()} />
              ) : query.isPending ? (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {widgetsByTab[activeDashTab].map((widget) => (
                    <WidgetSkeleton key={widget.id} />
                  ))}
                </div>
              ) : (
                <>
                  <FreshnessWarning seconds={query.data?.freshness_s ?? 0} />
                  <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {widgetsByTab[activeDashTab].map((definition) => {
                      const resultsMap = (query.data?.results ?? {}) as Record<
                        string,
                        Dashboard["results"][string] | undefined
                      >;
                      const widget = normalizeWidget(definition.id, resultsMap[definition.id]);
                      return (
                        <DashboardWidget
                          key={definition.id}
                          title={definition.title}
                          type={widget.type}
                          data={widget.data}
                          error={widget.error}
                          onRetry={() => void query.refetch()}
                          onDrill={(row) => drill(definition.id, row)}
                          className={widget.type === "kpi" ? "xl:col-span-1" : "md:col-span-2 xl:col-span-1"}
                        />
                      );
                    })}
                  </div>
                </>
              )}
            </>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={isWidgetBuilderOpen} onOpenChange={setIsWidgetBuilderOpen}>
        <DialogContent className="max-w-2xl border-border">
          <DialogHeader>
            <DialogTitle>Novo gráfico</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 py-4 md:grid-cols-2">
            <div className="space-y-1.5 md:col-span-2">
              <Label>Nome do gráfico</Label>
              <Input
                value={wbTitle}
                onChange={(e) => setWbTitle(e.target.value)}
                placeholder="Ex.: Taxa de reprovação por filial"
                className="focus-visible:ring-ring"
              />
            </div>

            <div className="space-y-1.5">
              <Label>Versão do formulário</Label>
              <Select value={wbTemplateVersionId} onValueChange={handleTemplateVersionChange}>
                <SelectTrigger className="focus:ring-ring">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_VALUE}>Todos os formulários</SelectItem>
                  {templateVersionOptions.map((opt) => (
                    <SelectItem key={opt.versionId} value={opt.versionId}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Item do Checklist</Label>
              <Select value={wbItemCode} onValueChange={setWbItemCode}>
                <SelectTrigger className="focus:ring-ring">
                  <SelectValue placeholder="Selecione o item..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_VALUE}>Todos os itens</SelectItem>
                  {availableItems.map((item) => (
                    <SelectItem key={item.code} value={item.code}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Métrica</Label>
              <Select value={wbMetric} onValueChange={(v) => setWbMetric(v as BiMetric)}>
                <SelectTrigger className="focus:ring-ring">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {VALID_METRICS.map((metric) => (
                    <SelectItem key={metric} value={metric}>{METRIC_LABELS[metric]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Agrupar por</Label>
              <Select value={wbDimension} onValueChange={(v) => setWbDimension(v as BiDimension)}>
                <SelectTrigger className="focus:ring-ring">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="unit">Por filial</SelectItem>
                  <SelectItem value="result">Por resultado do checklist</SelectItem>
                  <SelectItem value="severity">Por severidade</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Tipo de gráfico</Label>
              <Select value={wbType} onValueChange={(v) => setWbType(v as BiChartType)}>
                <SelectTrigger className="focus:ring-ring">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="bar">Barras</SelectItem>
                  <SelectItem value="hbar">Barras horizontais</SelectItem>
                  <SelectItem value="line">Linha</SelectItem>
                  <SelectItem value="kpi">Número em destaque</SelectItem>
                  <SelectItem value="table">Tabela</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button onClick={handleCreateWidget} className="bg-primary hover:bg-primary/90 text-primary-foreground">
              Criar gráfico
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isDlpWarningOpen} onOpenChange={setIsDlpWarningOpen}>
        <DialogContent className="border-destructive/50 bg-destructive/5 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center text-destructive gap-2">
              <ShieldAlert className="size-5" aria-hidden="true" />
              Item com dados protegidos
            </DialogTitle>
          </DialogHeader>
          <div className="py-3">
            <p className="text-sm font-medium">
              Você escolheu um item marcado como{" "}
              <strong className="text-destructive">dado protegido</strong>.
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              Itens protegidos não podem aparecer em gráficos. Escolha outro item ou deixe em "Todos os itens".
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDlpWarningOpen(false)} className="border-border hover:bg-muted">
              Entendi
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={widgetToDelete !== undefined}
        onOpenChange={(next) => { if (!next) setWidgetToDelete(undefined); }}
        variant="typed"
        confirmWord="EXCLUIR"
        title={`Excluir o gráfico "${widgetToDelete?.title ?? ""}"?`}
        description="O gráfico deixa de aparecer em Meus gráficos. Não dá para desfazer."
        confirmLabel="Excluir"
        onConfirm={() => { if (widgetToDelete) deleteWidget(widgetToDelete); }}
      />
    </div>
  );
}
