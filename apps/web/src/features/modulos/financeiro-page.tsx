import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, FileCheck2, Plus, Scale } from "lucide-react";
import {
  Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Dialog,
  DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, EmptyState,
  Input, KpiTile, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { opsApi, type FinancialInvoice, type ServiceOrderItem } from "../../lib/ops-api";
import { useBusinessContext } from "../shared/api";
import { ConfirmDialog } from "../shared/confirm-dialog";
import { plural } from "../shared/labels";
import { notify } from "../shared/notify";
import { ErrorState, formatDateTime, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { formatCurrency, formatPercent } from "./module-utils";

type ReconcileAction = Parameters<typeof opsApi.reconcileInvoice>[1];
interface FinancialData { items: FinancialInvoice[] }

const statusLabels: Record<FinancialInvoice["match_status"], string> = { matched: "Confere com a O.S.", divergent: "Diferença encontrada", pending_nf: "Sem O.S. ligada", reconciled: "Conferência aprovada" };

const emptyForm = { osId: "none", nfNumber: "", nfSeries: "1", accessKey: "", supplierName: "", nfAmount: "", dueAt: "" };

export function FinanceiroPage() {
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const [contestId, setContestId] = useState<string | undefined>();
  const [approveId, setApproveId] = useState<string | undefined>();
  const [launchOpen, setLaunchOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);

  const query = useQuery<FinancialData>({ queryKey: ["financeiro", tenantId], queryFn: () => opsApi.listFinancial() });
  const ordersQuery = useQuery({ queryKey: ["financeiro-os", tenantId], queryFn: () => opsApi.listServiceOrders() });
  const orders = useMemo<ServiceOrderItem[]>(() => ordersQuery.data?.items ?? [], [ordersQuery.data]);
  const selectedOrder = orders.find((order) => order.id === form.osId);

  const reconcile = useMutation({
    mutationFn: ({ id, action, note }: { id: string; action: ReconcileAction; note?: string }) => opsApi.reconcileInvoice(id, action, note),
    onSuccess: (updated, variables) => {
      queryClient.setQueryData<FinancialData>(["financeiro", tenantId], (current) => current ? { items: current.items.map((invoice) => invoice.id === updated.id ? updated : invoice) } : current);
      if (variables.action === "contest_divergence") {
        setContestId(undefined);
        notify.success(`Diferença da nota fiscal ${updated.nf_number} contestada. O motivo ficou registrado.`);
      } else {
        setApproveId(undefined);
        notify.success(`Conferência da nota fiscal ${updated.nf_number} aprovada.`);
      }
    },
    onError: (error) => notify.error(error, "Não foi possível concluir a conferência."),
  });

  const launch = useMutation({
    mutationFn: (payload: Partial<FinancialInvoice>) => opsApi.createFinancialInvoice(payload),
    onSuccess: (created) => {
      queryClient.setQueryData<FinancialData>(["financeiro", tenantId], (current) => current ? { items: [created, ...current.items] } : { items: [created] });
      setLaunchOpen(false);
      setForm(emptyForm);
      notify.success(`Nota fiscal ${created.nf_number} lançada e conferida com a O.S.`);
    },
    onError: (error) => notify.error(error, "Não foi possível lançar a nota fiscal."),
  });

  if (query.isPending) return <><ModuleHeader slug="financeiro" title="Financeiro" description="Conferência das notas fiscais com as Ordens de Serviço (O.S.)." /><PageSkeleton cards={4} /></>;
  if (query.error) return <><ModuleHeader slug="financeiro" title="Financeiro" description="Conferência das notas fiscais com as Ordens de Serviço (O.S.)." /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

  const invoices = query.data.items;
  const totalInvoiced = invoices.reduce((sum, invoice) => sum + invoice.nf_amount, 0);
  const fullyMatched = invoices.filter((invoice) => (invoice.match_status === "matched" || invoice.match_status === "reconciled") && invoice.divergence_amount === 0);
  const matchedPct = invoices.length > 0 ? (fullyMatched.length / invoices.length) * 100 : 0;
  const divergences = invoices.filter((invoice) => invoice.match_status === "divergent");
  const divergenceTotal = divergences.reduce((sum, invoice) => sum + Math.abs(invoice.divergence_amount), 0);
  const contestInvoice = invoices.find((invoice) => invoice.id === contestId);
  const approveInvoice = invoices.find((invoice) => invoice.id === approveId);

  const openContest = (invoice: FinancialInvoice) => {
    setContestId(invoice.id);
  };

  const amount = Number(form.nfAmount.replace(",", "."));
  const canLaunch = form.nfNumber.trim().length > 0 && Number.isFinite(amount) && amount > 0;
  const submitLaunch = () => {
    if (!canLaunch) {
      notify.errorText("Informe o número da nota fiscal e um valor maior que zero.");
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
    <ModuleHeader slug="financeiro" title="Financeiro" description="Compara cada nota fiscal com a O.S. e, quando existe, com o orçamento aprovado da mesma O.S." actions={<div className="flex items-center gap-2"><Button size="sm" onClick={() => { setForm(emptyForm); setLaunchOpen(true); }}><Plus aria-hidden="true" />Lançar nota fiscal</Button></div>} />
    <section aria-label="Resumo financeiro" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTile label="Total em notas fiscais" value={formatCurrency(totalInvoiced)} intent="neutral" />
      <KpiTile label="Notas conferidas com a O.S." value={formatPercent(matchedPct)} intent={matchedPct === 100 && invoices.length > 0 ? "ok" : "warn"} />
      <KpiTile label="Diferenças encontradas" value={divergences.length} intent={divergences.length > 0 ? "fail" : "ok"} />
      <KpiTile label="Soma das diferenças" value={formatCurrency(divergenceTotal)} intent={divergenceTotal > 0 ? "warn" : "ok"} />
    </section>
    <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground"><span>{fullyMatched.length} de {plural(invoices.length, "nota fiscal", "notas fiscais")} com valor igual ao executado na O.S.</span><span>O valor da O.S. vem da própria O.S.; não é preciso digitar de novo.</span></div>

    <Card className="mt-6">
      <CardHeader><CardTitle className="flex items-center gap-2"><Scale className="size-5" aria-hidden="true" />Conferência: O.S., orçamento e nota fiscal</CardTitle><CardDescription>Confira o valor executado na O.S., o valor da nota fiscal e a chave de acesso (44 dígitos) antes de aprovar ou contestar.</CardDescription></CardHeader>
      <CardContent>{invoices.length === 0 ? <EmptyState icon={FileCheck2} title="Nenhuma nota fiscal lançada" description="Lance a primeira nota fiscal e ligue-a a uma Ordem de Serviço para conferir os valores." action={<Button onClick={() => { setForm(emptyForm); setLaunchOpen(true); }}><Plus aria-hidden="true" />Lançar nota fiscal</Button>} /> : <Table><TableHeader><TableRow><TableHead>Nota fiscal / fornecedor</TableHead><TableHead>Chave de acesso (44 dígitos)</TableHead><TableHead>O.S. ligada</TableHead><TableHead>Valor da O.S.</TableHead><TableHead>Orçamento</TableHead><TableHead>Valor da nota</TableHead><TableHead>Diferença</TableHead><TableHead>Situação</TableHead><TableHead>Ações</TableHead></TableRow></TableHeader><TableBody>{invoices.map((invoice) => <TableRow key={invoice.id}>
        <TableCell><strong className="font-mono text-xs">Nota {invoice.nf_number} · Série {invoice.nf_series}</strong><span className="block max-w-52 whitespace-normal text-xs text-muted-foreground">{invoice.supplier_name || "Fornecedor não informado"}</span><span className="mt-1 block text-xs text-muted-foreground">{invoice.unit_name || "Filial não ligada"}{invoice.issued_at ? ` · emissão ${formatDateTime(invoice.issued_at)}` : ""}</span>{invoice.due_at ? <span className="block text-xs text-muted-foreground">Vencimento {formatDateTime(invoice.due_at)}</span> : null}</TableCell>
        <TableCell className="min-w-80 whitespace-normal"><code className="break-all font-mono text-xs" title="Chave de acesso da nota fiscal">{invoice.access_key || "--"}</code><span className="mt-2 block">{/^\d{44}$/.test(invoice.access_key) ? <Badge variant="secondary"><CheckCircle2 aria-hidden="true" />Chave com 44 dígitos</Badge> : <Badge variant="destructive"><AlertTriangle aria-hidden="true" />Chave ausente ou incompleta</Badge>}</span></TableCell>
        <TableCell><div className="flex flex-col gap-1 font-mono text-xs">{invoice.work_order_code ? <span title="Ordem de Serviço">O.S. {invoice.work_order_code}</span> : <span className="text-muted-foreground">Sem O.S.</span>}<span title="Nota fiscal">Nota {invoice.nf_number}</span></div></TableCell>
        <TableCell className="font-mono tabular-nums">{invoice.work_order_code ? formatCurrency(invoice.os_amount) : "--"}</TableCell>
        <TableCell className="font-mono tabular-nums">{invoice.budget_code ? <><span className="block">{formatCurrency(invoice.budget_amount)}</span><span className="block text-xs text-muted-foreground">{invoice.budget_code}</span></> : <span className="text-muted-foreground">sem orçamento</span>}</TableCell>
        <TableCell className="font-mono font-semibold tabular-nums">{formatCurrency(invoice.nf_amount)}</TableCell>
        <TableCell>{invoice.match_status === "pending_nf" ? <Badge variant="outline">--</Badge> : invoice.divergence_amount === 0 ? <Badge variant="secondary">R$ 0,00</Badge> : <Badge variant="destructive">{formatCurrency(invoice.divergence_amount)}</Badge>}</TableCell>
        <TableCell><Badge variant={invoice.match_status === "divergent" ? "destructive" : invoice.match_status === "pending_nf" ? "outline" : "secondary"}>{statusLabels[invoice.match_status]}</Badge></TableCell>
        <TableCell><div className="flex min-w-56 flex-col gap-2"><Button size="sm" disabled={invoice.match_status === "reconciled" || reconcile.isPending} onClick={() => setApproveId(invoice.id)}><CheckCircle2 aria-hidden="true" />Aprovar conferência</Button><Button size="sm" variant="outline" disabled={reconcile.isPending} onClick={() => openContest(invoice)}><AlertTriangle aria-hidden="true" />Contestar diferença</Button></div></TableCell>
      </TableRow>)}</TableBody></Table>}</CardContent>
    </Card>

    <Dialog open={launchOpen} onOpenChange={(open) => { setLaunchOpen(open); if (!open) setForm(emptyForm); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Lançar nota fiscal</DialogTitle><DialogDescription>Ligue a nota a uma Ordem de Serviço (O.S.) para o sistema comparar o valor da nota com o valor executado na O.S.</DialogDescription></DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2"><Label htmlFor="nf-os">Ordem de Serviço (O.S.)</Label><Select value={form.osId} onValueChange={(value) => setForm((prev) => ({ ...prev, osId: value }))}><SelectTrigger id="nf-os" className="mt-2 w-full"><SelectValue placeholder="Selecione a O.S." /></SelectTrigger><SelectContent><SelectItem value="none">Sem O.S. ligada (pendente)</SelectItem>{orders.map((order) => <SelectItem key={order.id} value={order.id}>{order.code} · {order.vehicle_plate} · {formatCurrency(order.actual_cost || order.estimated_cost)}</SelectItem>)}</SelectContent></Select>{selectedOrder ? <p className="mt-1 text-xs text-muted-foreground">Valor executado na O.S.: {formatCurrency(selectedOrder.actual_cost || selectedOrder.estimated_cost)} · {selectedOrder.unit_name || "sem filial"}</p> : null}</div>
          <div><Label htmlFor="nf-number">Número da nota fiscal</Label><Input id="nf-number" value={form.nfNumber} onChange={(event) => setForm((prev) => ({ ...prev, nfNumber: event.target.value }))} placeholder="000.123.456" className="mt-2" /></div>
          <div><Label htmlFor="nf-series">Série</Label><Input id="nf-series" value={form.nfSeries} onChange={(event) => setForm((prev) => ({ ...prev, nfSeries: event.target.value }))} placeholder="1" className="mt-2" /></div>
          <div className="sm:col-span-2"><Label htmlFor="nf-key">Chave de acesso (44 dígitos)</Label><Input id="nf-key" value={form.accessKey} onChange={(event) => setForm((prev) => ({ ...prev, accessKey: event.target.value.replace(/\D/g, "").slice(0, 44) }))} placeholder="Só números" className="mt-2 font-mono" />{form.accessKey.length > 0 && form.accessKey.length !== 44 ? <p className="mt-1 text-xs text-destructive">{form.accessKey.length} de 44 dígitos.</p> : null}</div>
          <div><Label htmlFor="nf-supplier">Fornecedor</Label><Input id="nf-supplier" value={form.supplierName} onChange={(event) => setForm((prev) => ({ ...prev, supplierName: event.target.value }))} placeholder="Razão social do emitente" className="mt-2" /></div>
          <div><Label htmlFor="nf-amount">Valor da nota (R$)</Label><Input id="nf-amount" inputMode="decimal" value={form.nfAmount} onChange={(event) => setForm((prev) => ({ ...prev, nfAmount: event.target.value }))} placeholder="0,00" className="mt-2 font-mono" /></div>
          <div><Label htmlFor="nf-due">Vencimento</Label><Input id="nf-due" type="date" value={form.dueAt} onChange={(event) => setForm((prev) => ({ ...prev, dueAt: event.target.value }))} className="mt-2" /></div>
          {selectedOrder && canLaunch ? <div className="sm:col-span-2 rounded-lg border p-3 text-xs"><span className="font-medium">Conferência prévia: </span>{Math.abs(amount - (selectedOrder.actual_cost || selectedOrder.estimated_cost)) < 0.01 ? <Badge variant="secondary"><CheckCircle2 aria-hidden="true" />Confere com a O.S.</Badge> : <Badge variant="destructive"><AlertTriangle aria-hidden="true" />Diferença de {formatCurrency(amount - (selectedOrder.actual_cost || selectedOrder.estimated_cost))}</Badge>}</div> : null}
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setLaunchOpen(false)}>Cancelar</Button><Button disabled={!canLaunch || launch.isPending} onClick={submitLaunch}><CheckCircle2 aria-hidden="true" />{launch.isPending ? "Lançando..." : "Lançar nota fiscal"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>

    {contestInvoice ? <ConfirmDialog open onOpenChange={(open) => { if (!open) setContestId(undefined); }} variant="reason" reasonLabel="Motivo da contestação" reasonPlaceholder="Ex.: nota acima do valor executado na O.S." minReasonLength={3} title={`Contestar a diferença da nota fiscal ${contestInvoice.nf_number}?`} description={`${contestInvoice.supplier_name || "Fornecedor não informado"} · diferença de ${formatCurrency(contestInvoice.divergence_amount)}. O motivo fica registrado no histórico de ações.`} confirmLabel="Contestar diferença" pending={reconcile.isPending} onConfirm={(reason) => reconcile.mutate({ id: contestInvoice.id, action: "contest_divergence", note: reason })} /> : null}
    {approveInvoice ? <ConfirmDialog open onOpenChange={(open) => { if (!open) setApproveId(undefined); }} title={`Aprovar a conferência da nota fiscal ${approveInvoice.nf_number}?`} description={approveInvoice.divergence_amount === 0 ? "A nota confere com a O.S. e será marcada como aprovada." : `Há uma diferença de ${formatCurrency(approveInvoice.divergence_amount)} entre a nota e a O.S. Ao aprovar, a nota será dada como conferida mesmo assim.`} confirmLabel="Aprovar conferência" tone="default" pending={reconcile.isPending} onConfirm={() => reconcile.mutate({ id: approveInvoice.id, action: "approve_match" })} /> : null}
  </div>;
}
