import { useMemo, useState } from "react";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { FilterX, TriangleAlert } from "lucide-react";
import { Badge, Button, Checkbox, EmptyState, StatusBadge } from "ui";
import { api } from "../../lib/api";
import { useEnterpriseStore } from "../../lib/enterprise-lgpd";
import { dateTimeEnd, dateTimeStart, invalidateBusiness, periodDates, unwrap, useBusinessContext, type Nonconformity } from "../shared/api";
import { FilterSelect } from "../shared/filters";
import { ConfirmDialog } from "../shared/confirm-dialog";
import { friendlyError } from "../shared/errors";
import { humanizeCode, plural, SEVERITY_LABELS } from "../shared/labels";
import { notify } from "../shared/notify";
import { ErrorState, formatDateTime, PageHeader, PageSkeleton } from "../shared/states";
import { EnterpriseExcelGrid, type EnterpriseExcelGridColumn } from "../shared/enterprise-excel-grid";
import { TOUR } from "../treinamento/tour-ids";
import { invalidateOrders, useOsAccess } from "../modulos/os/os-data";
import { osTabValue } from "../modulos/os/os-logic";
import { notifyOrderCreated } from "../modulos/os/os-notify";
import { isNcWorkOrderConflict, ncCanCreateWorkOrder, ncItemLabel, ncWorkOrderErrorMessage, ncWorkOrderTitle } from "./nc-logic";

const severityOptions = (["low", "medium", "high", "critical"] as const).map((value) => ({ value, label: SEVERITY_LABELS[value] }));
const statusOptions = [{ value: "open", label: "Aberta" }, { value: "in_progress", label: "Em andamento" }, { value: "resolved", label: "Resolvida" }, { value: "dismissed", label: "Descartada" }];
type BatchAction = "work_order" | "resolved" | "dismissed";
interface BatchFailure { id: string; message: string; conflict?: boolean }
interface BatchResult { action: BatchAction; successes: string[]; orderIds: string[]; failures: BatchFailure[]; skipped: number }
const NC_ONE = "não conformidade";
const NC_MANY = "não conformidades";
const categoryText = (nc: Nonconformity) => (nc.nc_category_code ? humanizeCode(nc.nc_category_code) : "Sem categoria");
function eligibleForBatch(nc: Nonconformity, action: BatchAction): boolean {
  if (action === "resolved") return ["open", "in_progress"].includes(nc.status);
  if (action === "work_order") return ncCanCreateWorkOrder(nc);
  return nc.status === "open";
}

