import { useEffect, useRef } from "react";
import { useInfiniteQuery, useMutation } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ClipboardCheck, FileSpreadsheet, FilterX } from "lucide-react";
import { toast } from "sonner";
import { Badge, Button, Card, EmptyState, Skeleton, StatusBadge } from "ui";
import { api, apiBaseUrl } from "../../lib/api";
import { dateTimeEnd, dateTimeStart, periodDates, unwrap, useBusinessContext } from "../shared/api";
import { downloadFile } from "../shared/download";
import { FilterSelect } from "../shared/filters";
import { ErrorState, formatDateTime, PageHeader } from "../shared/states";

const resultOptions = [{ value: "approved", label: "Aprovado" }, { value: "approved_with_restrictions", label: "Aprovado com restrições" }, { value: "rejected", label: "Reprovado" }];
export function ChecklistsPage() {
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const sentinel = useRef<HTMLDivElement>(null);
  const { tenantId, timeZone } = useBusinessContext();
  const dates = periodDates(search.period, search.from, search.to, timeZone);
  const unitId = search.unit_id ?? search.unit;
  const query = useInfiniteQuery({
    queryKey: ["checklists", tenantId, unitId, search.vehicle_id, search.inspector_user_id, search.result, dates.from, dates.to],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET("/checklists", { params: { query: { unit_id: unitId, vehicle_id: search.vehicle_id, inspector_user_id: search.inspector_user_id, result: search.result, from: dateTimeStart(dates.from, timeZone), to: dateTimeEnd(dates.to, timeZone), cursor: pageParam, limit: 20 } } })),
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
    const observer = new IntersectionObserver((entries) => { if (entries[0]?.isIntersecting && !fetchingNext) void fetchNext(); }, { rootMargin: "240px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasNext, fetchingNext, fetchNext]);
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const clearFilters = () => void navigate({ to: "/checklists", search: (previous) => ({ tenant: previous.tenant, unit: previous.unit, period: previous.period }) });
  return (
    <div>
      <PageHeader title="Vistorias" description="Checklists aceitos, com filtros preservados na URL e carregamento contínuo." actions={<Button variant="outline" disabled={exportExcel.isPending} onClick={() => exportExcel.mutate()}><FileSpreadsheet aria-hidden="true" />{exportExcel.isPending ? "Exportando…" : "Exportar Excel"}</Button>} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <FilterSelect id="checklist-result" label="Filtrar por resultado" value={search.result} allLabel="Todos os resultados" options={resultOptions} onChange={(result) => void navigate({ to: "/checklists", search: (previous) => ({ ...previous, result: result as typeof previous.result }) })} />
        {search.unit_id ? <Badge variant="secondary">Unidade: {search.unit_id}</Badge> : null}
        {search.vehicle_id ? <Badge variant="secondary">Veículo: {search.vehicle_id}</Badge> : null}
        {search.inspector_user_id ? <Badge variant="secondary">Operador: {search.inspector_user_id}</Badge> : null}
        {(search.result ?? search.unit_id ?? search.vehicle_id ?? search.inspector_user_id) ? <Button variant="ghost" size="sm" onClick={clearFilters}><FilterX aria-hidden="true" />Limpar filtros</Button> : null}
      </div>
      {query.isPending ? <div className="space-y-2" aria-label="Carregando vistorias">{Array.from({ length: 8 }, (_, index) => <Skeleton key={index} className="h-20 w-full" />)}</div> : query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : items.length === 0 ? <EmptyState icon={ClipboardCheck} title="Nenhuma vistoria encontrada" description="Não há checklists aceitos para os filtros e o período selecionados." action={<Button onClick={clearFilters}>Limpar filtros</Button>} /> : <>
        <Card className="overflow-hidden">
          <ul className="divide-y" aria-label="Vistorias">{items.map((item) => <li key={item.id}><Link to="/checklists/$id" params={{ id: item.id }} className="grid gap-3 p-4 hover:bg-accent/50 focus-visible:outline-2 focus-visible:outline-ring md:grid-cols-[1fr_auto] md:items-center"><div><div className="flex flex-wrap items-center gap-2"><span className="font-mono font-semibold tabular-nums">{item.vehicle_plate ?? "Veículo não identificado"}</span><StatusBadge status={item.result} /></div><p className="mt-1 text-sm text-muted-foreground">{item.unit_name ?? "Unidade não identificada"} · {item.inspector_name ?? "Inspetor não identificado"}</p></div><div className="text-sm md:text-right"><time dateTime={item.completed_at}>{formatDateTime(item.completed_at)}</time>{item.odometer_km !== undefined && item.odometer_km !== null ? <p className="font-mono text-xs text-muted-foreground tabular-nums">{new Intl.NumberFormat("pt-BR").format(item.odometer_km)} km</p> : null}</div></Link></li>)}</ul>
        </Card>
        <div ref={sentinel} className="flex min-h-16 items-center justify-center">{fetchingNext ? <Skeleton className="h-9 w-52" /> : hasNext ? <Button variant="outline" onClick={() => void query.fetchNextPage()}>Carregar mais vistorias</Button> : <p className="text-xs text-muted-foreground">Todas as {items.length} vistorias deste recorte foram carregadas.</p>}</div>
      </>}
    </div>
  );
}
