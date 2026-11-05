import { useMemo, useState } from "react";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { type CellContext, type ColumnDef, type HeaderContext } from "@tanstack/react-table";
import { FilterX, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Badge, Button, Checkbox, DataTableVirtual, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, EmptyState, Label, StatusBadge } from "ui";
import { api } from "../../lib/api";
import { dateTimeEnd, dateTimeStart, invalidateBusiness, periodDates, unwrap, useBusinessContext, type Nonconformity } from "../shared/api";
import { FilterSelect } from "../shared/filters";
import { ErrorState, formatDateTime, PageHeader, PageSkeleton } from "../shared/states";

const severityOptions = [{ value: "low", label: "Baixa" }, { value: "medium", label: "Média" }, { value: "high", label: "Alta" }, { value: "critical", label: "Crítica" }];
const statusOptions = [{ value: "open", label: "Aberta" }, { value: "in_progress", label: "Em andamento" }, { value: "resolved", label: "Resolvida" }, { value: "dismissed", label: "Descartada" }];
type BatchAction = "work_order" | "resolved" | "dismissed";
interface BatchFailure { id: string; message: string }
interface BatchResult { action: BatchAction; successes: string[]; failures: BatchFailure[]; skipped: number }
function eligibleForBatch(nc: Nonconformity, action: BatchAction): boolean {
  if (action === "resolved") return ["open", "in_progress"].includes(nc.status);
  return nc.status === "open";
}
interface NcSelectionMeta {
  items: Nonconformity[];
  selected: Set<string>;
  selectedItems: Nonconformity[];
  toggle(id: string): void;
  selectAll(): void;
}
type NcContext = CellContext<Nonconformity, unknown> | HeaderContext<Nonconformity, unknown>;
function selection(context: NcContext): NcSelectionMeta | undefined {
  const meta = context.table.options.meta as { ncSelection?: NcSelectionMeta } | undefined;
  return meta?.ncSelection;
}

