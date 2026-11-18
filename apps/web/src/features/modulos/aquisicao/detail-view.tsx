import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, Send, UserCheck, UserMinus } from "lucide-react";
import {
  Alert, AlertDescription, AlertTitle, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Dialog, DialogContent,
  DialogDescription, DialogFooter, DialogHeader, DialogTitle, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "ui";
import { acquisitionApi, type AcqDetail } from "../../../lib/ops/acquisition-api";
import { useBusinessContext } from "../../shared/api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { ErrorState, formatDateTime, PageSkeleton } from "../../shared/states";
import { useOsAccess } from "../os/os-data";
import { actionRules, cancelBanner, FALLBACK_PHASES, originLabel, phaseLabel, phaseStripState, priorityLabel } from "./acquisition-logic";
import { ApprovalBlock, ApprovalHistory } from "./approval-block";
import { ChatSection } from "./chat-section";
import { OrdersSection } from "./orders-section";
import { PrepSection } from "./prep-section";
import { QuoteMap } from "./quote-map";
import { useAcqAction, useDetail, useResponsibles } from "./use-acquisition";

function LinkOrderDialog({ detail, open, onOpenChange }: { detail: AcqDetail; open: boolean; onOpenChange(open: boolean): void }) {
  const { tenantId } = useBusinessContext();
  const [orderId, setOrderId] = useState("");
  const orders = useQuery({ queryKey: ["acq-open-orders", tenantId, detail.vehicle_id], enabled: open, queryFn: () => acquisitionApi.openServiceOrders({ vehicle_id: detail.vehicle_id || undefined }) });
  const link = useAcqAction(detail.id, () => acquisitionApi.linkServiceOrder(detail.id, orderId), { success: "Cotação vinculada à O.S.", error: "Não foi possível vincular a O.S." }, () => { setOrderId(""); onOpenChange(false); });
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent>
    <DialogHeader><DialogTitle>Vincular O.S.</DialogTitle><DialogDescription>Escolha a O.S. em andamento a que esta cotação pertence.</DialogDescription></DialogHeader>
    <div><Label htmlFor="acq-link-os">O.S. em andamento</Label>
      <Select value={orderId} onValueChange={setOrderId}><SelectTrigger id="acq-link-os" className="mt-2 w-full"><SelectValue placeholder={orders.isPending ? "Carregando…" : "Escolha a O.S."} /></SelectTrigger>
        <SelectContent>{(orders.data?.items ?? []).map((order) => <SelectItem key={order.id} value={order.id}>{order.code} · {order.vehicle_plate}{order.title ? ` · ${order.title}` : ""}</SelectItem>)}</SelectContent></Select>
      {orders.error ? <p role="alert" className="mt-2 text-sm text-destructive">Não foi possível carregar as O.S. em andamento.</p> : null}
      {orders.data && orders.data.items.length === 0 ? <p role="status" className="mt-2 text-sm text-muted-foreground">Nenhuma O.S. em andamento.</p> : null}</div>
    <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button><Button disabled={orderId === "" || link.isPending} onClick={() => link.mutate(undefined)}>{link.isPending ? "Vinculando…" : "Vincular O.S."}</Button></DialogFooter>
  </DialogContent></Dialog>;
}

export function DetailView({ id, onBack }: { id: string; onBack(): void }) {
  const query = useDetail(id);
  const { canOperate } = useOsAccess();
  const detail = query.data;
  const rules = detail ? actionRules(detail, canOperate) : undefined;
  const responsibles = useResponsibles(Boolean(rules?.canSetOwner));
  const [linkOpen, setLinkOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);

  const assume = useAcqAction(id, () => acquisitionApi.assume(id), { success: "Você assumiu esta cotação.", error: "Não foi possível assumir a cotação." });
  const setOwner = useAcqAction(id, (userId: string) => acquisitionApi.setOwner(id, userId), { success: "Responsável atualizado.", error: "Não foi possível mudar o responsável." });
  const cancel = useAcqAction(id, (reason: string) => acquisitionApi.cancel(id, reason), { success: "Cotação cancelada.", error: "Não foi possível cancelar a cotação." }, () => setCancelOpen(false));
  const move = useAcqAction(id, (phase: "2_quoting" | "3_technical_approval") => acquisitionApi.movePhase(id, phase),
    { success: (phase) => `Cotação enviada para ${phase === "2_quoting" ? "cotação" : "aprovação"}.`, error: "Não foi possível enviar a cotação." });

  const back = <Button variant="ghost" size="sm" onClick={onBack}><ArrowLeft aria-hidden="true" />Voltar para as cotações</Button>;
  if (query.isPending) return <div className="space-y-4">{back}<PageSkeleton cards={2} /></div>;
  if (query.error || !detail || !rules) return <div className="space-y-4">{back}<ErrorState error={query.error} onRetry={() => void query.refetch()} /></div>;

  const currentIndex = FALLBACK_PHASES.findIndex((phase) => phase.key === detail.phase);
  const asset = [detail.vehicle_plate, detail.vehicle_fleet, detail.vehicle_model].filter(Boolean).join(" · ");
  return <div className="space-y-6">
    {back}
    <Card>
      <CardHeader><div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between"><div>
        <CardTitle className="text-xl"><span className="font-mono">{detail.code}</span>{detail.title ? ` · ${detail.title}` : ""}</CardTitle>
        <CardDescription>{asset || "Sem ativo"}{detail.unit_name ? ` · ${detail.unit_name}` : ""} · criada em {formatDateTime(detail.created_at)}</CardDescription>
        <p className="mt-2 text-sm">Origem: <strong>{originLabel(detail.origin)}{detail.origin_code ? ` · ${detail.origin_code}` : ""}</strong> · Responsável: <strong>{detail.owner_name || "Sem responsável"}</strong></p></div>
        <div className="flex flex-wrap items-center gap-2"><Badge variant={detail.priority === "critical_aog" ? "destructive" : "secondary"}>{priorityLabel(detail.priority)}</Badge>{detail.canceled ? <Badge variant="outline">Cancelada</Badge> : <Badge variant="outline">{phaseLabel(detail.phase)}</Badge>}</div></div></CardHeader>
      {rules.canAssume || rules.canSetOwner || rules.canRemoveOwner || rules.canLinkOrder || rules.canCancel ? <CardContent className="flex flex-wrap items-center gap-2">
        {rules.canAssume ? <Button size="sm" disabled={assume.isPending} onClick={() => assume.mutate(undefined)}><UserCheck aria-hidden="true" />Assumir cotação</Button> : null}
        {rules.canSetOwner ? <div className="min-w-48"><Select value="" onValueChange={(value) => setOwner.mutate(value)} disabled={setOwner.isPending}>
          <SelectTrigger className="w-full" aria-label="Definir responsável"><SelectValue placeholder="Definir responsável…" /></SelectTrigger>
          <SelectContent>{(responsibles.data?.items ?? []).length === 0 ? <div className="px-2 py-1.5 text-sm text-muted-foreground">{responsibles.isPending ? "Carregando…" : responsibles.error ? "Não foi possível carregar." : "Ninguém disponível."}</div> : (responsibles.data?.items ?? []).map((person) => <SelectItem key={person.user_id} value={person.user_id}>{person.name}</SelectItem>)}</SelectContent></Select></div> : null}
        {rules.canRemoveOwner ? <Button size="sm" variant="outline" disabled={setOwner.isPending} onClick={() => setOwner.mutate("")}><UserMinus aria-hidden="true" />Remover responsável</Button> : null}
        {rules.canLinkOrder ? <Button size="sm" variant="outline" onClick={() => setLinkOpen(true)}>Vincular O.S.</Button> : null}
        {rules.canCancel ? <Button size="sm" variant="outline" className="ml-auto" onClick={() => setCancelOpen(true)}>Cancelar cotação</Button> : null}
      </CardContent> : null}
    </Card>

    {detail.canceled && detail.cancel ? <Alert role="status"><AlertTitle>{cancelBanner(detail.cancel)}</AlertTitle><AlertDescription>Esta cotação foi cancelada. Os dados estão disponíveis apenas para consulta.</AlertDescription></Alert> : null}

    <Card><CardContent>
      <ol className="grid gap-3 md:grid-cols-6" aria-label="Fases da cotação">{FALLBACK_PHASES.map((phase, index) => {
        const state = phaseStripState(index, currentIndex);
        return <li key={phase.key} aria-current={state === "current" ? "step" : undefined} className={`rounded-lg border p-3 ${state === "current" ? "border-primary bg-accent" : ""}`}>
          <div className="flex items-center gap-2">{state === "done" ? <CheckCircle2 className="size-5 shrink-0 text-status-ok" aria-hidden="true" /> : <span className="flex size-5 shrink-0 items-center justify-center rounded-full border font-mono text-xs">{index + 1}</span>}
            <span className={`text-sm font-medium ${state === "next" ? "text-muted-foreground" : ""}`}>{phase.label}</span></div></li>;
      })}</ol>
      {rules.canSendToQuoting || rules.canSendToApproval ? <div className="mt-4 flex flex-wrap items-center gap-3">
        {rules.canSendToQuoting ? <Button disabled={move.isPending} onClick={() => move.mutate("2_quoting")}><Send aria-hidden="true" />{move.isPending ? "Enviando…" : "Enviar para cotação"}</Button> : null}
        {rules.canSendToApproval ? <Button disabled={move.isPending} onClick={() => move.mutate("3_technical_approval")}><Send aria-hidden="true" />{move.isPending ? "Enviando…" : "Enviar para aprovação"}</Button> : null}
      </div> : null}
    </CardContent></Card>

    {!rules.showMap ? <PrepSection detail={detail} editable={rules.canEditPreparation} /> : <QuoteMap detail={detail} canSelect={rules.canSelect} canClear={rules.canClearSelection} />}
    {rules.showApproval ? <ApprovalBlock detail={detail} canDecide={rules.canDecide} /> : null}
    <ApprovalHistory detail={detail} />
    {detail.phase === "5_purchase_orders" || detail.phase === "6_completed" ? <OrdersSection detail={detail} canReceive={rules.canReceive} /> : null}
    <ChatSection detail={detail} canWrite={canOperate && !detail.canceled} />

    <LinkOrderDialog detail={detail} open={linkOpen} onOpenChange={setLinkOpen} />
    {cancelOpen ? <ConfirmDialog open onOpenChange={(open) => { if (!open) setCancelOpen(false); }} variant="reason" reasonLabel="Motivo do cancelamento" title={`Cancelar a cotação ${detail.code}?`} description="A cotação deixa de andar e fica só para consulta. Isso não pode ser desfeito." confirmLabel="Cancelar cotação" cancelLabel="Voltar" pending={cancel.isPending} onConfirm={(reason) => cancel.mutate(reason)} /> : null}
  </div>;
}