export function NcPage() {
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { canOperate } = useOsAccess();
  const { state: enterpriseState } = useEnterpriseStore();
  const sidebarCollapsed = enterpriseState.layout.sidebarStyle === "compact" || enterpriseState.layout.sidebarStyle === "floating";
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [dismissOpen, setDismissOpen] = useState(false);
  const [confirming, setConfirming] = useState<{ action: "work_order" | "resolved"; targets: Nonconformity[] } | undefined>();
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
      const result: BatchResult = { action, successes: [], orderIds: [], failures: [], skipped: targets.length - eligible.length };
      for (const nc of eligible) {
        try {
          if (action === "work_order") {
            const order = await unwrap(api.POST("/nonconformities/{id}/work-order", { params: { path: { id: nc.id } }, body: { title: ncWorkOrderTitle(nc), note: reason } }));
            result.orderIds.push(order.id);
          } else await unwrap(api.PATCH("/nonconformities/{id}", { params: { path: { id: nc.id } }, body: { status: action, note: reason } }));
          result.successes.push(nc.id);
        } catch (error) {
          const conflict = action === "work_order" && isNcWorkOrderConflict(error);
          result.failures.push({
            id: nc.id,
            message: action === "work_order" ? ncWorkOrderErrorMessage(error) : friendlyError(error, { fallback: "Não foi possível concluir a ação." }),
            conflict,
          });
        }
      }
      return result;
    },
    onSuccess: (result) => {
      const count = result.successes.length;
      const done = (n: number) => result.action === "work_order" ? plural(n, "ordem de serviço criada", "ordens de serviço criadas") : result.action === "resolved" ? plural(n, "não conformidade resolvida", "não conformidades resolvidas") : plural(n, "não conformidade descartada", "não conformidades descartadas");
      const openOrder = () => void navigate({ to: "/modulos/servicos", search: (previous) => ({ ...previous, tab: osTabValue(result.orderIds[0] ?? "") }) });
      if (result.failures.length === 0 && result.skipped === 0) {
        if (result.action === "work_order" && result.orderIds.length > 0) notifyOrderCreated(`${done(count)}. Já aparecem no quadro e em Serviços.`, result.orderIds.length === 1 ? openOrder : undefined);
        else notify.success(`${done(count)}.`);
      } else {
        const messages: string[] = [];
        if (count > 0) messages.push(done(count));
        if (result.skipped > 0) messages.push(`${result.skipped} ${result.skipped === 1 ? "não foi alterada" : "não foram alteradas"} porque a situação atual não permite`);
        if (result.failures.length > 0) {
          const reasons = [...new Set(result.failures.map((failure) => failure.message))].join(" ");
          messages.push(result.action === "work_order" ? `${plural(result.failures.length, "falhou", "falharam")}. ${reasons}` : `${plural(result.failures.length, "falhou", "falharam")}; tente de novo`);
        }
        notify.warning(`${messages.join(" · ")}.`);
      }
      setSelected(new Set(result.failures.filter((failure) => !failure.conflict).map((failure) => failure.id)));
      setConfirming(undefined);
      if (result.failures.length === 0) setDismissOpen(false);
    },
    onError: (error) => { setConfirming(undefined); notify.error(error, "Não foi possível concluir a ação."); },
    onSettled: () => { invalidateBusiness(queryClient); invalidateOrders(queryClient); },
  });
  const ask = (action: "work_order" | "resolved", targets: Nonconformity[]) => setConfirming({ action, targets });
  const toggle = (id: string) => setSelected((previous) => { const next = new Set(previous); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  
  const selectColumn: EnterpriseExcelGridColumn<Nonconformity> =
    // A caixinha de marcar serve à ação em lote na tela; não faz sentido ordenar, filtrar, agrupar nem exportar.
    { key: "select", label: "Selecionar", exportable: false, sortable: false, filterable: false, groupable: false, getValue: nc => selected.has(nc.id) ? "Sim" : "Não", renderCell: nc => <Checkbox checked={selected.has(nc.id)} onCheckedChange={() => toggle(nc.id)} aria-label={`Selecionar não conformidade ${ncItemLabel(nc)}`} /> };
  const columns: EnterpriseExcelGridColumn<Nonconformity>[] = [
    ...(canOperate ? [selectColumn] : []),
    { key: "severity", label: "Severidade", getValue: nc => nc.severity, renderCell: nc => <StatusBadge status={nc.severity} /> },
    { key: "status", label: "Situação", getValue: nc => nc.status, renderCell: nc => <StatusBadge status={nc.status} /> },
    { key: "item", label: "Item / Categoria", getValue: nc => ncItemLabel(nc), renderCell: nc => <div><Link to="/checklists/$id" params={{ id: nc.checklist_id }} className="font-medium hover:underline">{ncItemLabel(nc)}</Link><p className="text-xs text-muted-foreground">{categoryText(nc)}</p></div> },
    { key: "vehicle", label: "Ativo", getValue: nc => nc.vehicle_plate ?? nc.vehicle_id, renderCell: nc => <span className="font-mono font-semibold tabular-nums">{nc.vehicle_plate ?? nc.vehicle_id}</span> },
    { key: "created", label: "Abertura", getValue: nc => nc.created_at, renderCell: nc => <time dateTime={nc.created_at}>{formatDateTime(nc.created_at)}</time> },
    { key: "actions", label: "Ações", getValue: () => "", renderCell: nc => <div className="flex gap-1">{canOperate && ncCanCreateWorkOrder(nc) ? <Button size="sm" variant="outline" onClick={() => ask("work_order", [nc])}>Criar O.S.</Button> : null}{canOperate && ["open", "in_progress"].includes(nc.status) ? <Button size="sm" variant="ghost" onClick={() => ask("resolved", [nc])}>Resolver</Button> : null}<Button size="sm" variant="ghost" asChild><Link to="/checklists/$id" params={{ id: nc.checklist_id }}>Abrir checklist</Link></Button></div> }
  ];

  const clearFilters = () => void navigate({ to: "/nao-conformidades", search: (previous) => ({ tenant: previous.tenant, unit: previous.unit, period: previous.period }) });
  const hasSelection = canOperate && selectedItems.length > 0;
  const disableWorkOrder = mutation.isPending || selectedItems.some((item) => !ncCanCreateWorkOrder(item));
  const disableResolve = mutation.isPending || selectedItems.every((item) => !["open", "in_progress"].includes(item.status));
  const disableDismiss = mutation.isPending || selectedItems.some((item) => item.status !== "open");

  return <div className={hasSelection ? "pb-28 sm:pb-24" : undefined}>
    <PageHeader title="Não conformidades" description="Trate cada não conformidade ou várias de uma vez, sem perder o vínculo com a evidência do checklist." />
    <div className="mb-4 flex flex-wrap items-center gap-2" data-tour={TOUR.ncFiltros}><FilterSelect id="nc-status" label="Filtrar não conformidade por situação" value={search.status} allLabel="Todas as situações" options={statusOptions} onChange={(status) => void navigate({ to: "/nao-conformidades", search: (previous) => ({ ...previous, status: status as typeof previous.status }) })} /><FilterSelect id="nc-severity" label="Filtrar não conformidade por severidade" value={search.severity} allLabel="Todas as severidades" options={severityOptions} onChange={(severity) => void navigate({ to: "/nao-conformidades", search: (previous) => ({ ...previous, severity: severity as typeof previous.severity }) })} />{search.unit_id ? <Badge variant="secondary">Filial filtrada</Badge> : null}{search.vehicle_id ? <Badge variant="secondary">Ativo filtrado</Badge> : null}{search.nc_category_id ? <Badge variant="secondary">Categoria filtrada</Badge> : null}<Button variant="ghost" size="sm" onClick={clearFilters}><FilterX aria-hidden="true" />Limpar filtros</Button></div>
    {query.isPending ? <PageSkeleton cards={2} /> : query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : items.length === 0 ? <EmptyState icon={TriangleAlert} title="Nenhuma não conformidade com esses filtros" description="Tente outros filtros ou limpe-os para ver todas as não conformidades." action={<Button onClick={clearFilters}>Limpar filtros</Button>} /> : <>
      <div data-tour={TOUR.ncLista}>
      <EnterpriseExcelGrid
        title="Controle de não conformidades"
        moduleName="Não conformidades"
        rows={items}
        columns={columns}
        getRowId={nc => nc.id}
        emptyMessage="Nenhuma não conformidade encontrada."
        hasMore={query.hasNextPage}
        loadingMore={query.isFetchingNextPage}
        onLoadMore={() => query.fetchNextPage()}
        extraToolbarActions={canOperate ? <Button size="sm" variant="outline" onClick={() => setSelected(selectedItems.length === items.length ? new Set() : new Set(items.map((item) => item.id)))}>{selectedItems.length === items.length ? "Desmarcar todas" : "Marcar todas"}</Button> : undefined}
      />
      </div></>}
    {hasSelection ? (
      <div
        className={`pointer-events-none fixed inset-x-4 bottom-4 z-40 flex justify-center ${
          sidebarCollapsed ? "lg:left-20 lg:right-6" : "lg:left-64 lg:right-6"
        }`}
      >
        <div
          role="region"
          aria-label="Ações em lote"
          className="pointer-events-auto flex w-full max-w-4xl flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/40 bg-card/95 px-4 py-3 shadow-lg backdrop-blur"
        >
          <strong className="mr-2 text-sm" role="status" aria-live="polite">
            {selectedItems.length} {selectedItems.length === 1 ? "selecionada" : "selecionadas"}
          </strong>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="inline-flex"
              title={!mutation.isPending && disableWorkOrder ? "Só não conformidades abertas e ainda sem O.S. podem gerar O.S." : undefined}
            >
              <Button type="button" size="sm" disabled={disableWorkOrder} onClick={() => ask("work_order", selectedItems)}>
                Criar O.S.
              </Button>
            </span>
            <span
              className="inline-flex"
              title={!mutation.isPending && disableResolve ? "Selecione pelo menos uma não conformidade aberta ou em andamento." : undefined}
            >
              <Button type="button" size="sm" variant="outline" disabled={disableResolve} onClick={() => ask("resolved", selectedItems)}>
                Resolver
              </Button>
            </span>
            <span
              className="inline-flex"
              title={!mutation.isPending && disableDismiss ? "Só não conformidades abertas podem ser descartadas." : undefined}
            >
              <Button type="button" size="sm" variant="outline" disabled={disableDismiss} onClick={() => setDismissOpen(true)}>
                Descartar com motivo
              </Button>
            </span>
            <Button type="button" size="sm" variant="ghost" disabled={mutation.isPending} onClick={() => setSelected(new Set())}>
              Limpar seleção
            </Button>
          </div>
        </div>
      </div>
    ) : null}
    <ConfirmDialog open={dismissOpen} onOpenChange={setDismissOpen} variant="reason" title={`Descartar ${plural(selectedItems.length, NC_ONE, NC_MANY)}?`} description="O motivo é obrigatório e fica registrado no histórico de ações." reasonLabel="Motivo do descarte" reasonPlaceholder="Explique por que não é preciso tratar estas não conformidades" confirmLabel="Descartar" pending={mutation.isPending} onConfirm={(reason) => mutation.mutate({ action: "dismissed", targets: selectedItems, reason })} />
    <ConfirmDialog open={confirming !== undefined} onOpenChange={(next) => { if (!next) setConfirming(undefined); }} tone="default" variant={confirming?.action === "resolved" ? "reason" : "simple"} reasonLabel="Como foi resolvida?" reasonPlaceholder="Ex.: lâmpada de freio trocada e testada" title={confirming?.action === "work_order" ? `Criar ${plural(confirming.targets.length, "ordem de serviço", "ordens de serviço")}?` : `Marcar ${plural(confirming?.targets.length ?? 0, NC_ONE, NC_MANY)} como ${confirming?.targets.length === 1 ? "resolvida" : "resolvidas"}?`} description={confirming?.action === "work_order" ? "Será criada uma Ordem de Serviço (O.S.) para cada não conformidade aberta. As que não estão abertas são ignoradas, e uma não conformidade que já tem O.S. não ganha outra." : "Diga como foi resolvida: o texto fica gravado em cada não conformidade e no histórico. As que já estão resolvidas ou descartadas são ignoradas."} confirmLabel={confirming?.action === "work_order" ? "Criar O.S." : "Marcar como resolvida"} pending={mutation.isPending} onConfirm={(reason) => { if (confirming) mutation.mutate({ action: confirming.action, targets: confirming.targets, reason: confirming.action === "resolved" ? reason : undefined }); }} />
  </div>;
}