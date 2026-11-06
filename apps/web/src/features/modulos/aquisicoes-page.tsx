import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, ExternalLink, GitCompareArrows, MessageSquare, PackageCheck, ShieldCheck, ShoppingCart, TimerReset, Trophy } from "lucide-react";
import { toast } from "sonner";
import {
  Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Dialog,
  DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, EmptyState,
  Input, KpiTile, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Tabs, TabsContent, TabsList, TabsTrigger,
} from "ui";
import { computeBestMix, opsApi, type AcquisitionOrder, type BudgetApproval, type Distributor } from "../../lib/ops-api";
import { useBusinessContext } from "../shared/api";
import { ErrorState, formatDateTime, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { formatCurrency, formatPercent } from "./module-utils";

interface AcquisitionsData { acquisitions: AcquisitionOrder[]; budgets: BudgetApproval[]; distributors: Distributor[] }

const phases: { id: AcquisitionOrder["phase"]; label: string }[] = [
  { id: "1_regulation", label: "1. Regulação" },
  { id: "2_quoting", label: "2. Cotação" },
  { id: "3_technical_approval", label: "3. Aprovação Técnica" },
  { id: "4_purchase_orders", label: "4. Pedidos (PO)" },
  { id: "5_completed", label: "5. Concluído / NF" },
];
const priorityLabels: Record<AcquisitionOrder["priority"], string> = { normal: "Normal", urgent: "Urgente", critical_aog: "Crítica · Veículo parado (AOG)" };
const budgetStatusLabels: Record<BudgetApproval["status"], string> = { pending_approval: "Aguardando aprovação", approved: "Aprovado", contested: "Contestado", rejected: "Rejeitado" };
const chatChannels: { id: AcquisitionOrder["chats"][number]["channel"]; label: string }[] = [
  { id: "supplier", label: "Fornecedor" },
  { id: "internal", label: "Equipe Interna" },
  { id: "approver", label: "Aprovadores" },
];

export function AquisicoesPage() {
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const [selectedId, setSelectedId] = useState("");
  const [quoteDialogOpen, setQuoteDialogOpen] = useState(false);
  const [quoteItemId, setQuoteItemId] = useState("");
  const [quoteSupplierId, setQuoteSupplierId] = useState("");
  const [unitPrice, setUnitPrice] = useState(0);
  const [leadDays, setLeadDays] = useState(0);
  const [brand, setBrand] = useState("");
  const [inStock, setInStock] = useState(true);
  const query = useQuery<AcquisitionsData>({ queryKey: ["aquisicoes", tenantId], queryFn: () => opsApi.listAcquisitions() });
  const updateAcquisition = (updated: AcquisitionOrder) => queryClient.setQueryData<AcquisitionsData>(["aquisicoes", tenantId], (current) => current ? { ...current, acquisitions: current.acquisitions.map((acquisition) => acquisition.id === updated.id ? updated : acquisition) } : current);
  const advancePhase = useMutation({
    mutationFn: ({ id, phase }: { id: string; phase: AcquisitionOrder["phase"] }) => opsApi.advanceAcquisitionPhase(id, phase),
    onSuccess: (updated) => {
      updateAcquisition(updated);
      toast.success(`${updated.code} avançou para ${phases.find((phase) => phase.id === updated.phase)?.label ?? updated.phase}.`);
    },
    onError: (error) => toast.error(`Não foi possível avançar a aquisição: ${error.message}`),
  });
  const submitQuote = useMutation({
    mutationFn: ({ acquisitionId, cell }: { acquisitionId: string; cell: Parameters<typeof opsApi.submitSupplierQuote>[1] }) => opsApi.submitSupplierQuote(acquisitionId, cell),
    onSuccess: (updated) => {
      updateAcquisition(updated);
      setQuoteDialogOpen(false);
      toast.success(`Cotação atualizada em ${updated.code}. O Best-Mix foi recalculado.`);
    },
    onError: (error) => toast.error(`Não foi possível salvar a cotação: ${error.message}`),
  });

  if (query.isPending) return <><ModuleHeader slug="aquisicoes" title="Aquisições e cotações" description="P2P, comparação de propostas e otimização Best-Mix." /><PageSkeleton cards={4} /></>;
  if (query.error) return <><ModuleHeader slug="aquisicoes" title="Aquisições e cotações" description="P2P, comparação de propostas e otimização Best-Mix." /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

  const { acquisitions, budgets, distributors } = query.data;
  const selected = acquisitions.find((acquisition) => acquisition.id === selectedId) ?? acquisitions[0];
  const potentialSavings = acquisitions.reduce((sum, acquisition) => sum + (acquisition.quotes.length > 0 ? computeBestMix(acquisition).lowest_price_mix.savings : 0), 0);
  const phaseIndex = selected ? phases.findIndex((phase) => phase.id === selected.phase) : -1;
  const nextPhase = phaseIndex >= 0 ? phases[phaseIndex + 1] : undefined;
  const suppliers = selected ? Array.from(new Map([
    ...distributors.map((supplier) => ({ id: supplier.id, name: supplier.name })),
    ...selected.quotes.map((quote) => ({ id: quote.supplier_id, name: quote.supplier_name })),
  ].map((supplier) => [supplier.id, supplier])).values()) : [];
  const bestMix = selected && selected.quotes.length > 0 ? computeBestMix(selected) : undefined;
  const hasCompleteSingleSupplier = selected ? suppliers.some((supplier) => selected.items.every((item) => selected.quotes.some((quote) => quote.supplier_id === supplier.id && quote.item_id === item.id))) : false;

  const openQuote = (itemId: string, supplierId: string) => {
    if (!selected) return;
    const item = selected.items.find((candidate) => candidate.id === itemId);
    const quote = selected.quotes.find((candidate) => candidate.item_id === itemId && candidate.supplier_id === supplierId);
    setQuoteItemId(itemId);
    setQuoteSupplierId(supplierId);
    setUnitPrice(quote?.unit_price ?? item?.reference_price ?? 0);
    setLeadDays(quote?.lead_days ?? distributors.find((supplier) => supplier.id === supplierId)?.lead_days ?? 1);
    setBrand(quote?.brand_offered ?? "");
    setInStock(quote?.in_stock ?? true);
    setQuoteDialogOpen(true);
  };
  const saveQuote = () => {
    if (!selected || !quoteItemId || !quoteSupplierId || unitPrice <= 0 || leadDays < 0 || !brand.trim()) {
      toast.error("Informe preço, prazo e marca oferecida para salvar a cotação.");
      return;
    }
    const supplier = suppliers.find((candidate) => candidate.id === quoteSupplierId);
    const previous = selected.quotes.find((quote) => quote.item_id === quoteItemId && quote.supplier_id === quoteSupplierId);
    if (!supplier) return;
    submitQuote.mutate({ acquisitionId: selected.id, cell: { supplier_id: supplier.id, supplier_name: supplier.name, item_id: quoteItemId, unit_price: unitPrice, lead_days: leadDays, brand_offered: brand.trim(), in_stock: inStock, selected: previous?.selected } });
  };

  return <div>
    <ModuleHeader slug="aquisicoes" title="Aquisições e cotações" description="Cinco fases do P2P, mapa comparativo e decisão automatizada por custo e lead time." actions={<Badge variant="outline"><ShoppingCart aria-hidden="true" />{acquisitions.length} aquisição(ões)</Badge>} />
    <section aria-label="Resumo de aquisições" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTile label="Aquisições em andamento" value={acquisitions.filter((acquisition) => acquisition.phase !== "5_completed").length} intent="neutral" />
      <KpiTile label="Em cotação" value={acquisitions.filter((acquisition) => acquisition.phase === "2_quoting").length} intent="warn" />
      <KpiTile label="Economia potencial Best-Mix" value={formatCurrency(potentialSavings)} intent="ok" />
      <KpiTile label="Orçamentos aguardando 2FA" value={budgets.filter((budget) => budget.status === "pending_approval" && budget.requires_2fa).length} intent="warn" />
    </section>

    {!selected ? <Card className="mt-6"><CardContent><EmptyState icon={ShoppingCart} title="Nenhuma aquisição disponível" description="Cestas de ressuprimento e solicitações P2P aparecerão aqui para cotação." action={<Button onClick={() => void query.refetch()}>Atualizar aquisições</Button>} /></CardContent></Card> : <>
      <Card className="mt-6">
        <CardHeader><div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between"><div><CardTitle>{selected.code} · {selected.title}</CardTitle><CardDescription>{selected.unit_name}{selected.vehicle_plate ? ` · ${selected.vehicle_plate}` : ""}{selected.work_order_code ? ` · ${selected.work_order_code}` : ""} · aberta em {formatDateTime(selected.created_at)}</CardDescription></div><Badge variant={selected.priority === "critical_aog" ? "destructive" : "secondary"}>{priorityLabels[selected.priority]}</Badge></div></CardHeader>
        <CardContent><div className="flex flex-col gap-3 sm:flex-row sm:items-end"><div className="min-w-64 flex-1"><Label htmlFor="acquisition-selector">Aquisição em análise</Label><Select value={selected.id} onValueChange={setSelectedId}><SelectTrigger id="acquisition-selector" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent>{acquisitions.map((acquisition) => <SelectItem key={acquisition.id} value={acquisition.id}>{acquisition.code} · {acquisition.title}</SelectItem>)}</SelectContent></Select></div><Button variant="outline" asChild><a href={`/cotacao-externa/${selected.external_supplier_token}`} target="_blank" rel="noreferrer"><ExternalLink aria-hidden="true" />Portal externo de cotação</a></Button></div></CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader><CardTitle>5 Fases do P2P</CardTitle><CardDescription>Fluxo auditável da regulação da demanda ao recebimento da nota fiscal.</CardDescription></CardHeader>
        <CardContent><ol className="grid gap-3 md:grid-cols-5">{phases.map((phase, index) => <li key={phase.id} aria-current={index === phaseIndex ? "step" : undefined} className={`rounded-lg border p-3 ${index === phaseIndex ? "border-primary" : ""}`}><div className="flex items-center gap-2">{index < phaseIndex ? <CheckCircle2 className="size-5 shrink-0 text-status-ok" aria-hidden="true" /> : <span className={`flex size-5 shrink-0 items-center justify-center rounded-full border font-mono text-xs ${index === phaseIndex ? "border-primary" : ""}`}>{index + 1}</span>}<span className={`text-sm font-medium ${index <= phaseIndex ? "" : "text-muted-foreground"}`}>{phase.label}</span></div></li>)}</ol>
          <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div className="text-sm text-muted-foreground">{selected.purchase_order_code ? <span className="mr-4">PO: <strong className="font-mono text-foreground">{selected.purchase_order_code}</strong></span> : null}{selected.nf_number ? <span>NF: <strong className="font-mono text-foreground">{selected.nf_number}</strong></span> : null}{!selected.purchase_order_code && !selected.nf_number ? `Fase atual: ${phases[phaseIndex]?.label ?? selected.phase}` : null}</div><Button disabled={!nextPhase || advancePhase.isPending} onClick={() => { if (nextPhase) advancePhase.mutate({ id: selected.id, phase: nextPhase.id }); }}>{advancePhase.isPending ? "Avançando..." : nextPhase ? <>Avançar para {nextPhase.label}<ArrowRight aria-hidden="true" /></> : <><CheckCircle2 aria-hidden="true" />P2P concluído</>}</Button></div>
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader><CardTitle className="flex items-center gap-2"><GitCompareArrows className="size-5" aria-hidden="true" />Mapa Comparativo de Cotação Lado a Lado</CardTitle><CardDescription>Itens nas linhas × fornecedores nas colunas. Os selos destacam menor preço e menor prazo por item; clique em uma célula para enviar ou revisar a proposta.</CardDescription></CardHeader>
        <CardContent>{selected.items.length === 0 ? <EmptyState title="Nenhum item na aquisição" description="Inclua itens na regulação para iniciar o mapa comparativo." /> : <Table><TableHeader><TableRow><TableHead className="min-w-56">Item</TableHead>{suppliers.map((supplier) => <TableHead key={supplier.id} className="min-w-56">{supplier.name}</TableHead>)}</TableRow></TableHeader><TableBody>{selected.items.map((item) => {
          const itemQuotes = selected.quotes.filter((quote) => quote.item_id === item.id);
          const minPrice = itemQuotes.length > 0 ? Math.min(...itemQuotes.map((quote) => quote.unit_price)) : undefined;
          const minLead = itemQuotes.length > 0 ? Math.min(...itemQuotes.map((quote) => quote.lead_days)) : undefined;
          return <TableRow key={item.id}><TableCell className="whitespace-normal"><strong>{item.name}</strong><span className="mt-1 block font-mono text-xs text-muted-foreground">{item.sku} · {item.quantity} un.</span><span className="mt-1 block text-xs text-muted-foreground">Referência: {formatCurrency(item.reference_price)}/un.</span></TableCell>{suppliers.map((supplier) => {
            const quote = selected.quotes.find((candidate) => candidate.item_id === item.id && candidate.supplier_id === supplier.id);
            return <TableCell key={supplier.id} className="whitespace-normal">{quote ? <div className="rounded-md border p-3"><div className="flex flex-wrap items-center gap-2"><strong className="font-mono text-base tabular-nums">{formatCurrency(quote.unit_price)}</strong>{quote.unit_price === minPrice ? <Badge variant="secondary">Menor preço</Badge> : null}{quote.lead_days === minLead ? <Badge variant="outline">Menor prazo</Badge> : null}</div><p className="mt-2 text-sm">{quote.lead_days} dia(s) · {quote.in_stock ? "em estoque" : "sob encomenda"}</p><p className="mt-1 text-xs text-muted-foreground">{quote.brand_offered}</p><p className="mt-2 font-mono text-xs">Total: {formatCurrency(quote.unit_price * item.quantity)}</p><Button size="xs" variant="ghost" className="mt-2" onClick={() => openQuote(item.id, supplier.id)}>Revisar cotação</Button></div> : <Button size="sm" variant="outline" className="w-full" onClick={() => openQuote(item.id, supplier.id)}>Informar cotação</Button>}</TableCell>;
          })}</TableRow>;
        })}</TableBody></Table>}</CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader><CardTitle className="flex items-center gap-2"><Trophy className="size-5" aria-hidden="true" />Motor Otimizador Best-Mix (Diferencial Superior ao Rabbot v3)</CardTitle><CardDescription>Três estratégias calculadas sobre as mesmas propostas. Preço de referência da cesta: {bestMix ? formatCurrency(bestMix.reference_total) : "—"}.</CardDescription></CardHeader>
        <CardContent>{!bestMix ? <EmptyState icon={GitCompareArrows} title="Aguardando cotações" description="Informe ao menos uma proposta no mapa comparativo para calcular as estratégias de compra." /> : <div className="grid items-start gap-4 xl:grid-cols-3">
          <article className="rounded-lg border p-4"><div className="flex items-center gap-2"><Trophy className="size-5 text-status-ok" aria-hidden="true" /><h3 className="font-semibold">Compra Fatiada Menor Preço (Best-Mix)</h3></div><p className="mt-4 font-mono text-2xl font-semibold tabular-nums">{formatCurrency(bestMix.lowest_price_mix.total)}</p><div className="mt-3 flex flex-wrap gap-2"><Badge variant="secondary">Economia de {formatCurrency(bestMix.lowest_price_mix.savings)}</Badge><Badge variant="secondary">{formatPercent(bestMix.lowest_price_mix.savings_pct)} sobre a referência</Badge></div><p className="mt-3 text-sm text-muted-foreground">Lead time máximo: {bestMix.lowest_price_mix.max_lead_days} dia(s)</p><ul className="mt-4 space-y-3">{bestMix.lowest_price_mix.allocations.map((allocation) => <li key={allocation.item_id} className="border-t pt-3 text-sm"><strong>{allocation.item_name}</strong><span className="mt-1 block text-xs text-muted-foreground">{allocation.quantity} un. · {allocation.supplier_name} · {allocation.lead_days} dia(s)</span><span className="mt-1 block font-mono text-xs">{formatCurrency(allocation.unit_price)}/un. · {formatCurrency(allocation.total_price)}</span></li>)}</ul></article>
          <article className="rounded-lg border p-4"><div className="flex items-center gap-2"><TimerReset className="size-5" aria-hidden="true" /><h3 className="font-semibold">Compra Mais Rápida (Menor Lead Time)</h3></div>{selected.priority === "critical_aog" ? <Badge className="mt-3" variant="destructive">Prioridade AOG · veículo parado</Badge> : null}<p className="mt-4 font-mono text-2xl font-semibold tabular-nums">{formatCurrency(bestMix.fastest_delivery_mix.total)}</p><p className="mt-3 text-lg font-medium">Entrega em até {bestMix.fastest_delivery_mix.max_lead_days} dia(s)</p><p className="mt-2 text-sm text-muted-foreground">Economia de {formatCurrency(bestMix.fastest_delivery_mix.savings)} sobre a referência</p><ul className="mt-4 space-y-3">{bestMix.fastest_delivery_mix.allocations.map((allocation) => <li key={allocation.item_id} className="border-t pt-3 text-sm"><strong>{allocation.item_name}</strong><span className="mt-1 block text-xs text-muted-foreground">{allocation.supplier_name} · {allocation.lead_days} dia(s)</span></li>)}</ul></article>
          <article className="rounded-lg border p-4"><div className="flex items-center gap-2"><PackageCheck className="size-5" aria-hidden="true" /><h3 className="font-semibold">Melhor Fornecedor Único</h3></div>{hasCompleteSingleSupplier ? <><p className="mt-4 text-lg font-semibold">{bestMix.single_supplier_best.supplier_name}</p><p className="mt-2 font-mono text-2xl font-semibold tabular-nums">{formatCurrency(bestMix.single_supplier_best.total)}</p><p className="mt-3 text-sm text-muted-foreground">Lead time máximo: {bestMix.single_supplier_best.max_lead_days} dia(s)</p><p className="mt-2 text-sm text-muted-foreground">Diferença para o Best-Mix: {formatCurrency(Math.max(0, bestMix.single_supplier_best.total - bestMix.lowest_price_mix.total))}</p></> : <p className="mt-4 text-sm text-muted-foreground">Nenhum fornecedor cotou todos os itens. Complete o mapa para comparar uma compra sem fatiamento.</p>}</article>
        </div>}</CardContent>
      </Card>

      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[1.2fr_1fr]">
        <Card><CardHeader><CardTitle className="flex items-center gap-2"><MessageSquare className="size-5" aria-hidden="true" />Chat Triplo Independente</CardTitle><CardDescription>Conversas segregadas por público, sem misturar negociação, operação e aprovação.</CardDescription></CardHeader><CardContent><Tabs key={selected.id} defaultValue="supplier"><TabsList className="mb-4 flex h-auto flex-wrap justify-start">{chatChannels.map((channel) => <TabsTrigger key={channel.id} value={channel.id}>{channel.label} ({selected.chats.filter((message) => message.channel === channel.id).length})</TabsTrigger>)}</TabsList>{chatChannels.map((channel) => {
          const messages = selected.chats.filter((message) => message.channel === channel.id);
          return <TabsContent key={channel.id} value={channel.id}>{messages.length === 0 ? <p className="rounded-lg border py-8 text-center text-sm text-muted-foreground">Nenhuma mensagem no canal {channel.label}.</p> : <ol className="space-y-3">{messages.map((message) => <li key={message.id} className="rounded-lg border p-3"><div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">{message.author}</strong><time className="text-xs text-muted-foreground" dateTime={message.created_at}>{formatDateTime(message.created_at)}</time></div><p className="mt-2 text-sm">{message.message}</p></li>)}</ol>}</TabsContent>;
        })}</Tabs></CardContent></Card>

        <Card><CardHeader><CardTitle className="flex items-center gap-2"><ShieldCheck className="size-5" aria-hidden="true" />Orçamentos com Aprovação 2FA</CardTitle><CardDescription>Acesso direto e seguro à aprovação externa dos orçamentos vinculados às OS.</CardDescription></CardHeader><CardContent>{budgets.length === 0 ? <EmptyState title="Nenhum orçamento" description="Não há orçamentos aguardando aprovação." /> : <div className="space-y-4">{budgets.map((budget) => <article key={budget.id} className="rounded-lg border p-4"><div className="flex flex-wrap items-center justify-between gap-2"><strong className="font-mono text-sm">{budget.code}</strong><Badge variant={budget.status === "approved" ? "secondary" : budget.status === "pending_approval" ? "destructive" : "outline"}>{budgetStatusLabels[budget.status]}</Badge></div><p className="mt-2 text-sm">{budget.workshop_name}</p><p className="mt-1 text-xs text-muted-foreground">{budget.work_order_code} · {budget.vehicle_plate} · {formatDateTime(budget.created_at)}</p><dl className="mt-3 grid grid-cols-3 gap-2 text-xs"><div><dt className="text-muted-foreground">Peças</dt><dd className="mt-1 font-mono">{formatCurrency(budget.total_parts)}</dd></div><div><dt className="text-muted-foreground">Mão de obra</dt><dd className="mt-1 font-mono">{formatCurrency(budget.total_labor)}</dd></div><div><dt className="text-muted-foreground">Total</dt><dd className="mt-1 font-mono font-semibold">{formatCurrency(budget.total_amount)}</dd></div></dl><div className="mt-3 flex items-center justify-between gap-2">{budget.requires_2fa ? <Badge variant="outline"><ShieldCheck aria-hidden="true" />2FA obrigatório</Badge> : <Badge variant="outline">Sem 2FA</Badge>}<Button size="sm" variant="outline" asChild><a href={`/orcamento-aprovacao/${budget.external_token}`} target="_blank" rel="noreferrer"><ExternalLink aria-hidden="true" />Abrir aprovação</a></Button></div></article>)}</div>}</CardContent></Card>
      </div>
    </>}

    <Dialog open={quoteDialogOpen} onOpenChange={setQuoteDialogOpen}><DialogContent><DialogHeader><DialogTitle>Cotação do fornecedor</DialogTitle><DialogDescription>{selected?.code} · {suppliers.find((supplier) => supplier.id === quoteSupplierId)?.name} · {selected?.items.find((item) => item.id === quoteItemId)?.name}</DialogDescription></DialogHeader><div className="space-y-4">
      <div><Label htmlFor="quote-unit-price">Preço unitário (R$)</Label><Input id="quote-unit-price" type="number" min={0.01} step="0.01" value={unitPrice} onChange={(event) => setUnitPrice(Number.isFinite(event.target.valueAsNumber) ? event.target.valueAsNumber : 0)} className="mt-2" /></div>
      <div><Label htmlFor="quote-lead-days">Prazo de entrega (dias)</Label><Input id="quote-lead-days" type="number" min={0} step={1} value={leadDays} onChange={(event) => setLeadDays(Number.isFinite(event.target.valueAsNumber) ? Math.max(0, Math.trunc(event.target.valueAsNumber)) : 0)} className="mt-2" /></div>
      <div><Label htmlFor="quote-brand">Marca oferecida</Label><Input id="quote-brand" value={brand} onChange={(event) => setBrand(event.target.value)} placeholder="Fabricante e especificação da peça" className="mt-2" /></div>
      <div><Label htmlFor="quote-stock">Disponibilidade</Label><Select value={inStock ? "yes" : "no"} onValueChange={(value) => setInStock(value === "yes")}><SelectTrigger id="quote-stock" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="yes">Em estoque</SelectItem><SelectItem value="no">Sob encomenda</SelectItem></SelectContent></Select></div>
    </div><DialogFooter><Button variant="outline" onClick={() => setQuoteDialogOpen(false)}>Cancelar</Button><Button disabled={unitPrice <= 0 || !brand.trim() || submitQuote.isPending} onClick={saveQuote}><CheckCircle2 aria-hidden="true" />{submitQuote.isPending ? "Salvando..." : "Salvar cotação e recalcular"}</Button></DialogFooter></DialogContent></Dialog>
  </div>;
}
