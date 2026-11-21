import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, AlertDescription, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, EmptyState, Input, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "ui";
import { Truck } from "lucide-react";
import { preventiveApi, type PreventiveRow } from "../../../lib/ops/preventive-api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { notify } from "../../shared/notify";
import { ErrorState } from "../../shared/states";
import {
  buildRecordBody, errorText, filterRows, formatKm, formatLast, formatNext, formatRemaining, hasLastRecord,
  liveRecordErrors, localToday, recordToForm, resolveRowOrderActions, STATUS_COLORS, STATUS_LABELS, STATUS_ORDER, validateRecord, type StatusFilter,
} from "./logic";
import { Field, FormErrors, ListSkeleton, PLANS_KEY, StatusPill } from "./shared";
import { OVERVIEW_KEY, RulerPanel } from "./ruler-panel";

const rowKey = (row: PreventiveRow) => `${row.vehicle_id}:${row.plan_id}`;

function RecordDialog({ row, onClose }: { row: PreventiveRow; onClose(): void }) {
  const queryClient = useQueryClient();
  const editing = hasLastRecord(row);
  const plans = useQuery({ queryKey: [PLANS_KEY], queryFn: preventiveApi.listPlans, staleTime: 30_000 });
  const kmRequired = plans.data?.items.find((plan) => plan.id === row.plan_id)?.intervals.some((interval) => interval.unit === "km") ?? false;
  const [form, setForm] = useState(() => recordToForm(row));
  const [errors, setErrors] = useState<string[]>([]);
  const save = useMutation({
    mutationFn: () => preventiveApi.createRecord(buildRecordBody(row.vehicle_id, row.plan_id, form)),
    onSuccess: () => {
      notify.success(editing ? `Última preventiva de ${row.vehicle_plate} corrigida.` : `Última preventiva de ${row.vehicle_plate} registrada.`);
      void queryClient.invalidateQueries({ queryKey: [OVERVIEW_KEY] });
      onClose();
    },
    onError: (error) => setErrors([errorText(error, editing ? "Não foi possível corrigir a última preventiva." : "Não foi possível registrar a última preventiva.")]),
  });
  const today = localToday();
  const shownErrors = [...new Set([...liveRecordErrors(form, today, row.current_km), ...errors])];
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const found = validateRecord(form, localToday(), kmRequired, row.current_km);
    setErrors(found);
    if (found.length === 0) save.mutate();
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !save.isPending) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{editing ? "Corrigir última preventiva" : "Registrar última preventiva"}</DialogTitle>
            <DialogDescription>Ativo {row.vehicle_plate} · {row.plan_name} · Odômetro atual: {formatKm(row.current_km)}</DialogDescription>
          </DialogHeader>
          <Field label="Data da última preventiva" htmlFor="rec-data">
            <Input id="rec-data" type="date" max={today} value={form.doneAt} onChange={(event) => { setForm({ ...form, doneAt: event.target.value }); setErrors([]); }} />
          </Field>
          <Field label={kmRequired ? "KM da última preventiva" : "KM da última preventiva (opcional)"} htmlFor="rec-km">
            <Input id="rec-km" inputMode="numeric" value={form.km} onChange={(event) => { setForm({ ...form, km: event.target.value }); setErrors([]); }} />
          </Field>
          <FormErrors errors={shownErrors} />
          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>Cancelar</Button>
            <Button type="submit" disabled={save.isPending}>{save.isPending ? "Salvando…" : editing ? "Salvar" : "Registrar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function FleetTab({ canOperate }: { canOperate: boolean }) {
  const queryClient = useQueryClient();
  const overview = useQuery({ queryKey: [OVERVIEW_KEY], queryFn: preventiveApi.overview });
  const [filter, setFilter] = useState<StatusFilter>("todos");
  const [search, setSearch] = useState("");
  const [recordFor, setRecordFor] = useState<PreventiveRow | null>(null);
  const [orderFor, setOrderFor] = useState<{ key: string; mode: "create" | "link"; linkOrderId?: string; linkOrderCode?: string } | null>(null);
  const [orderError, setOrderError] = useState("");

  const target = overview.data?.ruler.find((row) => orderFor && rowKey(row) === orderFor.key) ?? null;
  const order = useMutation({
    mutationFn: (input: { row: PreventiveRow; linkOrderId?: string }) =>
      preventiveApi.createOrder({
        vehicle_id: input.row.vehicle_id,
        plan_id: input.row.plan_id,
        ...(input.linkOrderId ? { link_order_id: input.linkOrderId } : {}),
      }),
    onSuccess: (result) => {
      setOrderFor(null);
      setOrderError("");
      notify.success(result.linked
        ? `Apontamentos do plano vinculados à O.S. ${result.order.code} (${result.appointments_created}).`
        : `O.S. ${result.order.code} criada com ${result.appointments_created} ${result.appointments_created === 1 ? "apontamento" : "apontamentos"}.`);
      void queryClient.invalidateQueries({ queryKey: [OVERVIEW_KEY] });
    },
    onError: (error) => {
      setOrderFor(null);
      setOrderError(errorText(error, "Não foi possível abrir a O.S. de preventiva."));
      void queryClient.invalidateQueries({ queryKey: [OVERVIEW_KEY] });
    },
  });

  if (overview.isPending) return <ListSkeleton label="Carregando a frota" />;
  if (overview.isError) return <ErrorState error={overview.error} onRetry={() => void overview.refetch()} />;
  const { ruler, counts, settings, vehicle_open_orders: vehicleOpenOrders } = overview.data;
  const rows = filterRows(ruler, filter, search);

  return (
    <div className="space-y-6">
      <div role="group" aria-label="Filtrar por situação" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {STATUS_ORDER.map((status) => {
          const active = filter === status;
          return (
            <button key={status} type="button" aria-pressed={active} onClick={() => setFilter(active ? "todos" : status)}
              className={`rounded-lg border bg-card p-3 text-left outline-none transition focus-visible:ring-[3px] focus-visible:ring-ring/50 ${active ? "ring-2 ring-primary" : "hover:bg-accent"}`}>
              <span className="flex items-center gap-2 text-sm text-muted-foreground">
                <span aria-hidden="true" className="size-2.5 rounded-full" style={{ backgroundColor: STATUS_COLORS[status] }} />
                {STATUS_LABELS[status]}
              </span>
              <span className="mt-1 block text-2xl font-semibold">{counts[status]}</span>
            </button>
          );
        })}
      </div>

      <RulerPanel key={JSON.stringify(settings)} settings={settings} canOperate={canOperate} />

      {orderError ? (
        <Alert variant="destructive" role="alert"><AlertDescription>{orderError}</AlertDescription></Alert>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="frota-busca" className="sr-only">Buscar ativo ou plano</label>
        <Input id="frota-busca" className="max-w-xs" placeholder="Buscar ativo ou plano" value={search} onChange={(event) => setSearch(event.target.value)} />
        {filter !== "todos" ? <Button type="button" variant="ghost" size="sm" onClick={() => setFilter("todos")}>Limpar filtro: {STATUS_LABELS[filter]}</Button> : null}
      </div>

      {ruler.length === 0 ? (
        <EmptyState icon={Truck} title="Nenhum ativo com plano de preventiva" description="Cadastre um plano na aba Planos. Os ativos que ele alcança aparecem aqui." />
      ) : rows.length === 0 ? (
        <EmptyState icon={Truck} title="Nenhum ativo nesta busca" description="Troque a situação ou o texto da busca." />
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Placa</TableHead><TableHead>Frota</TableHead><TableHead>Filial</TableHead><TableHead>Plano</TableHead>
                <TableHead>KM atual</TableHead><TableHead>Última (data/KM)</TableHead><TableHead>Próxima (KM/data)</TableHead>
                <TableHead>Restante</TableHead><TableHead>Situação</TableHead>{canOperate ? <TableHead>Ação</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const actions = resolveRowOrderActions(row, ruler, vehicleOpenOrders);
                return (
                  <TableRow key={rowKey(row)}>
                    <TableCell className="font-medium">{row.vehicle_plate}</TableCell>
                    <TableCell>{row.fleet_number || "—"}</TableCell>
                    <TableCell>{row.unit_name || "—"}</TableCell>
                    <TableCell>{row.plan_name}</TableCell>
                    <TableCell>{formatKm(row.current_km)}</TableCell>
                    <TableCell>{formatLast(row.last_done_date, row.last_done_km)}</TableCell>
                    <TableCell>{formatNext(row.next_km, row.next_date)}</TableCell>
                    <TableCell>{formatRemaining(row)}</TableCell>
                    <TableCell>
                      <StatusPill status={row.status} />
                      {actions.ownOrderCode ? <span className="block text-xs text-muted-foreground">O.S. {actions.ownOrderCode}</span> : null}
                    </TableCell>
                    {canOperate ? (
                      <TableCell>
                        {row.status === "sem_historico" && !hasLastRecord(row) ? (
                          <Button type="button" size="sm" variant="outline" onClick={() => setRecordFor(row)}>Registrar última preventiva</Button>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {actions.canCreateNewOrder ? (
                              <Button type="button" size="sm" variant="outline" onClick={() => setOrderFor({ key: rowKey(row), mode: "create" })}>Criar nova O.S</Button>
                            ) : null}
                            {actions.linkableOrder ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => setOrderFor({
                                  key: rowKey(row),
                                  mode: "link",
                                  linkOrderId: actions.linkableOrder?.id,
                                  linkOrderCode: actions.linkableOrder?.code,
                                })}
                              >
                                Vincular a O.S existente
                              </Button>
                            ) : null}
                            <Button type="button" size="sm" variant="outline" onClick={() => setRecordFor(row)}>Corrigir última preventiva</Button>
                          </div>
                        )}
                      </TableCell>
                    ) : null}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      {recordFor ? <RecordDialog key={rowKey(recordFor)} row={recordFor} onClose={() => setRecordFor(null)} /> : null}
      <ConfirmDialog
        open={orderFor !== null && target !== null}
        onOpenChange={(open) => { if (!open) setOrderFor(null); }}
        tone="default"
        pending={order.isPending}
        title={orderFor?.mode === "link" ? "Vincular a O.S existente?" : "Criar nova O.S de preventiva?"}
        description={target ? (orderFor?.mode === "link"
          ? `Os apontamentos do plano ${target.plan_name} serão acrescentados à O.S. ${orderFor.linkOrderCode ?? ""} do ativo ${target.vehicle_plate}.`
          : `Será aberta uma O.S. de preventiva para o ativo ${target.vehicle_plate} com os apontamentos do plano ${target.plan_name}.`) : ""}
        confirmLabel={orderFor?.mode === "link" ? "Vincular" : "Criar O.S."}
        onConfirm={() => {
          if (target && orderFor) {
            setOrderError("");
            order.mutate({ row: target, linkOrderId: orderFor.mode === "link" ? orderFor.linkOrderId : undefined });
          }
        }}
      />
    </div>
  );
}
