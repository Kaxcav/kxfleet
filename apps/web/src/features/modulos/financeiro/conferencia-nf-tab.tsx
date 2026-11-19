import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, FileCheck2, Plus, RotateCcw, Scale } from "lucide-react";
import {
  Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Dialog,
  DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, EmptyState,
  Input, KpiTile, Label,
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import type { FinancialInvoice, ServiceOrderItem } from "../../../lib/ops-api";
import { useBusinessContext } from "../../shared/api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { plural } from "../../shared/labels";
import { notify } from "../../shared/notify";
import { ErrorState, formatDateTime, PageSkeleton } from "../../shared/states";
import { formatCurrency, formatPercent } from "../module-utils";
import {
  eligibleInvoiceOrders,
  formatContestedStatus,
  invoiceAmountIssue,
  isManualInvoiceDecided,
  parsePositiveMoney,
} from "./finance-logic";
import { manualNfApi, type ManualInvoiceView, type ManualReviewAction } from "./manual-nf-api";

interface FinancialData { items: ManualInvoiceView[] }

const statusLabels: Record<FinancialInvoice["match_status"], string> = {
  matched: "Confere com a O.S.",
  divergent: "Diferença encontrada",
  pending_nf: "Sem O.S. ligada",
  reconciled: "Conferência aprovada",
};

const emptyForm = { osId: "none", nfNumber: "", nfSeries: "1", accessKey: "", supplierName: "", nfAmount: "", dueAt: "" };

/** Aba «Nota fiscal lançada à mão»: conferência da nota digitada × O.S. × orçamento, para O.S. fora do fluxo da oficina. */
export function ConferenciaNotaFiscalTab({ canOperate }: { canOperate: boolean }) {
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const [contestId, setContestId] = useState<string | undefined>();
  const [approveId, setApproveId] = useState<string | undefined>();
  const [reopenId, setReopenId] = useState<string | undefined>();
  const [launchOpen, setLaunchOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);

  const query = useQuery<FinancialData>({
    queryKey: ["financeiro", tenantId],
    queryFn: () => manualNfApi.listInvoices(),
  });
  const ordersQuery = useQuery({
    queryKey: ["financeiro-os", tenantId],
    queryFn: () => manualNfApi.listServiceOrders(),
  });
  const orders = useMemo<ServiceOrderItem[]>(
    () => eligibleInvoiceOrders(ordersQuery.data?.items ?? []),
    [ordersQuery.data],
  );
  const selectedOrder = orders.find((order) => order.id === form.osId);

  const reconcile = useMutation({
    mutationFn: ({ id, action, note }: { id: string; action: ManualReviewAction; note?: string }) =>
      manualNfApi.reviewInvoice(id, action, note),
    onSuccess: (updated, variables) => {
      queryClient.setQueryData<FinancialData>(["financeiro", tenantId], (current) =>
        current ? { items: current.items.map((invoice) => (invoice.id === updated.id ? updated : invoice)) } : current,
      );
      if (variables.action === "contest_divergence") {
        setContestId(undefined);
        notify.success(`Diferença da nota fiscal ${updated.nf_number} contestada. O motivo ficou registrado.`);
      } else if (variables.action === "reopen") {
        setReopenId(undefined);
        notify.success(`Conferência da nota fiscal ${updated.nf_number} reaberta.`);
      } else {
        setApproveId(undefined);
        notify.success(`Conferência da nota fiscal ${updated.nf_number} aprovada.`);
      }
    },
    onError: (error) => notify.error(error, "Não foi possível concluir a conferência."),
  });

  const launch = useMutation({
    mutationFn: (payload: Partial<FinancialInvoice>) => manualNfApi.createInvoice(payload),
    onSuccess: (created) => {
      queryClient.setQueryData<FinancialData>(["financeiro", tenantId], (current) =>
        current ? { items: [created, ...current.items] } : { items: [created] },
      );
      setLaunchOpen(false);
      setForm(emptyForm);
      notify.success(`Nota fiscal ${created.nf_number} lançada e conferida com a O.S.`);
    },
    onError: (error) => notify.error(error, "Não foi possível lançar a nota fiscal."),
  });

  if (query.isPending) return <PageSkeleton cards={4} />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const invoices = query.data.items;
  const totalInvoiced = invoices.reduce((sum, invoice) => sum + invoice.nf_amount, 0);
  const fullyMatched = invoices.filter(
    (invoice) =>
      invoice.reconcile_status !== "contested" &&
      (invoice.match_status === "matched" || invoice.match_status === "reconciled") &&
      invoice.divergence_amount === 0,
  );
  const matchedPct = invoices.length > 0 ? (fullyMatched.length / invoices.length) * 100 : 0;
  const divergences = invoices.filter((invoice) => invoice.match_status === "divergent" || invoice.reconcile_status === "contested");
  const divergenceTotal = divergences.reduce((sum, invoice) => sum + Math.abs(invoice.divergence_amount), 0);
  const contestInvoice = invoices.find((invoice) => invoice.id === contestId);
  const approveInvoice = invoices.find((invoice) => invoice.id === approveId);
  const reopenInvoice = invoices.find((invoice) => invoice.id === reopenId);

  const amountError = invoiceAmountIssue(form.nfAmount);
  const amount = parsePositiveMoney(form.nfAmount);
  const canLaunch = form.nfNumber.trim().length > 0 && amount !== null;
  const launchBlockReason = !form.nfNumber.trim()
    ? "Informe o número da nota fiscal."
    : amountError ?? (amount === null ? "Informe um valor maior que zero." : null);

  const submitLaunch = () => {
    if (!canLaunch || amount === null) {
      notify.errorText(launchBlockReason ?? "Informe o número da nota fiscal e um valor maior que zero.");
      return;
    }
    launch.mutate({
      nf_number: form.nfNumber.trim(),
      nf_series: form.nfSeries.trim() || "1",
      access_key: form.accessKey.trim(),
      supplier_name: form.supplierName.trim(),
      nf_amount: amount,
      service_order_id: form.osId === "none" ? undefined : form.osId,
      unit_id: form.osId === "none" ? undefined : (selectedOrder?.unit_id || undefined),
      issued_at: new Date().toISOString(),
      due_at: form.dueAt ? new Date(`${form.dueAt}T12:00:00`).toISOString() : undefined,
    });
  };

  return <div>
    {canOperate ? <div className="mb-4 flex justify-end"><Button size="sm" onClick={() => { setForm(emptyForm); setLaunchOpen(true); }}><Plus aria-hidden="true" />Lançar nota fiscal</Button></div> : null}
    <section aria-label="Resumo financeiro" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTile label="Total em notas fiscais" value={formatCurrency(totalInvoiced)} intent="neutral" />
      <KpiTile label="Notas conferidas com a O.S." value={formatPercent(matchedPct)} intent={matchedPct === 100 && invoices.length > 0 ? "ok" : "warn"} />
      <KpiTile label="Diferenças encontradas" value={divergences.length} intent={divergences.length > 0 ? "fail" : "ok"} />
      <KpiTile label="Soma das diferenças" value={formatCurrency(divergenceTotal)} intent={divergenceTotal > 0 ? "warn" : "ok"} />
    </section>
    <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground"><span>{fullyMatched.length} de {plural(invoices.length, "nota fiscal", "notas fiscais")} com valor igual ao executado na O.S.</span><span>O valor da O.S. vem da própria O.S.; não é preciso digitar de novo.</span></div>

    <Card className="mt-6">
      <CardHeader><CardTitle className="flex items-center gap-2"><Scale className="size-5" aria-hidden="true" />Conferência: O.S., orçamento e nota fiscal</CardTitle><CardDescription>Confira o valor executado na O.S., o valor da nota fiscal e a chave de acesso (44 dígitos) antes de aprovar ou contestar.</CardDescription></CardHeader>
      <CardContent>{invoices.length === 0 ? <EmptyState icon={FileCheck2} title="Nenhuma nota fiscal lançada" description="Lance a primeira nota fiscal e ligue-a a uma Ordem de Serviço para conferir os valores." action={canOperate ? <Button onClick={() => { setForm(emptyForm); setLaunchOpen(true); }}><Plus aria-hidden="true" />Lançar nota fiscal</Button> : undefined} /> : <Table><TableHeader><TableRow><TableHead>Nota fiscal / fornecedor</TableHead><TableHead>Chave de acesso (44 dígitos)</TableHead><TableHead>O.S. ligada</TableHead><TableHead>Valor da O.S.</TableHead><TableHead>Orçamento</TableHead><TableHead>Valor da nota</TableHead><TableHead>Diferença</TableHead><TableHead>Situação</TableHead><TableHead>Ações</TableHead></TableRow></TableHeader><TableBody>{invoices.map((invoice) => {
        const isContested = invoice.reconcile_status === "contested";
        const isApproved = invoice.reconcile_status === "reconciled" || invoice.match_status === "reconciled";
        const decided = isManualInvoiceDecided(invoice);
        return <TableRow key={invoice.id}>
          <TableCell><strong className="font-mono text-xs">Nota {invoice.nf_number} · Série {invoice.nf_series}</strong><span className="block max-w-52 whitespace-normal text-xs text-muted-foreground">{invoice.supplier_name || "Fornecedor não informado"}</span><span className="mt-1 block text-xs text-muted-foreground">{invoice.unit_name || "Filial não ligada"}{invoice.issued_at ? ` · emissão ${formatDateTime(invoice.issued_at)}` : ""}</span>{invoice.due_at ? <span className="block text-xs text-muted-foreground">Vencimento {formatDateTime(invoice.due_at)}</span> : null}</TableCell>
          <TableCell className="min-w-80 whitespace-normal"><code className="break-all font-mono text-xs" title="Chave de acesso da nota fiscal">{invoice.access_key || "--"}</code><span className="mt-2 block">{/^\d{44}$/.test(invoice.access_key) ? <Badge variant="secondary"><CheckCircle2 aria-hidden="true" />Chave com 44 dígitos</Badge> : <Badge variant="destructive"><AlertTriangle aria-hidden="true" />Chave ausente ou incompleta</Badge>}</span></TableCell>
          <TableCell><div className="flex flex-col gap-1 font-mono text-xs">{invoice.work_order_code ? <span title="Ordem de Serviço">O.S. {invoice.work_order_code}</span> : <span className="text-muted-foreground">Sem O.S.</span>}<span title="Nota fiscal">Nota {invoice.nf_number}</span></div></TableCell>
          <TableCell className="font-mono tabular-nums">{invoice.work_order_code ? formatCurrency(invoice.os_amount) : "--"}</TableCell>
          <TableCell className="font-mono tabular-nums">{invoice.budget_code ? <><span className="block">{formatCurrency(invoice.budget_amount)}</span><span className="block text-xs text-muted-foreground">{invoice.budget_code}</span></> : <span className="text-muted-foreground">sem orçamento</span>}</TableCell>
          <TableCell className="font-mono font-semibold tabular-nums">{formatCurrency(invoice.nf_amount)}</TableCell>
          <TableCell>{invoice.match_status === "pending_nf" ? <Badge variant="outline">--</Badge> : invoice.divergence_amount === 0 ? <Badge variant="secondary">R$ 0,00</Badge> : <Badge variant="destructive">{formatCurrency(invoice.divergence_amount)}</Badge>}</TableCell>
          <TableCell>
            {isContested ? (
              <div className="space-y-1">
                <Badge variant="destructive">Contestada</Badge>
                <p className="max-w-64 whitespace-normal text-xs text-muted-foreground">
                  {formatContestedStatus(invoice, formatDateTime)}
                </p>
              </div>
            ) : isApproved ? (
              <div className="space-y-1">
                <Badge variant="secondary">{statusLabels.reconciled}</Badge>
                {invoice.reviewed_at ? (
                  <p className="max-w-64 whitespace-normal text-xs text-muted-foreground">
                    Aprovada em {formatDateTime(invoice.reviewed_at)}{invoice.reviewed_by ? ` por ${invoice.reviewed_by}` : ""}
                  </p>
                ) : null}
              </div>
            ) : (
              <Badge variant={invoice.match_status === "divergent" ? "destructive" : invoice.match_status === "pending_nf" ? "outline" : "secondary"}>
                {statusLabels[invoice.match_status]}
              </Badge>
            )}
          </TableCell>
          <TableCell>
            {canOperate ? (
              decided ? (
                <div className="flex min-w-40 flex-col gap-2">
                  <Button size="sm" variant="outline" disabled={reconcile.isPending} onClick={() => setReopenId(invoice.id)}>
                    <RotateCcw aria-hidden="true" />Reabrir
                  </Button>
                </div>
              ) : (
                <div className="flex min-w-56 flex-col gap-2">
                  <Button size="sm" disabled={reconcile.isPending} onClick={() => setApproveId(invoice.id)}>
                    <CheckCircle2 aria-hidden="true" />Aprovar conferência
                  </Button>
                  <Button size="sm" variant="outline" disabled={reconcile.isPending} onClick={() => setContestId(invoice.id)}>
                    <AlertTriangle aria-hidden="true" />Contestar diferença
                  </Button>
                </div>
              )
            ) : null}
          </TableCell>
        </TableRow>;
      })}</TableBody></Table>}</CardContent>
    </Card>

    <Dialog open={launchOpen} onOpenChange={(open) => { setLaunchOpen(open); if (!open) setForm(emptyForm); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Lançar nota fiscal</DialogTitle><DialogDescription>Ligue a nota a uma Ordem de Serviço (O.S.) para o sistema comparar o valor da nota com o valor executado na O.S.</DialogDescription></DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Label htmlFor="nf-os">Ordem de Serviço (O.S.)</Label>
            <select
              id="nf-os"
              value={form.osId}
              onChange={(event) => setForm((prev) => ({ ...prev, osId: event.target.value }))}
              className="mt-2 h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30"
            >
              <option value="none">Sem O.S. ligada (pendente)</option>
              {orders.map((order) => (
                <option key={order.id} value={order.id}>
                  {order.code} · {order.vehicle_plate} · {formatCurrency(order.actual_cost || order.estimated_cost)}
                </option>
              ))}
            </select>
            {selectedOrder ? <p className="mt-1 text-xs text-muted-foreground">Valor executado na O.S.: {formatCurrency(selectedOrder.actual_cost || selectedOrder.estimated_cost)} · {selectedOrder.unit_name || "sem filial"}</p> : null}
          </div>
          <div><Label htmlFor="nf-number">Número da nota fiscal</Label><Input id="nf-number" value={form.nfNumber} onChange={(event) => setForm((prev) => ({ ...prev, nfNumber: event.target.value }))} placeholder="000.123.456" className="mt-2" /></div>
          <div><Label htmlFor="nf-series">Série</Label><Input id="nf-series" value={form.nfSeries} onChange={(event) => setForm((prev) => ({ ...prev, nfSeries: event.target.value }))} placeholder="1" className="mt-2" /></div>
          <div className="sm:col-span-2"><Label htmlFor="nf-key">Chave de acesso (44 dígitos)</Label><Input id="nf-key" value={form.accessKey} onChange={(event) => setForm((prev) => ({ ...prev, accessKey: event.target.value.replace(/\D/g, "").slice(0, 44) }))} placeholder="Só números" className="mt-2 font-mono" />{form.accessKey.length > 0 && form.accessKey.length !== 44 ? <p className="mt-1 text-sm text-destructive">{form.accessKey.length} de 44 dígitos.</p> : null}</div>
          <div><Label htmlFor="nf-supplier">Fornecedor</Label><Input id="nf-supplier" value={form.supplierName} onChange={(event) => setForm((prev) => ({ ...prev, supplierName: event.target.value }))} placeholder="Razão social do emitente" className="mt-2" /></div>
          <div>
            <Label htmlFor="nf-amount">Valor da nota (R$)</Label>
            <Input
              id="nf-amount"
              inputMode="decimal"
              value={form.nfAmount}
              onChange={(event) => setForm((prev) => ({ ...prev, nfAmount: event.target.value }))}
              placeholder="0,00"
              className="mt-2 font-mono"
              aria-invalid={amountError !== null}
              aria-describedby={amountError ? "nf-amount-err" : undefined}
            />
            {amountError ? <p id="nf-amount-err" role="alert" className="mt-1 text-sm text-destructive">{amountError}</p> : null}
          </div>
          <div><Label htmlFor="nf-due">Vencimento</Label><Input id="nf-due" type="date" value={form.dueAt} onChange={(event) => setForm((prev) => ({ ...prev, dueAt: event.target.value }))} className="mt-2" /></div>
          {selectedOrder && canLaunch && amount !== null ? <div className="sm:col-span-2 rounded-lg border p-3 text-xs"><span className="font-medium">Conferência prévia: </span>{Math.abs(amount - (selectedOrder.actual_cost || selectedOrder.estimated_cost)) < 0.01 ? <Badge variant="secondary"><CheckCircle2 aria-hidden="true" />Confere com a O.S.</Badge> : <Badge variant="destructive"><AlertTriangle aria-hidden="true" />Diferença de {formatCurrency(amount - (selectedOrder.actual_cost || selectedOrder.estimated_cost))}</Badge>}</div> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setLaunchOpen(false)}>Cancelar</Button>
          <Button disabled={!canLaunch || launch.isPending} title={launchBlockReason ?? undefined} onClick={submitLaunch}>
            <CheckCircle2 aria-hidden="true" />{launch.isPending ? "Lançando..." : "Lançar nota fiscal"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    {contestInvoice ? <ConfirmDialog open onOpenChange={(open) => { if (!open) setContestId(undefined); }} variant="reason" reasonLabel="Motivo da contestação" reasonPlaceholder="Ex.: nota acima do valor executado na O.S." minReasonLength={3} title={`Contestar a diferença da nota fiscal ${contestInvoice.nf_number}?`} description={`${contestInvoice.supplier_name || "Fornecedor não informado"} · diferença de ${formatCurrency(contestInvoice.divergence_amount)}. O motivo fica registrado no histórico de ações.`} confirmLabel="Contestar diferença" pending={reconcile.isPending} onConfirm={(reason) => reconcile.mutate({ id: contestInvoice.id, action: "contest_divergence", note: reason })} /> : null}
    {approveInvoice ? <ConfirmDialog open onOpenChange={(open) => { if (!open) setApproveId(undefined); }} title={`Aprovar a conferência da nota fiscal ${approveInvoice.nf_number}?`} description={approveInvoice.divergence_amount === 0 ? "A nota confere com a O.S. e será marcada como aprovada." : `Há uma diferença de ${formatCurrency(approveInvoice.divergence_amount)} entre a nota e a O.S. Ao aprovar, a nota será dada como conferida mesmo assim.`} confirmLabel="Aprovar conferência" tone="default" pending={reconcile.isPending} onConfirm={() => reconcile.mutate({ id: approveInvoice.id, action: "approve_match" })} /> : null}
    {reopenInvoice ? <ConfirmDialog open onOpenChange={(open) => { if (!open) setReopenId(undefined); }} tone="default" title={`Reabrir a conferência da nota fiscal ${reopenInvoice.nf_number}?`} description="A nota volta a ficar pendente de conferência para ser aprovada ou contestada novamente." confirmLabel="Reabrir conferência" pending={reconcile.isPending} onConfirm={() => reconcile.mutate({ id: reopenInvoice.id, action: "reopen" })} /> : null}
  </div>;
}
