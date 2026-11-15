import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, FileCheck2, Plus, ReceiptText, Scale } from "lucide-react";
import { toast } from "sonner";
import {
  Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Dialog,
  DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, EmptyState,
  Input, KpiTile, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { opsApi, type FinancialInvoice, type ServiceOrderItem } from "../../lib/ops-api";
import { useBusinessContext } from "../shared/api";
import { ErrorState, formatDateTime, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { formatCurrency, formatPercent } from "./module-utils";

type ReconcileAction = Parameters<typeof opsApi.reconcileInvoice>[1];
interface FinancialData { items: FinancialInvoice[] }

const statusLabels: Record<FinancialInvoice["match_status"], string> = { matched: "Conciliado OS × NF-e", divergent: "Divergência detectada", pending_nf: "Sem OS vinculada", reconciled: "Conciliação aprovada" };

const emptyForm = { osId: "none", nfNumber: "", nfSeries: "1", accessKey: "", supplierName: "", nfAmount: "", dueAt: "" };

export function FinanceiroPage() {
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const [contestId, setContestId] = useState<string | undefined>();
  const [contestNote, setContestNote] = useState("");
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
        setContestNote("");
        toast.success(`Divergência da NF-e ${updated.nf_number} contestada e registrada para auditoria.`);
      } else {
        toast.success(`Conciliação da NF-e ${updated.nf_number} aprovada.`);
      }
    },
    onError: (error) => toast.error(`Não foi possível concluir a conciliação: ${error.message}`),
  });

  const launch = useMutation({
    mutationFn: (payload: Partial<FinancialInvoice>) => opsApi.createFinancialInvoice(payload),
    onSuccess: (created) => {
      queryClient.setQueryData<FinancialData>(["financeiro", tenantId], (current) => current ? { items: [created, ...current.items] } : { items: [created] });
      setLaunchOpen(false);
      setForm(emptyForm);
      toast.success(`NF-e ${created.nf_number} lançada e conciliada contra a OS.`);
    },
    onError: (error) => toast.error(`Não foi possível lançar a NF-e: ${error.message}`),
  });

  if (query.isPending) return <><ModuleHeader slug="financeiro" title="Conciliação financeira" description="Match entre a OS real e a NF-e lançada." /><PageSkeleton cards={4} /></>;
  if (query.error) return <><ModuleHeader slug="financeiro" title="Conciliação financeira" description="Match entre a OS real e a NF-e lançada." /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

  const invoices = query.data.items;
  const totalInvoiced = invoices.reduce((sum, invoice) => sum + invoice.nf_amount, 0);
  const fullyMatched = invoices.filter((invoice) => (invoice.match_status === "matched" || invoice.match_status === "reconciled") && invoice.divergence_amount === 0);
  const matchedPct = invoices.length > 0 ? (fullyMatched.length / invoices.length) * 100 : 0;
  const divergences = invoices.filter((invoice) => invoice.match_status === "divergent");
  const divergenceTotal = divergences.reduce((sum, invoice) => sum + Math.abs(invoice.divergence_amount), 0);
  const contestInvoice = invoices.find((invoice) => invoice.id === contestId);

  const openContest = (invoice: FinancialInvoice) => {
    setContestId(invoice.id);
    setContestNote("");
  };
  const contest = () => {
    if (!contestInvoice || contestNote.trim().length < 3) {
      toast.error("Descreva o motivo da contestação para registrar a auditoria.");
      return;
    }
    reconcile.mutate({ id: contestInvoice.id, action: "contest_divergence", note: contestNote.trim() });
  };

  const amount = Number(form.nfAmount.replace(",", "."));
  const canLaunch = form.nfNumber.trim().length > 0 && Number.isFinite(amount) && amount > 0;
  const submitLaunch = () => {
    if (!canLaunch) {
      toast.error("Informe o número da NF-e e um valor maior que zero.");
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
    <ModuleHeader slug="financeiro" title="Conciliação financeira" description="Match da NF-e contra a OS real e, quando existir, contra o orçamento aprovado da mesma OS." actions={<div className="flex items-center gap-2"><Badge variant="outline"><ReceiptText aria-hidden="true" />{invoices.length} NF-e</Badge><Button size="sm" onClick={() => { setForm(emptyForm); setLaunchOpen(true); }}><Plus aria-hidden="true" />Lançar NF-e</Button></div>} />
    <section aria-label="Resumo financeiro" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTile label="Total Faturado NF-e" value={formatCurrency(totalInvoiced)} intent="neutral" />
      <KpiTile label="Conciliado OS × NF-e" value={formatPercent(matchedPct)} intent={matchedPct === 100 && invoices.length > 0 ? "ok" : "warn"} />
      <KpiTile label="Divergências Detectadas" value={divergences.length} intent={divergences.length > 0 ? "fail" : "ok"} />
      <KpiTile label="Divergência Absoluta" value={formatCurrency(divergenceTotal)} intent={divergenceTotal > 0 ? "warn" : "ok"} />
    </section>
    <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground"><span>{fullyMatched.length} de {invoices.length} NF-e com valor igual ao executado na OS.</span><span>Divergência absoluta somada: {formatCurrency(divergenceTotal)}.</span><span>Valor da OS deriva de service_orders.actual_cost — nada digitado em duplicidade.</span></div>

    <Card className="mt-6">
      <CardHeader><CardTitle className="flex items-center gap-2"><Scale className="size-5" aria-hidden="true" />Conciliação OS × Orçamento × NF-e</CardTitle><CardDescription>Confira o valor executado na OS, o valor da NF-e e a chave de acesso de 44 dígitos antes de aprovar ou contestar o documento.</CardDescription></CardHeader>
      <CardContent>{invoices.length === 0 ? <EmptyState icon={FileCheck2} title="Nenhuma NF-e lançada" description="Lance a primeira nota fiscal e vincule-a a uma Ordem de Serviço real para conciliar os valores." action={<Button onClick={() => { setForm(emptyForm); setLaunchOpen(true); }}><Plus aria-hidden="true" />Lançar NF-e</Button>} /> : <Table><TableHeader><TableRow><TableHead>NF-e / fornecedor</TableHead><TableHead>Chave de acesso · 44 dígitos</TableHead><TableHead>O.S. vinculada</TableHead><TableHead>Valor OS</TableHead><TableHead>Orçamento</TableHead><TableHead>Valor NF</TableHead><TableHead>Divergência em R$</TableHead><TableHead>Status</TableHead><TableHead>Ações</TableHead></TableRow></TableHeader><TableBody>{invoices.map((invoice) => <TableRow key={invoice.id}>
        <TableCell><strong className="font-mono text-xs">NF-e {invoice.nf_number} · Série {invoice.nf_series}</strong><span className="block max-w-52 whitespace-normal text-xs text-muted-foreground">{invoice.supplier_name || "Fornecedor não informado"}</span><span className="mt-1 block text-xs text-muted-foreground">{invoice.unit_name || "Unidade não vinculada"}{invoice.issued_at ? ` · emissão ${formatDateTime(invoice.issued_at)}` : ""}</span>{invoice.due_at ? <span className="block text-xs text-muted-foreground">Vencimento {formatDateTime(invoice.due_at)}</span> : null}</TableCell>
        <TableCell className="min-w-80 whitespace-normal"><code className="break-all font-mono text-xs" title="Chave de acesso da NF-e">{invoice.access_key || "—"}</code><span className="mt-2 block">{/^\d{44}$/.test(invoice.access_key) ? <Badge variant="secondary"><CheckCircle2 aria-hidden="true" />44 dígitos válidos</Badge> : <Badge variant="destructive"><AlertTriangle aria-hidden="true" />Chave ausente/ inválida</Badge>}</span></TableCell>
        <TableCell><div className="flex flex-col gap-1 font-mono text-xs">{invoice.work_order_code ? <span title="Ordem de Serviço">O.S. {invoice.work_order_code}</span> : <span className="text-muted-foreground">Sem OS</span>}<span title="Nota Fiscal Eletrônica">NF-e {invoice.nf_number}</span></div></TableCell>
        <TableCell className="font-mono tabular-nums">{invoice.work_order_code ? formatCurrency(invoice.os_amount) : "—"}</TableCell>
        <TableCell className="font-mono tabular-nums">{invoice.budget_code ? <><span className="block">{formatCurrency(invoice.budget_amount)}</span><span className="block text-xs text-muted-foreground">{invoice.budget_code}</span></> : <span className="text-muted-foreground">sem orçamento</span>}</TableCell>
        <TableCell className="font-mono font-semibold tabular-nums">{formatCurrency(invoice.nf_amount)}</TableCell>
        <TableCell>{invoice.match_status === "pending_nf" ? <Badge variant="outline">—</Badge> : invoice.divergence_amount === 0 ? <Badge variant="secondary">R$ 0,00</Badge> : <Badge variant="destructive">{formatCurrency(invoice.divergence_amount)}</Badge>}</TableCell>
        <TableCell><Badge variant={invoice.match_status === "divergent" ? "destructive" : invoice.match_status === "pending_nf" ? "outline" : "secondary"}>{statusLabels[invoice.match_status]}</Badge></TableCell>
        <TableCell><div className="flex min-w-56 flex-col gap-2"><Button size="sm" disabled={invoice.match_status === "reconciled" || reconcile.isPending} onClick={() => reconcile.mutate({ id: invoice.id, action: "approve_match" })}><CheckCircle2 aria-hidden="true" />Aprovar Conciliação</Button><Button size="sm" variant="outline" disabled={reconcile.isPending} onClick={() => openContest(invoice)}><AlertTriangle aria-hidden="true" />Contestar Divergência</Button></div></TableCell>
      </TableRow>)}</TableBody></Table>}</CardContent>
    </Card>

    <Dialog open={launchOpen} onOpenChange={(open) => { setLaunchOpen(open); if (!open) setForm(emptyForm); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Lançar NF-e</DialogTitle><DialogDescription>Vincule a nota a uma Ordem de Serviço real para conciliar automaticamente o valor da NF-e contra o valor executado na OS.</DialogDescription></DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2"><Label htmlFor="nf-os">Ordem de Serviço</Label><Select value={form.osId} onValueChange={(value) => setForm((prev) => ({ ...prev, osId: value }))}><SelectTrigger id="nf-os" className="mt-2 w-full"><SelectValue placeholder="Selecione a OS" /></SelectTrigger><SelectContent><SelectItem value="none">Sem OS vinculada (pendente)</SelectItem>{orders.map((order) => <SelectItem key={order.id} value={order.id}>{order.code} · {order.vehicle_plate} · {formatCurrency(order.actual_cost || order.estimated_cost)}</SelectItem>)}</SelectContent></Select>{selectedOrder ? <p className="mt-1 text-xs text-muted-foreground">Valor executado na OS: {formatCurrency(selectedOrder.actual_cost || selectedOrder.estimated_cost)} · {selectedOrder.unit_name || "sem unidade"}</p> : null}</div>
          <div><Label htmlFor="nf-number">Número da NF-e</Label><Input id="nf-number" value={form.nfNumber} onChange={(event) => setForm((prev) => ({ ...prev, nfNumber: event.target.value }))} placeholder="000.123.456" className="mt-2" /></div>
          <div><Label htmlFor="nf-series">Série</Label><Input id="nf-series" value={form.nfSeries} onChange={(event) => setForm((prev) => ({ ...prev, nfSeries: event.target.value }))} placeholder="1" className="mt-2" /></div>
          <div className="sm:col-span-2"><Label htmlFor="nf-key">Chave de acesso · 44 dígitos</Label><Input id="nf-key" value={form.accessKey} onChange={(event) => setForm((prev) => ({ ...prev, accessKey: event.target.value.replace(/\D/g, "").slice(0, 44) }))} placeholder="Chave numérica da NF-e" className="mt-2 font-mono" />{form.accessKey.length > 0 && form.accessKey.length !== 44 ? <p className="mt-1 text-xs text-destructive">{form.accessKey.length}/44 dígitos.</p> : null}</div>
          <div><Label htmlFor="nf-supplier">Fornecedor</Label><Input id="nf-supplier" value={form.supplierName} onChange={(event) => setForm((prev) => ({ ...prev, supplierName: event.target.value }))} placeholder="Razão social do emitente" className="mt-2" /></div>
          <div><Label htmlFor="nf-amount">Valor da NF-e (R$)</Label><Input id="nf-amount" inputMode="decimal" value={form.nfAmount} onChange={(event) => setForm((prev) => ({ ...prev, nfAmount: event.target.value }))} placeholder="0,00" className="mt-2 font-mono" /></div>
          <div><Label htmlFor="nf-due">Vencimento</Label><Input id="nf-due" type="date" value={form.dueAt} onChange={(event) => setForm((prev) => ({ ...prev, dueAt: event.target.value }))} className="mt-2" /></div>
          {selectedOrder && canLaunch ? <div className="sm:col-span-2 rounded-lg border p-3 text-xs"><span className="font-medium">Prévia da conciliação: </span>{Math.abs(amount - (selectedOrder.actual_cost || selectedOrder.estimated_cost)) < 0.01 ? <Badge variant="secondary"><CheckCircle2 aria-hidden="true" />Conciliado (igual à OS)</Badge> : <Badge variant="destructive"><AlertTriangle aria-hidden="true" />Divergência de {formatCurrency(amount - (selectedOrder.actual_cost || selectedOrder.estimated_cost))}</Badge>}</div> : null}
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setLaunchOpen(false)}>Cancelar</Button><Button disabled={!canLaunch || launch.isPending} onClick={submitLaunch}><CheckCircle2 aria-hidden="true" />{launch.isPending ? "Lançando..." : "Lançar NF-e"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={Boolean(contestInvoice)} onOpenChange={(open) => { if (!open) { setContestId(undefined); setContestNote(""); } }}><DialogContent><DialogHeader><DialogTitle>Contestar divergência da NF-e</DialogTitle><DialogDescription>{contestInvoice ? `NF-e ${contestInvoice.nf_number} · ${contestInvoice.supplier_name || "fornecedor não informado"} · divergência de ${formatCurrency(contestInvoice.divergence_amount)}.` : ""}</DialogDescription></DialogHeader><div><Label htmlFor="contest-reason">Motivo da contestação</Label><Input id="contest-reason" value={contestNote} onChange={(event) => setContestNote(event.target.value)} placeholder="Ex.: NF-e acima do valor executado na OS" className="mt-2" /><p className="mt-2 text-xs text-muted-foreground">O motivo será enviado com a contestação para a trilha de auditoria financeira.</p></div><DialogFooter><Button variant="outline" onClick={() => { setContestId(undefined); setContestNote(""); }}>Cancelar</Button><Button variant="destructive" disabled={contestNote.trim().length < 3 || reconcile.isPending} onClick={contest}><AlertTriangle aria-hidden="true" />{reconcile.isPending ? "Registrando..." : "Confirmar contestação"}</Button></DialogFooter></DialogContent></Dialog>
  </div>;
}
