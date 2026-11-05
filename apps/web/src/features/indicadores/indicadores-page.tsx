import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { DashboardWidget, Tabs, TabsContent, TabsList, TabsTrigger } from "ui";
import { api } from "../../lib/api";
import { periodDates, unwrap, useBusinessContext, type WidgetId } from "../shared/api";
import { ErrorState, FreshnessWarning, PageHeader, WidgetSkeleton } from "../shared/states";
import { drillTarget, normalizeWidget, widgetsByTab, type DashboardTab } from "./widgets";

const tabs: { id: DashboardTab; label: string }[] = [{ id: "vistorias", label: "Vistorias" }, { id: "nao-conformidades", label: "Não conformidades" }, { id: "veiculos", label: "Veículos" }, { id: "operadores", label: "Operadores" }];
function validTab(value: string | undefined): DashboardTab { return tabs.some((tab) => tab.id === value) ? value as DashboardTab : "vistorias"; }

export function IndicadoresPage() {
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const tab = validTab(search.tab);
  const definitions = widgetsByTab[tab];
  const { tenantId, timeZone } = useBusinessContext();
  const dates = periodDates(search.period, search.from, search.to, timeZone);
  const query = useQuery({
    queryKey: ["dashboard", tab, tenantId, search.unit, dates.from, dates.to],
    queryFn: () => unwrap(api.POST("/dashboards/{id}/query", { params: { path: { id: tab } }, body: { ...dates, unit_ids: search.unit ? [search.unit] : [], widgets: definitions.map((widget) => widget.id) } })),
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
  return (
    <div>
      <PageHeader title="Indicadores" description={`Análise de ${dates.from.split("-").reverse().join("/")} a ${dates.to.split("-").reverse().join("/")}. Clique em um widget para investigar os registros.`} />
      <Tabs value={tab} onValueChange={(value) => void navigate({ to: "/indicadores", search: (previous) => ({ ...previous, tab: value }) })}>
        <TabsList className="mb-6 flex h-auto flex-wrap justify-start">{tabs.map((item) => <TabsTrigger key={item.id} value={item.id}>{item.label}</TabsTrigger>)}</TabsList>
        <TabsContent value={tab}>
          {query.isPending ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{definitions.map((widget) => <WidgetSkeleton key={widget.id} />)}</div> : query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : <>
            <FreshnessWarning seconds={query.data.freshness_s} />
            <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">{definitions.map((definition) => {
              const widget = normalizeWidget(definition.id, query.data.results[definition.id]);
              return <DashboardWidget key={definition.id} title={definition.title} type={widget.type} data={widget.data} error={widget.error} onRetry={() => void query.refetch()} onDrill={(row) => drill(definition.id, row)} className={widget.type === "kpi" ? "xl:col-span-1" : "md:col-span-2 xl:col-span-1"} />;
            })}</div>
          </>}
        </TabsContent>
      </Tabs>
    </div>
  );
}
