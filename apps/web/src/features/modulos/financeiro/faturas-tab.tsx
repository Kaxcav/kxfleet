import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Download, Receipt, XCircle } from "lucide-react";
import {
  Badge, Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, EmptyState,
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { financeApi, type BillDetail, type BillFilter, type FinanceFile } from "../../../lib/ops/finance-api";
import { useBusinessContext } from "../../shared/api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { notify } from "../../shared/notify";
import { ErrorState, formatDateTime, PageSkeleton } from "../../shared/states";
import { formatCurrency } from "../module-utils";
import { BILL_FILTERS, billActions, divergenceTone, NF_LABEL, nfDownloadFilename, statusTone } from "./finance-logic";
import { downloadBillNf } from "./manual-nf-api";

/** Aba «Faturas»: Nº de pedido | Fatura | Oficina | OS vinculadas | Valor oficina | Status | Última atualização. */
export function FaturasTab({ canOperate }: { canOperate: boolean }) {
  const { tenantId } = useBusinessContext();
  const [filter, setFilter] = useState<BillFilter>("all");
  const [openId, setOpenId] = useState<string | undefined>();
  const query = useQuery({ queryKey: ["financeiro-bills", tenantId, filter], queryFn: () => financeApi.bills(filter) });

  return <div className="space-y-4">
    <div role="group" aria-label="Filtrar faturas" className="flex gap-2">{BILL_FILTERS.map((item) => <Button key={item.value} size="sm" variant={filter === item.value ? "default" : "outline"} aria-pressed={filter === item.value} onClick={() => setFilter(item.value)}>{item.label}</Button>)}</div>
    {query.isPending ? <PageSkeleton cards={2} /> : query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : query.data.items.length === 0
      ? <EmptyState icon={Receipt} title="Nenhuma fatura" description={filter === "all" ? "A fatura é gerada quando você concilia O.S. da oficina na aba Não conciliados." : "Nenhuma fatura com este filtro."} />
      : <Table><TableHeader><TableRow><TableHead>Nº de pedido</TableHead><TableHead>Fatura</TableHead><TableHead>Oficina</TableHead><TableHead>OS vinculadas</TableHead><TableHead className="text-right">Valor oficina</TableHead><TableHead>Status</TableHead><TableHead>Última atualização</TableHead><TableHead><span className="sr-only">Ações</span></TableHead></TableRow></TableHeader>
        <TableBody>{query.data.items.map((bill) => <TableRow key={bill.id}>
          <TableCell>{bill.order_number || "--"}</TableCell>
          <TableCell className="font-medium">Nº {bill.number}</TableCell>
          <TableCell>{bill.workshop_name}</TableCell>
          <TableCell className="max-w-56 whitespace-normal font-mono text-xs">{bill.order_codes.join(", ")}</TableCell>
          <TableCell className="text-right font-mono font-semibold tabular-nums">{formatCurrency(bill.workshop_total)}</TableCell>
          <TableCell><Badge variant={statusTone(bill.status)}>{bill.status_label}</Badge></TableCell>
          <TableCell className="text-xs">{formatDateTime(bill.updated_at)}</TableCell>
          <TableCell><Button size="sm" variant="outline" onClick={() => setOpenId(bill.id)}>Ver fatura {bill.number}</Button></TableCell>
        </TableRow>)}</TableBody></Table>}
    {openId ? <BillDialog id={openId} canOperate={canOperate} onClose={() => setOpenId(undefined)} /> : null}
  </div>;
}

function BillDialog({ id, canOperate, onClose }: { id: string; canOperate: boolean; onClose(): void }) {
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const [confirm, setConfirm] = useState<"pay" | "cancel" | undefined>();
  const [downloadingKey, setDownloadingKey] = useState<string | undefined>();
  const query = useQuery({ queryKey: ["financeiro-bill", tenantId, id], queryFn: () => financeApi.bill(id) });
  const refresh = (bill: BillDetail) => {
    queryClient.setQueryData(["financeiro-bill", tenantId, id], bill);
    for (const key of ["financeiro-bills", "financeiro-conciliated", "financeiro-pending"]) void queryClient.invalidateQueries({ queryKey: [key] });
    setConfirm(undefined);
  };
  const pay = useMutation({
    mutationFn: () => financeApi.pay(id),
    onSuccess: (bill) => { refresh(bill); notify.success(`Fatura nº ${bill.number} marcada como paga.`); },
    onError: (error) => { setConfirm(undefined); notify.error(error, "Não foi possível marcar como paga."); },
  });
  const cancel = useMutation({
    mutationFn: (reason: string) => financeApi.cancel(id, reason),
    onSuccess: (bill) => { refresh(bill); notify.success(`Fatura nº ${bill.number} cancelada. As O.S. voltaram para Não conciliados.`); },
    onError: (error) => { setConfirm(undefined); notify.error(error, "Não foi possível cancelar a fatura."); },
  });
  const bill = query.data;
  const actions = bill ? billActions(bill.status) : undefined;

  const fileRows = (() => {
    if (!bill) return [];
    const totalByPurpose = { nf_parts: 0, nf_services: 0 };
    for (const file of bill.files) totalByPurpose[file.purpose] += 1;
    const indexByPurpose = { nf_parts: 0, nf_services: 0 };
    return bill.files.map((file: FinanceFile & { download_name?: string }) => {
      indexByPurpose[file.purpose] += 1;
      const filename = nfDownloadFilename(
        bill.number,
        file,
        indexByPurpose[file.purpose],
        totalByPurpose[file.purpose],
        bill.files.length,
      );
      return { file, filename, rowKey: `${file.origin}-${file.id}` };
    });
  })();

  const handleDownload = async (fileId: string, rowKey: string, filename: string) => {
    if (!bill) return;
    setDownloadingKey(rowKey);
    try {
      await downloadBillNf(bill.id, fileId, filename);
    } catch (error) {
      notify.error(error, "Não foi possível baixar a nota fiscal.");
    } finally {
      setDownloadingKey(undefined);
    }
  };

  return <>
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader><DialogTitle>{bill ? `Fatura nº ${bill.number}` : "Fatura"}</DialogTitle><DialogDescription>{bill ? `${bill.workshop_name}${bill.order_number ? ` · Pedido ${bill.order_number}` : ""}` : "Carregando os dados da fatura."}</DialogDescription></DialogHeader>
        {query.isPending ? <PageSkeleton cards={2} /> : query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : bill ? <div className="space-y-5 text-sm">
          <div className="flex flex-wrap items-center gap-3"><Badge variant={statusTone(bill.status)}>{bill.status_label}</Badge>
            {bill.divergence ? <Badge variant={divergenceTone(bill.divergence)}>{bill.divergence.label}</Badge> : null}
            <span className="text-muted-foreground">Gerada em {formatDateTime(bill.created_at)}{bill.created_by ? ` por ${bill.created_by}` : bill.source === "workshop" ? " pela oficina" : ""}</span></div>
          {bill.status === "paid" ? <p>Paga em {formatDateTime(bill.paid_at)}{bill.paid_by ? ` por ${bill.paid_by}` : ""}.</p> : null}
          {bill.status === "cancelled" ? <p>Cancelada em {formatDateTime(bill.cancelled_at)}{bill.cancelled_by ? ` por ${bill.cancelled_by}` : ""}. Motivo: {bill.cancel_reason}</p> : null}

          <Table><TableHeader><TableRow><TableHead>O.S.</TableHead><TableHead>ID/Placa</TableHead><TableHead className="text-right">Valor</TableHead><TableHead className="text-right">Peças</TableHead><TableHead className="text-right">Serviços</TableHead><TableHead className="text-right">Valor oficina</TableHead></TableRow></TableHeader>
            <TableBody>{bill.orders.map((order) => <TableRow key={order.service_order_id}><TableCell className="font-mono text-xs">{order.code}</TableCell><TableCell>{order.plate || "--"}</TableCell>
              <TableCell className="text-right font-mono tabular-nums">{formatCurrency(order.approved_total)}</TableCell><TableCell className="text-right font-mono tabular-nums">{formatCurrency(order.parts_total)}</TableCell><TableCell className="text-right font-mono tabular-nums">{formatCurrency(order.services_total)}</TableCell><TableCell className="text-right font-mono tabular-nums">{formatCurrency(order.workshop_total)}</TableCell></TableRow>)}</TableBody></Table>
          <p className="text-right">Total da fatura: <strong className="font-mono text-base tabular-nums">{formatCurrency(bill.workshop_total)}</strong></p>

          {bill.divergence ? <section aria-label="Conferência da nota" className="rounded-lg border p-3"><h3 className="font-medium">Valor aprovado × valor da nota</h3>
            <ul className="mt-2 space-y-1">{bill.divergence.lines.map((line) => <li key={line.category}>{line.label}: aprovado {formatCurrency(line.approved)} · nota {line.nf_amount === null ? "não informada" : formatCurrency(line.nf_amount)}{line.difference !== null && line.difference !== 0 ? <span className="text-destructive"> · diferença {formatCurrency(line.difference)}</span> : null}</li>)}</ul></section> : null}

          <section aria-label="Notas fiscais"><h3 className="font-medium">Notas fiscais</h3>
            {fileRows.length === 0 ? <p className="mt-1 text-muted-foreground">Nenhuma nota anexada.</p> : <ul className="mt-2 space-y-1">{fileRows.map(({ file, filename, rowKey }) => <li key={rowKey} className="flex flex-wrap items-center gap-2"><span>{NF_LABEL[file.purpose === "nf_parts" ? "parts" : "services"]}{file.os_code ? ` · ${file.os_code}` : " · do lote"}{file.original_name ? ` · ${file.original_name}` : ""}</span>
              {file.download_url ? <Button type="button" size="sm" variant="outline" disabled={downloadingKey === rowKey} title={`Baixar como ${filename}`} onClick={() => void handleDownload(file.id, rowKey, filename)}><Download aria-hidden="true" />{downloadingKey === rowKey ? "Baixando..." : "Baixar"}</Button> : <span className="text-xs text-muted-foreground">Arquivo indisponível agora</span>}</li>)}</ul>}</section>

          {canOperate && actions && (actions.canPay || actions.canCancel) ? <div className="flex flex-wrap justify-end gap-2 border-t pt-4">
            {actions.canCancel ? <Button variant="outline" onClick={() => setConfirm("cancel")}><XCircle aria-hidden="true" />Cancelar fatura</Button> : null}
            {actions.canPay ? <Button onClick={() => setConfirm("pay")}><CheckCircle2 aria-hidden="true" />Marcar como pago</Button> : null}
          </div> : null}
        </div> : null}
      </DialogContent>
    </Dialog>
    {bill && confirm === "pay" ? <ConfirmDialog open onOpenChange={(open) => { if (!open) setConfirm(undefined); }} tone="default" title={`Marcar a fatura nº ${bill.number} como paga?`} description={`${formatCurrency(bill.workshop_total)} para ${bill.workshop_name}. Fica registrado quem marcou e quando. Fatura paga não pode ser cancelada.`} confirmLabel="Marcar como pago" pending={pay.isPending} onConfirm={() => pay.mutate()} /> : null}
    {bill && confirm === "cancel" ? <ConfirmDialog open onOpenChange={(open) => { if (!open) setConfirm(undefined); }} variant="reason" reasonLabel="Informe o motivo (obrigatório):" minReasonLength={3} title={`Cancelar a fatura nº ${bill.number}?`} description="O cancelamento é em cascata: as O.S. desta fatura voltam para Não conciliados." confirmLabel="Cancelar fatura" pending={cancel.isPending} onConfirm={(reason) => cancel.mutate(reason)} /> : null}
  </>;
}
