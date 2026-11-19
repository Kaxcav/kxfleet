import { useState } from "react";
import { PackageCheck } from "lucide-react";
import {
  Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, Input, Label,
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { acquisitionApi, type AcqDetail, type AcqOrder, type ReceiptStatus } from "../../../lib/ops/acquisition-api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { notify } from "../../shared/notify";
import { formatDate, formatDateTime } from "../../shared/states";
import { formatCurrency } from "../module-utils";
import { clampReceivedQty, digitsOnly, isValidNfKey, NF_KEY_DIGITS, nfKeyCounterText, NO_STOCK_NOTE, paymentTermText, receiptLabel } from "./acquisition-logic";
import { useAcqAction } from "./use-acquisition";

interface Edit { status: ReceiptStatus; qty: number }

function StatusBadge({ status }: { status: string }) {
  return <Badge variant={status === "received" ? "secondary" : status === "not_received" ? "destructive" : "outline"}>{receiptLabel(status)}</Badge>;
}

function OrderCard({ detail, order, canReceive }: { detail: AcqDetail; order: AcqOrder; canReceive: boolean }) {
  const open = order.status === "open";
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [nfNumber, setNfNumber] = useState(order.nf_number);
  const [nfKey, setNfKey] = useState(order.nf_key);
  const [confirmComplete, setConfirmComplete] = useState(false);
  const dirty = Object.keys(edits).length > 0;
  const editable = canReceive && open;

  const save = useAcqAction(detail.id, (items: { item_id: string; status: ReceiptStatus; received_qty?: number }[]) => acquisitionApi.receive(detail.id, order.id, items),
    { success: "Recebimento salvo. O que foi recebido deu entrada no estoque da filial.", error: "Não foi possível salvar o recebimento." }, () => setEdits({}));
  const receiveAll = useAcqAction(detail.id, () => acquisitionApi.receivePending(detail.id, order.id), { success: "Itens pendentes marcados como recebidos.", error: "Não foi possível marcar os itens." }, () => setEdits({}));
  const invoice = useAcqAction(detail.id, () => acquisitionApi.saveInvoice(detail.id, order.id, nfNumber.trim(), nfKey.trim()), { success: "Nota fiscal salva.", error: "Não foi possível salvar a nota fiscal." });
  const complete = useAcqAction(detail.id, () => acquisitionApi.completeOrder(detail.id, order.id), { success: `Pedido ${order.code} concluído.`, error: "Não foi possível concluir o pedido." }, () => setConfirmComplete(false));

  const effective = (item: AcqOrder["items"][number]): Edit => edits[item.id] ?? { status: item.status, qty: item.received_qty };
  const change = (item: AcqOrder["items"][number], next: Partial<Edit>) => {
    const current = effective(item);
    const merged = { ...current, ...next };
    if (merged.status === "received" && merged.qty <= 0) merged.qty = item.quantity;
    setEdits((previous) => ({ ...previous, [item.id]: merged }));
  };
  const submitEdits = () => save.mutate(Object.entries(edits).map(([itemId, edit]) => ({
    item_id: itemId, status: edit.status, received_qty: edit.status === "received" ? edit.qty : undefined,
  })));
  const keyOk = isValidNfKey(nfKey.trim());

  return <Card>
    <CardHeader><div className="flex flex-wrap items-start justify-between gap-2"><div>
      <CardTitle className="flex items-center gap-2"><span className="font-mono">{order.code}</span> · {order.supplier_name}{!open ? <Badge variant="secondary">Concluído</Badge> : null}</CardTitle>
      <CardDescription>Entrega prevista: {order.expected_delivery ? formatDate(order.expected_delivery) : "—"}</CardDescription></div>
      <p className="font-mono text-xl font-semibold tabular-nums" aria-label={`Total do pedido ${formatCurrency(order.total)}`}>{formatCurrency(order.total)}</p></div></CardHeader>
    <CardContent className="space-y-4">
      <dl className="grid gap-2 text-sm sm:grid-cols-4">
        <div><dt className="text-xs text-muted-foreground">Subtotal</dt><dd className="font-mono">{formatCurrency(order.subtotal)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Frete:</dt><dd className="font-mono">{formatCurrency(order.freight)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Desconto:</dt><dd className="font-mono">{formatCurrency(order.discount)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Prazo de pgto.:</dt><dd>{paymentTermText(order.payment_term_text, order.payment_days)}</dd></div>
      </dl>

      <div className="overflow-x-auto"><Table>
        <TableHeader><TableRow><TableHead>Peça</TableHead><TableHead>Marca</TableHead><TableHead>Qtd</TableHead><TableHead>Preço un.</TableHead><TableHead>Total</TableHead><TableHead>RECEBIMENTO</TableHead></TableRow></TableHeader>
        <TableBody>{order.items.map((item) => {
          const current = effective(item);
          return <TableRow key={item.id}>
            <TableCell className="whitespace-normal"><strong>{item.name}</strong>{item.sku ? <span className="block font-mono text-xs text-muted-foreground">{item.sku}</span> : null}
              {item.no_stock_entry ? <span className="mt-1 block text-xs text-muted-foreground">{NO_STOCK_NOTE}</span> : null}</TableCell>
            <TableCell>{item.brand || "—"}</TableCell><TableCell>{item.quantity}</TableCell>
            <TableCell className="font-mono">{formatCurrency(item.unit_price)}</TableCell><TableCell className="font-mono">{formatCurrency(item.line_total)}</TableCell>
            <TableCell className="whitespace-normal">
              <StatusBadge status={current.status} />
              {item.status === "received" && item.received_qty > 0 && !edits[item.id] ? <span className="ml-2 text-xs text-muted-foreground">{item.received_qty} de {item.quantity}</span> : null}
              {editable ? <div className="mt-2 flex flex-wrap items-center gap-2">
                <Select value={current.status} onValueChange={(value) => change(item, { status: value as ReceiptStatus })}>
                  <SelectTrigger className="w-40" aria-label={`Recebimento de ${item.name}`}><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="pending">Pendente</SelectItem><SelectItem value="received">Recebido</SelectItem><SelectItem value="not_received">Não recebido</SelectItem></SelectContent></Select>
                {current.status === "received" ? <Input type="number" min={1} max={item.quantity} className="w-24 font-mono" aria-label={`Quantidade recebida de ${item.name}`} value={current.qty} onChange={(event) => change(item, { qty: clampReceivedQty(Math.trunc(event.target.valueAsNumber), item.quantity) })} /> : null}
              </div> : null}
            </TableCell>
          </TableRow>;
        })}</TableBody>
      </Table></div>

      {editable ? <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={!dirty || save.isPending} onClick={submitEdits}>{save.isPending ? "Salvando…" : "Salvar recebimento"}</Button>
        <Button size="sm" variant="outline" disabled={order.pending_items === 0 || dirty || receiveAll.isPending} onClick={() => receiveAll.mutate(undefined)}><PackageCheck aria-hidden="true" />Marcar pendentes como recebidos</Button>
        <p className="text-xs text-muted-foreground">Ao receber, a peça dá entrada no estoque da filial da cotação.</p>
      </div> : null}

      <form className="grid gap-3 sm:grid-cols-[1fr_2fr_auto] sm:items-end" onSubmit={(event) => { event.preventDefault(); if (keyOk) invoice.mutate(undefined); else notify.errorText(`A chave da nota fiscal deve ter ${NF_KEY_DIGITS} dígitos.`); }}>
        <div><Label htmlFor={`nf-number-${order.id}`}>Número da nota fiscal</Label><Input id={`nf-number-${order.id}`} className="mt-2 font-mono" value={nfNumber} disabled={!editable} onChange={(event) => setNfNumber(event.target.value)} /></div>
        <div><Label htmlFor={`nf-key-${order.id}`}>Chave da nota fiscal</Label><Input id={`nf-key-${order.id}`} inputMode="numeric" placeholder="Só números" className="mt-2 font-mono" value={nfKey} disabled={!editable} aria-invalid={!keyOk || undefined} aria-describedby={`nf-key-help-${order.id}`} onChange={(event) => setNfKey(digitsOnly(event.target.value))} />
          <p id={`nf-key-help-${order.id}`} className={`mt-1 text-xs ${keyOk ? "text-muted-foreground" : "text-destructive"}`}>{nfKeyCounterText(nfKey.trim())}</p></div>
        {editable ? <Button type="submit" variant="outline" disabled={invoice.isPending || !keyOk}>{invoice.isPending ? "Salvando…" : "Salvar nota fiscal"}</Button> : null}
      </form>

      {editable ? <div className="flex flex-wrap items-center gap-3 border-t pt-4">
        <Button disabled={order.pending_items > 0 || dirty || complete.isPending} onClick={() => setConfirmComplete(true)}>Concluir pedido</Button>
        {order.pending_items > 0 ? <p className="text-sm text-muted-foreground">Falta marcar {order.pending_items} {order.pending_items === 1 ? "peça" : "peças"} como recebida ou não recebida.</p> : null}
      </div> : null}
      {!open && order.completed_at ? <p className="text-sm text-muted-foreground">Pedido concluído em {formatDateTime(order.completed_at)}.</p> : null}
      {confirmComplete ? <ConfirmDialog open onOpenChange={(value) => { if (!value) setConfirmComplete(false); }} title={`Concluir o pedido ${order.code}?`} description="Depois de concluído, o recebimento deste pedido não pode mais ser alterado." confirmLabel="Concluir pedido" tone="default" pending={complete.isPending} onConfirm={() => complete.mutate(undefined)} /> : null}
    </CardContent>
  </Card>;
}

/** Fases 5 e 6: um cartão por pedido de compra, com recebimento e nota fiscal. */
export function OrdersSection({ detail, canReceive }: { detail: AcqDetail; canReceive: boolean }) {
  if (detail.orders.length === 0) return <Card><CardContent><EmptyState title="Nenhum pedido" description="Os pedidos de compra aparecem aqui depois da aprovação." /></CardContent></Card>;
  return <div className="space-y-6">{detail.orders.map((order) => <OrderCard key={order.id} detail={detail} order={order} canReceive={canReceive} />)}</div>;
}
