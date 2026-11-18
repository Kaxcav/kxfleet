/** Cartões de O.S. que outras telas mostram (detalhe do checklist e ficha do ativo), com ligação ao detalhe certo. */
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Badge, Button, Skeleton } from "ui";
import { opsApi, type ServiceOrderItem } from "../../../lib/ops-api";
import { useBusinessContext } from "../../shared/api";
import { friendlyError } from "../../shared/errors";
import { formatDateTime } from "../../shared/states";
import { appointmentCountLabel, KIND_LABELS, orderMarks, osErrorMessage, osTabValue, STEP_LABELS } from "./os-logic";

/** Abre a tela de Serviços já com o detalhe da O.S. aberto (o endereço leva o id da O.S.). */
export function OrderLink({ id, className, title, children }: { id: string; className?: string; title?: string; children: React.ReactNode }) {
  return <Link to="/modulos/servicos" search={(previous) => ({ ...previous, tab: osTabValue(id) })} className={className} title={title}>{children}</Link>;
}

/** O.S. do ativo (consulta por ativo). */
export function useVehicleOrders(vehicleIds: readonly string[]) {
  const { tenantId } = useBusinessContext();
  return useQuery({
    queryKey: ["os-by-vehicle", tenantId, ...vehicleIds],
    enabled: vehicleIds.length > 0,
    retry: false,
    queryFn: async (): Promise<ServiceOrderItem[]> => {
      const results = await Promise.all(vehicleIds.map((vehicleId) => opsApi.listServiceOrders({ vehicle_id: vehicleId })));
      const seen = new Map<string, ServiceOrderItem>();
      for (const result of results) for (const item of result.items) seen.set(item.id, item);
      return [...seen.values()].sort((a, b) => b.started_at.localeCompare(a.started_at));
    },
  });
}

/** Lista das O.S. criadas por um checklist: cada código abre o detalhe da O.S. certa. */
export function ChecklistOrdersList({ checklistId, vehicleIds, codes }: { checklistId: string; vehicleIds: readonly string[]; codes: readonly string[] }) {
  const orders = useVehicleOrders(vehicleIds);
  if (orders.isPending) return <div className="flex gap-2" role="status" aria-label="Carregando as O.S."><Skeleton className="h-10 w-32" /><Skeleton className="h-10 w-32" /></div>;
  const found = (orders.data ?? []).filter((order) => order.checklist_id === checklistId || codes.includes(order.code));
  const missing = codes.filter((code) => !found.some((order) => order.code === code));
  return <>
    <ul className="flex flex-wrap gap-2">
      {found.map((order) => <li key={order.id}><OrderLink id={order.id} className="inline-block rounded-md border px-3 py-2 font-mono text-sm font-semibold hover:bg-accent" title={`Abrir o detalhe da ${order.code}`}>{order.code}</OrderLink></li>)}
      {missing.map((code) => <li key={code} className="inline-block rounded-md border px-3 py-2 font-mono text-sm text-muted-foreground">{code}</li>)}
    </ul>
    {orders.error ? <p className="mt-2 text-xs text-muted-foreground" role="alert">Não foi possível abrir o detalhe das O.S. agora. {osErrorMessage(orders.error, "")} <Button variant="link" size="xs" onClick={() => void orders.refetch()}>Tentar novamente</Button></p> : null}
    {!orders.error && missing.length > 0 ? <p className="mt-2 text-xs text-muted-foreground">Alguma O.S. deste checklist não foi encontrada; ela pode ter sido vinculada a outra O.S.</p> : null}
  </>;
}

/** Conteúdo do cartão "Ordens de serviço (O.S.)" da ficha do ativo. */
export function VehicleOrdersList({ vehicleId }: { vehicleId: string }) {
  const orders = useVehicleOrders([vehicleId]);
  if (orders.isPending) return <div className="space-y-2" role="status" aria-label="Carregando as O.S."><Skeleton className="h-12 w-full" /><Skeleton className="h-12 w-full" /></div>;
  if (orders.error) return <p className="text-sm text-status-fail" role="alert">{friendlyError(orders.error)} <Button variant="link" size="xs" onClick={() => void orders.refetch()}>Tentar novamente</Button></p>;
  if (orders.data.length === 0) return <p className="text-sm text-muted-foreground">Nenhuma O.S. registrada para este ativo.</p>;
  return <ul className="space-y-3">{orders.data.map((order) => <li key={order.id}>
    <div className="flex flex-wrap items-center gap-2">
      <OrderLink id={order.id} className="font-mono text-sm font-semibold hover:underline" title={`Abrir o detalhe da ${order.code}`}>{order.code}</OrderLink>
      <Badge variant="secondary">{STEP_LABELS[order.step]}</Badge>
      <Badge variant={order.kind === "corrective" ? "destructive" : "outline"}>{KIND_LABELS[order.kind]}</Badge>
      {orderMarks(order).map((mark) => <Badge key={mark.key} variant={mark.key === "app" ? "outline" : "destructive"} title={mark.title}>{mark.label}</Badge>)}
    </div>
    <p className="mt-1 text-sm">{order.title}</p>
    <p className="text-xs text-muted-foreground">Aberta em {formatDateTime(order.started_at)} · Apontamentos: {appointmentCountLabel(order.appointments_open, order.appointments_total)}</p>
  </li>)}</ul>;
}
