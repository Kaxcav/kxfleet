import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, FileCheck2, ReceiptText, Scale } from "lucide-react";
import { toast } from "sonner";
import {
  Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Dialog,
  DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, EmptyState,
  Input, KpiTile, Label, Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { opsApi, type FinancialInvoice } from "../../lib/ops-api";
import { useBusinessContext } from "../shared/api";
import { ErrorState, formatDateTime, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { formatCurrency, formatPercent } from "./module-utils";

type ReconcileAction = Parameters<typeof opsApi.reconcileInvoice>[1];
interface FinancialData { items: FinancialInvoice[] }

const statusLabels: Record<FinancialInvoice["match_status"], string> = { matched: "Conciliado 100%", divergent: "Divergência detectada", pending_nf: "Aguardando NF-e", reconciled: "Conciliação aprovada" };

export function FinanceiroPage() {
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const [contestId, setContestId] = useState<string | undefined>();
  const [contestNote, setContestNote] = useState("");
  const query = useQuery<FinancialData>({ queryKey: ["financeiro", tenantId], queryFn: () => opsApi.listFinancial() });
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

  if (query.isPending) return <><ModuleHeader slug="financeiro" title="Conciliação financeira" description="Three-Way Match entre OS, orçamento e NF-e." /><PageSkeleton cards={4} /></>;
  if (query.error) return <><ModuleHeader slug="financeiro" title="Conciliação financeira" description="Three-Way Match entre OS, orçamento e NF-e." /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

  const invoices = query.data.items;
  const totalInvoiced = invoices.reduce((sum, invoice) => sum + invoice.nf_amount, 0);
  const fullyMatched = invoices.filter((invoice) => (invoice.match_status === "matched" || invoice.match_status === "reconciled") && invoice.divergence_amount === 0 && invoice.os_amount === invoice.budget_amount && invoice.budget_amount === invoice.nf_amount);
  const matchedPct = invoices.length > 0 ? (fullyMatched.length / invoices.length) * 100 : 0;
  const divergences = invoices.filter((invoice) => invoice.match_status === "divergent" || invoice.divergence_amount !== 0);
  const auditedSavings = invoices.filter((invoice) => invoice.match_status === "matched" || invoice.match_status === "reconciled").reduce((sum, invoice) => sum + Math.max(0, invoice.budget_amount - invoice.nf_amount), 0);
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

  return <div>
    <ModuleHeader slug="financeiro" title="Conciliação financeira" description="Auditoria Three-Way Match de O.S., orçamento e Nota Fiscal Eletrônica." actions={<Badge variant="outline"><ReceiptText aria-hidden="true" />{invoices.length} NF-e analisada(s)</Badge>} />
    <section aria-label="Resumo financeiro" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTile label="Total Faturado NF-e" value={formatCurrency(totalInvoiced)} intent="neutral" />
      <KpiTile label="Conciliado 100%" value={formatPercent(matchedPct)} intent={matchedPct === 100 && invoices.length > 0 ? "ok" : "warn"} />
      <KpiTile label="Divergências Detectadas" value={divergences.length} intent={divergences.length > 0 ? "fail" : "ok"} />
      <KpiTile label="Economia Auditada" value={formatCurrency(auditedSavings)} intent="ok" />
    </section>
    <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground"><span>{fullyMatched.length} de {invoices.length} documentos com OS, orçamento e NF-e em igualdade.</span><span>Divergência absoluta: {formatCurrency(divergences.reduce((sum, invoice) => sum + Math.abs(invoice.divergence_amount), 0))}.</span><span>Economia auditada considera NF-e conciliada abaixo do orçamento aprovado.</span></div>

    <Card className="mt-6">
      <CardHeader><CardTitle className="flex items-center gap-2"><Scale className="size-5" aria-hidden="true" />Conciliação Three-Way Match (O.S. × Orçamento × NF-e)</CardTitle><CardDescription>Confira os três valores e a chave de acesso de 44 dígitos antes de aprovar ou contestar o documento.</CardDescription></CardHeader>
      <CardContent>{invoices.length === 0 ? <EmptyState icon={FileCheck2} title="Nenhuma NF-e para conciliar" description="Não há documentos fiscais disponíveis neste recorte." action={<Button onClick={() => void query.refetch()}>Atualizar documentos</Button>} /> : <Table><TableHeader><TableRow><TableHead>NF-e / fornecedor</TableHead><TableHead>Chave de acesso · 44 dígitos</TableHead><TableHead>O.S. × Orçamento × NF-e</TableHead><TableHead>Valor OS</TableHead><TableHead>Valor Orçamento</TableHead><TableHead>Valor NF</TableHead><TableHead>Divergência em R$</TableHead><TableHead>Status</TableHead><TableHead>Ações</TableHead></TableRow></TableHeader><TableBody>{invoices.map((invoice) => <TableRow key={invoice.id}>
        <TableCell><strong className="font-mono text-xs">NF-e {invoice.nf_number} · Série {invoice.nf_series}</strong><span className="block max-w-52 whitespace-normal text-xs text-muted-foreground">{invoice.supplier_name}</span><span className="mt-1 block text-xs text-muted-foreground">{invoice.unit_name} · emissão {formatDateTime(invoice.issued_at)}</span><span className="block text-xs text-muted-foreground">Vencimento {formatDateTime(invoice.due_at)}</span></TableCell>
        <TableCell className="min-w-80 whitespace-normal"><code className="break-all font-mono text-xs" title="Chave de acesso da NF-e">{invoice.access_key}</code><span className="mt-2 block">{/^\d{44}$/.test(invoice.access_key) ? <Badge variant="secondary"><CheckCircle2 aria-hidden="true" />44 dígitos válidos</Badge> : <Badge variant="destructive"><AlertTriangle aria-hidden="true" />Chave inválida</Badge>}</span></TableCell>
        <TableCell><div className="flex flex-col gap-1 font-mono text-xs"><span title="Ordem de Serviço">O.S. {invoice.work_order_code}</span><span title="Orçamento">Orç. {invoice.budget_code}</span><span title="Nota Fiscal Eletrônica">NF-e {invoice.nf_number}</span>{invoice.acquisition_code ? <span className="text-muted-foreground">{invoice.acquisition_code}</span> : null}</div></TableCell>
        <TableCell className="font-mono tabular-nums">{formatCurrency(invoice.os_amount)}</TableCell>
        <TableCell className="font-mono tabular-nums">{formatCurrency(invoice.budget_amount)}</TableCell>
        <TableCell className="font-mono font-semibold tabular-nums">{formatCurrency(invoice.nf_amount)}</TableCell>
        <TableCell>{invoice.divergence_amount === 0 ? <Badge variant="secondary">R$ 0,00</Badge> : <Badge variant="destructive">{formatCurrency(invoice.divergence_amount)}</Badge>}</TableCell>
        <TableCell><Badge variant={invoice.match_status === "divergent" ? "destructive" : invoice.match_status === "pending_nf" ? "outline" : "secondary"}>{statusLabels[invoice.match_status]}</Badge></TableCell>
        <TableCell><div className="flex min-w-56 flex-col gap-2"><Button size="sm" disabled={invoice.match_status === "reconciled" || reconcile.isPending} onClick={() => reconcile.mutate({ id: invoice.id, action: "approve_match" })}><CheckCircle2 aria-hidden="true" />Aprovar Conciliação</Button><Button size="sm" variant="outline" disabled={reconcile.isPending} onClick={() => openContest(invoice)}><AlertTriangle aria-hidden="true" />Contestar Divergência</Button></div></TableCell>
      </TableRow>)}</TableBody></Table>}</CardContent>
    </Card>

    <Dialog open={Boolean(contestInvoice)} onOpenChange={(open) => { if (!open) { setContestId(undefined); setContestNote(""); } }}><DialogContent><DialogHeader><DialogTitle>Contestar divergência da NF-e</DialogTitle><DialogDescription>{contestInvoice ? `NF-e ${contestInvoice.nf_number} · ${contestInvoice.supplier_name} · divergência de ${formatCurrency(contestInvoice.divergence_amount)}.` : ""}</DialogDescription></DialogHeader><div><Label htmlFor="contest-reason">Motivo da contestação</Label><Input id="contest-reason" value={contestNote} onChange={(event) => setContestNote(event.target.value)} placeholder="Ex.: NF-e R$ 210,00 acima do orçamento aprovado" className="mt-2" /><p className="mt-2 text-xs text-muted-foreground">O motivo será enviado com a contestação para a trilha de auditoria financeira.</p></div><DialogFooter><Button variant="outline" onClick={() => { setContestId(undefined); setContestNote(""); }}>Cancelar</Button><Button variant="destructive" disabled={contestNote.trim().length < 3 || reconcile.isPending} onClick={contest}><AlertTriangle aria-hidden="true" />{reconcile.isPending ? "Registrando..." : "Confirmar contestação"}</Button></DialogFooter></DialogContent></Dialog>
  </div>;
}
