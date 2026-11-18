import { useEffect, useRef, useMemo } from "react";
import { useInfiniteQuery, useMutation } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ArrowRight, Calendar, ClipboardCheck, FileSpreadsheet, FilterX } from "lucide-react";
import { toast } from "sonner";
import { Badge, Button, Card, EmptyState, Skeleton, StatusBadge, Tabs, TabsList, TabsTrigger, TabsContent } from "ui";
import { api, apiBaseUrl } from "../../lib/api";
import { dateTimeEnd, dateTimeStart, periodDates, unwrap, useBusinessContext } from "../shared/api";
import { downloadFile } from "../shared/download";
import { ACCESS_KEYS, useAccess } from "../../lib/access-projection";
import { FilterSelect } from "../shared/filters";
import { ErrorState, formatDateTime, PageHeader } from "../shared/states";
import { EnterpriseExcelGrid, type EnterpriseExcelGridColumn } from "../shared/enterprise-excel-grid";

const resultOptions = [
  { value: "approved", label: "Aprovado" },
  { value: "approved_with_restrictions", label: "Aprovado com restrições" },
  { value: "rejected", label: "Reprovado" },
];

export function ChecklistsPage() {
  const canExport = useAccess().isEnabled(ACCESS_KEYS.exportarPlanilha);
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const sentinel = useRef<HTMLDivElement>(null);
  const { tenantId, timeZone } = useBusinessContext();

  const dates = periodDates(search.period, search.from, search.to, timeZone);
  const unitId = search.unit_id ?? search.unit;

  const query = useInfiniteQuery({
    queryKey: ["checklists", tenantId, unitId, search.vehicle_id, search.inspector_user_id, search.result, dates.from, dates.to],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET("/checklists", {
          params: {
            query: {
              unit_id: unitId,
              vehicle_id: search.vehicle_id,
              inspector_user_id: search.inspector_user_id,
              result: search.result,
              from: dateTimeStart(dates.from, timeZone),
              to: dateTimeEnd(dates.to, timeZone),
              cursor: pageParam,
              limit: 20,
            },
          },
        })
      ),
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
  });

  const exportExcel = useMutation({
    mutationFn: () => {
      const url = new URL(`${apiBaseUrl()}/export/checklists.xlsx`);
      if (unitId) url.searchParams.set("unit_id", unitId);
      if (search.vehicle_id) url.searchParams.set("vehicle_id", search.vehicle_id);
      if (search.result) url.searchParams.set("result", search.result);
      url.searchParams.set("from", dateTimeStart(dates.from, timeZone));
      url.searchParams.set("to", dateTimeEnd(dates.to, timeZone));
      return downloadFile(url.toString(), `checklists-${dates.from}-${dates.to}.xlsx`);
    },
    onError: (error) => toast.error(error.message),
  });

  const hasNext = query.hasNextPage;
  const fetchingNext = query.isFetchingNextPage;
  const fetchNext = query.fetchNextPage;

  useEffect(() => {
    const element = sentinel.current;
    if (!element || !hasNext) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !fetchingNext) void fetchNext();
      },
      { rootMargin: "240px" }
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasNext, fetchingNext, fetchNext]);

  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const currentPeriod = search.period ?? "today";

  const clearFilters = () =>
    void navigate({
      to: "/checklists",
      search: (previous) => ({ tenant: previous.tenant, unit: previous.unit, period: previous.period }),
    });

  const setPeriod = (period: "today" | "7d" | "30d") =>
    void navigate({
      to: "/checklists",
      search: (previous) => ({ ...previous, period, from: undefined, to: undefined }),
    });

  type ChecklistRow = NonNullable<typeof query.data>["pages"][number]["items"][number];

  const gridColumns = useMemo<EnterpriseExcelGridColumn<ChecklistRow>[]>(() => [
    { key: "plate", label: "Placa", getValue: (row) => row.vehicle_plate },
    { key: "result", label: "Resultado", getValue: (row) => row.result },
    { key: "unit", label: "Unidade", getValue: (row) => row.unit_name },
    { key: "inspector", label: "Inspetor", getValue: (row) => row.inspector_name },
    { key: "completed_at", label: "Data", getValue: (row) => row.completed_at ? formatDateTime(row.completed_at) : null },
    { key: "odometer", label: "Odômetro", getValue: (row) => row.odometer_km, numericSummary: "avg" },
  ], []);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Vistorias (Checklists)"
        description="Inspeções pré-viagem e pós-viagem realizadas no aplicativo móvel (offline-first), sincronizadas aqui com fotos georreferenciadas, assinatura digital, hash SHA-256 e exportação de laudo em PDF/Excel."
        actions={canExport ? (
          <Button
            variant="outline"
            disabled={exportExcel.isPending}
            onClick={() => exportExcel.mutate()}
          >
            <FileSpreadsheet className="size-4" aria-hidden="true" />
            {exportExcel.isPending ? "Exportando…" : "Exportar Excel"}
          </Button>
        ) : undefined}
      />

      <Tabs defaultValue="grid" className="w-full">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
          <TabsList>
            <TabsTrigger value="grid" className="text-xs"><FileSpreadsheet className="size-3.5 mr-1" />Planilha Organizável (Excel)</TabsTrigger>
            <TabsTrigger value="list" className="text-xs"><ClipboardCheck className="size-3.5 mr-1" />Lista Operacional</TabsTrigger>
          </TabsList>

          <div className="flex flex-wrap items-center gap-2">
            <FilterSelect
              id="checklist-result"
              label="Filtrar por resultado"
              value={search.result}
              allLabel="Todos os resultados"
              options={resultOptions}
              onChange={(result) =>
                void navigate({
                  to: "/checklists",
                  search: (previous) => ({ ...previous, result: result as typeof previous.result }),
                })
              }
            />
            <div className="flex items-center gap-1 rounded-md border bg-muted/30 p-1" role="group" aria-label="Período rápido">
              <Calendar className="ml-2 mr-1 size-3.5 text-muted-foreground" aria-hidden="true" />
              {(
                [
                  { id: "today", label: "Hoje" },
                  { id: "7d", label: "Últimos 7 dias" },
                  { id: "30d", label: "Últimos 30 dias" },
                ] as const
              ).map((p) => (
                <Button
                  key={p.id}
                  size="sm"
                  variant={currentPeriod === p.id ? "default" : "ghost"}
                  className="h-7 px-2.5 text-xs"
                  onClick={() => setPeriod(p.id)}
                >
                  {p.label}
                </Button>
              ))}
            </div>
            {search.unit_id ? <Badge variant="secondary">Unidade: {search.unit_id}</Badge> : null}
            {search.vehicle_id ? <Badge variant="secondary">Veículo: {search.vehicle_id}</Badge> : null}
            {search.inspector_user_id ? <Badge variant="secondary">Operador: {search.inspector_user_id}</Badge> : null}
            {search.result ?? search.unit_id ?? search.vehicle_id ?? search.inspector_user_id ? (
              <Button variant="ghost" size="sm" onClick={clearFilters}>
                <FilterX aria-hidden="true" />
                Limpar filtros
              </Button>
            ) : null}
          </div>
        </div>

        <TabsContent value="grid" className="m-0">
          <EnterpriseExcelGrid
            title="Vistorias Realizadas"
            subtitle="Planilha com filtro, agrupamento e DLP (Omissão de dados sensíveis na exportação)."
            moduleName="Checklists"
            rows={items}
            columns={gridColumns}
            getRowId={(row) => row.id}
            onRowClick={(row) => navigate({ to: "/checklists/$id", params: { id: row.id } })}
          />
        </TabsContent>

        <TabsContent value="list" className="m-0">
          {query.isPending ? (
            <div className="space-y-2" aria-label="Carregando vistorias">
              {Array.from({ length: 8 }, (_, index) => (
                <Skeleton key={index} className="h-20 w-full" />
              ))}
            </div>
          ) : query.error ? (
            <ErrorState error={query.error} onRetry={() => void query.refetch()} />
          ) : items.length === 0 ? (
            <EmptyState
              icon={ClipboardCheck}
              title="Nenhuma vistoria encontrada neste filtro"
              description="As vistorias são criadas no aplicativo móvel (offline-first) e sincronizadas aqui. Amplie o período ou limpe os filtros ativos para ver os registros existentes."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Button variant="outline" onClick={() => setPeriod("30d")}>
                    Ver últimos 30 dias
                  </Button>
                  <Button variant="outline" onClick={clearFilters}>
                    Limpar filtros
                  </Button>
                </div>
              }
            />
          ) : (
            <>
              <Card className="overflow-hidden">
                <ul className="divide-y" aria-label="Vistorias">
                  {items.map((item) => (
                    <li key={item.id}>
                      <Link
                        to="/checklists/$id"
                        params={{ id: item.id }}
                        className="grid gap-3 p-4 transition-colors hover:bg-accent/50 focus-visible:outline-2 focus-visible:outline-ring md:grid-cols-[1fr_auto] md:items-center"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-base font-semibold tabular-nums">
                              {item.vehicle_plate ?? "Veículo não identificado"}
                            </span>
                            <StatusBadge status={item.result} />
                            <Badge variant="outline" className="text-[11px]">
                              38 itens · GPS · SHA-256
                            </Badge>
                          </div>
                          <p className="mt-1 text-sm text-muted-foreground">
                            {item.unit_name ?? "Unidade não identificada"} · {item.inspector_name ?? "Inspetor não identificado"}
                          </p>
                        </div>
                        <div className="flex items-center justify-between gap-4 md:justify-end">
                          <div className="text-sm md:text-right">
                            <time dateTime={item.completed_at}>{formatDateTime(item.completed_at)}</time>
                            {item.odometer_km !== undefined && item.odometer_km !== null ? (
                              <p className="font-mono text-xs text-muted-foreground tabular-nums">
                                {new Intl.NumberFormat("pt-BR").format(item.odometer_km)} km
                              </p>
                            ) : null}
                          </div>
                          <span className="inline-flex items-center gap-1 rounded-md border bg-background px-2.5 py-1.5 text-xs font-medium text-primary shadow-2xs">
                            Ver laudo <ArrowRight className="size-3.5" aria-hidden="true" />
                          </span>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
              <div ref={sentinel} className="flex min-h-16 items-center justify-center">
                {fetchingNext ? (
                  <Skeleton className="h-9 w-52" />
                ) : hasNext ? (
                  <Button variant="outline" onClick={() => void query.fetchNextPage()}>
                    Carregar mais vistorias
                  </Button>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Todas as {items.length} vistorias deste recorte foram carregadas.
                  </p>
                )}
              </div>
            </>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