export function NcPage() {
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [dismissOpen, setDismissOpen] = useState(false);
  const [note, setNote] = useState("");
  const { tenantId, timeZone } = useBusinessContext();
  const unitId = search.unit_id ?? search.unit;
  const dates = periodDates(search.period, search.from, search.to, timeZone);
  const query = useInfiniteQuery({
    queryKey: ["ncs", tenantId, unitId, search.status, search.severity, search.vehicle_id, search.nc_category_id, dates.from, dates.to],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET("/nonconformities", { params: { query: { unit_id: unitId, status: search.status as Nonconformity["status"] | undefined, severity: search.severity, vehicle_id: search.vehicle_id, nc_category_id: search.nc_category_id, from: dateTimeStart(dates.from, timeZone), to: dateTimeEnd(dates.to, timeZone), cursor: pageParam, limit: 100 } } })),
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
  });
  const items = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data]);
  const selectedItems = useMemo(() => items.filter((item) => selected.has(item.id)), [items, selected]);
  const mutation = useMutation({
    mutationFn: async ({ action, targets, reason }: { action: BatchAction; targets: Nonconformity[]; reason?: string }): Promise<BatchResult> => {
      const eligible = targets.filter((nc) => eligibleForBatch(nc, action));
      const result: BatchResult = { action, successes: [], failures: [], skipped: targets.length - eligible.length };
      for (const nc of eligible) {
        try {
          if (action === "work_order") await unwrap(api.POST("/nonconformities/{id}/work-order", { params: { path: { id: nc.id } }, body: { title: `Correção de ${nc.item_code.replaceAll("_", " ")} — ${nc.vehicle_plate ?? nc.vehicle_id}`, note: reason } }));
          else await unwrap(api.PATCH("/nonconformities/{id}", { params: { path: { id: nc.id } }, body: { status: action, note: reason } }));
          result.successes.push(nc.id);
        } catch (error) {
          result.failures.push({ id: nc.id, message: error instanceof Error ? error.message : "Falha desconhecida" });
        }
      }
      return result;
    },
    onSuccess: (result) => {
      const count = result.successes.length;
      if (result.failures.length === 0 && result.skipped === 0) {
        toast.success(result.action === "work_order" ? `${count} OS criada(s).` : result.action === "resolved" ? "NCs resolvidas." : "NCs descartadas.");
      } else {
        const messages: string[] = [];
        if (count > 0) messages.push(result.action === "work_order" ? `${count} OS criada(s)` : result.action === "resolved" ? `${count} NC(s) resolvida(s)` : `${count} NC(s) descartada(s)`);
        if (result.skipped > 0) messages.push(`${result.skipped} ignorada(s) por estado`);
        if (result.failures.length > 0) messages.push(`${result.failures.length} falha(s): ${result.failures.map((failure) => `${failure.id} (${failure.message})`).join(", ")}`);
        toast.warning(messages.join(" · "));
      }
      setSelected(new Set(result.failures.map((failure) => failure.id)));
      if (result.failures.length === 0) {
        setDismissOpen(false);
        setNote("");
      }
    },
    onError: (error) => toast.error(error.message),
    onSettled: () => invalidateBusiness(queryClient),
  });
  const mutate = mutation.mutate;
  const toggle = (id: string) => setSelected((previous) => { const next = new Set(previous); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const columns = useMemo<ColumnDef<Nonconformity>[]>(() => [
    { id: "select", size: 48, header: (info) => { const state = selection(info); return state ? <Checkbox aria-label="Selecionar todas as NCs" checked={state.items.length > 0 && state.selectedItems.length === state.items.length} onCheckedChange={state.selectAll} /> : null; }, cell: (info) => { const state = selection(info); return state ? <Checkbox aria-label={`Selecionar NC ${info.row.original.item_code}`} checked={state.selected.has(info.row.original.id)} onCheckedChange={() => state.toggle(info.row.original.id)} /> : null; } },
    { id: "vehicle", size: 130, accessorFn: (row): unknown => row.vehicle_plate, header: "Veículo", cell: (info) => <span className="font-mono font-semibold tabular-nums">{String(info.getValue() ?? info.row.original.vehicle_id)}</span> },
    { id: "item", size: 210, accessorFn: (row): unknown => row.item_code, header: "Não conformidade", cell: (info) => <div><Link to="/checklists/$id" params={{ id: info.row.original.checklist_id }} className="font-medium hover:underline">{String(info.getValue()).replaceAll("_", " ")}</Link><p className="text-xs text-muted-foreground">{info.row.original.nc_category_code ?? "Sem categoria"}</p></div> },
    { id: "severity", size: 105, accessorFn: (row): unknown => row.severity, header: "Severidade", cell: (info) => <StatusBadge status={info.getValue() as Nonconformity["severity"]} /> },
    { id: "status", size: 135, accessorFn: (row): unknown => row.status, header: "Status", cell: (info) => <StatusBadge status={info.getValue() as Nonconformity["status"]} /> },
    { id: "created", size: 150, accessorFn: (row): unknown => row.created_at, header: "Abertura", cell: (info) => <time dateTime={String(info.getValue())}>{formatDateTime(String(info.getValue()))}</time> },
    { id: "actions", size: 220, header: "Ações", cell: ({ row }) => <div className="flex flex-wrap gap-1">{row.original.status === "open" ? <Button size="sm" variant="outline" onClick={() => mutate({ action: "work_order", targets: [row.original] })}>Criar OS</Button> : null}{["open", "in_progress"].includes(row.original.status) ? <Button size="sm" variant="ghost" onClick={() => mutate({ action: "resolved", targets: [row.original] })}>Resolver</Button> : null}<Button size="sm" variant="ghost" asChild><Link to="/checklists/$id" params={{ id: row.original.checklist_id }}>Abrir checklist</Link></Button></div> },
  ], [mutate]);
  const clearFilters = () => void navigate({ to: "/nao-conformidades", search: (previous) => ({ tenant: previous.tenant, unit: previous.unit, period: previous.period }) });
  const runDismiss = () => { if (!note.trim()) return; mutation.mutate({ action: "dismissed", targets: selectedItems, reason: note.trim() }); };
  return <div>
    <PageHeader title="Não conformidades" description="Trate desvios individualmente ou em lote, mantendo o vínculo com a evidência da vistoria." />
    <div className="mb-4 flex flex-wrap items-center gap-2"><FilterSelect id="nc-status" label="Filtrar NC por status" value={search.status} allLabel="Todos os status" options={statusOptions} onChange={(status) => void navigate({ to: "/nao-conformidades", search: (previous) => ({ ...previous, status: status as typeof previous.status }) })} /><FilterSelect id="nc-severity" label="Filtrar NC por severidade" value={search.severity} allLabel="Todas as severidades" options={severityOptions} onChange={(severity) => void navigate({ to: "/nao-conformidades", search: (previous) => ({ ...previous, severity: severity as typeof previous.severity }) })} />{search.unit_id ? <Badge variant="secondary">Unidade: {search.unit_id}</Badge> : null}{search.vehicle_id ? <Badge variant="secondary">Veículo: {search.vehicle_id}</Badge> : null}{search.nc_category_id ? <Badge variant="secondary">Categoria: {search.nc_category_id}</Badge> : null}<Button variant="ghost" size="sm" onClick={clearFilters}><FilterX aria-hidden="true" />Limpar filtros</Button></div>
    {selectedItems.length > 0 ? <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border bg-card p-3" role="region" aria-label="Ações em lote"><strong className="mr-2 text-sm">{selectedItems.length} selecionada(s)</strong><Button size="sm" disabled={mutation.isPending || selectedItems.some((item) => item.status !== "open")} onClick={() => mutation.mutate({ action: "work_order", targets: selectedItems })}>Criar OS</Button><Button size="sm" variant="outline" disabled={mutation.isPending || selectedItems.every((item) => !["open", "in_progress"].includes(item.status))} onClick={() => mutation.mutate({ action: "resolved", targets: selectedItems })}>Resolver</Button><Button size="sm" variant="outline" disabled={mutation.isPending || selectedItems.some((item) => item.status !== "open")} onClick={() => setDismissOpen(true)}>Descartar com motivo</Button></div> : null}
    {query.isPending ? <PageSkeleton cards={2} /> : query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : items.length === 0 ? <EmptyState icon={TriangleAlert} title="Nenhuma NC neste recorte" description="Não há não conformidades com os filtros selecionados." action={<Button onClick={clearFilters}>Limpar filtros</Button>} /> : <><DataTableVirtual data={items} columns={columns} meta={{ ncSelection: { items, selected, selectedItems, toggle, selectAll: () => setSelected(selectedItems.length === items.length ? new Set() : new Set(items.map((item) => item.id))) } }} getRowId={(item) => item.id} emptyMessage="Nenhuma NC encontrada." />{query.hasNextPage ? <div className="mt-4 text-center"><Button variant="outline" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>{query.isFetchingNextPage ? "Carregando…" : "Carregar mais NCs"}</Button></div> : null}</>}
    <Dialog open={dismissOpen} onOpenChange={setDismissOpen}><DialogContent><DialogHeader><DialogTitle>Descartar NCs selecionadas</DialogTitle><DialogDescription>O motivo é obrigatório e ficará registrado na trilha de auditoria.</DialogDescription></DialogHeader><div><Label htmlFor="dismiss-note">Motivo do descarte</Label><textarea id="dismiss-note" className="mt-2 min-h-28 w-full rounded-md border bg-transparent p-3 text-sm focus-visible:outline-2 focus-visible:outline-ring" value={note} onChange={(event) => setNote(event.target.value)} placeholder="Explique por que estas NCs não exigem tratativa" /></div><DialogFooter><Button variant="outline" onClick={() => setDismissOpen(false)}>Cancelar</Button><Button variant="destructive" disabled={!note.trim() || mutation.isPending} onClick={runDismiss}>Descartar NCs</Button></DialogFooter></DialogContent></Dialog>
  </div>;
}
