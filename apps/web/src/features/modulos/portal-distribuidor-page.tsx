import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearch } from "@tanstack/react-router";
import { Building2, CheckCircle2, Clock3, PackagePlus, ShieldCheck, Truck } from "lucide-react";
import { toast } from "sonner";
import {
  Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Dialog,
  DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, EmptyState,
  Input, KpiTile, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  StatusBadge, Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { bootstrapQueryOptions } from "../../lib/auth";
import type { Schema } from "../shared/api";
import { FilterSelect } from "../shared/filters";
import { ErrorState, formatDateTime, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { formatCurrency, formatDecimal } from "./module-utils";

type QuoteStatus = "open" | "analysis" | "closed";
interface Supplier { id: string; name: string; since: string; categories: string[]; leadDays: number; onTime: number }
interface Quote { id: string; supplierId: string; unitId: string; item: string; quantity: number; total: number; leadDays: number; status: QuoteStatus; createdAt: string }
interface WarrantyCase { id: string; supplierId: string; unitId: string; title: string; status: "resolved" | "in_progress"; openedAt: string; days: number }

const suppliers: Supplier[] = [
  { id: "diesel-norte", name: "Diesel Norte", since: "2024", categories: ["Freios", "Motor", "Filtros"], leadDays: 3, onTime: 96 },
  { id: "rodobens", name: "Rodobens Comercial", since: "2023", categories: ["Suspensão", "Contra-golpe"], leadDays: 4, onTime: 93 },
  { id: "pneus-forte", name: "Pneus Forte", since: "2025", categories: ["Pneus", "Rodas"], leadDays: 2, onTime: 98 },
];
const quoteItems = [{ name: "Kit contra-golpe", cost: 890 }, { name: "Kit freio de serviço", cost: 1280 }, { name: "Pneu 295/80 R22.5", cost: 2380 }, { name: "Filtro e óleo de motor", cost: 735 }];
const quoteStatuses = [{ value: "open", label: "Aberta" }, { value: "analysis", label: "Em análise" }, { value: "closed", label: "Fechada" }];
const quoteStatusLabels: Record<QuoteStatus, string> = { open: "Aberta", analysis: "Em análise", closed: "Fechada" };

function initialQuotes(units: Schema["Unit"][]): Quote[] {
  const statuses: QuoteStatus[] = ["open", "analysis", "closed"];
  return units.slice(0, 3).map((unit, index) => {
    const item = quoteItems[index] ?? quoteItems[0];
    const supplier = suppliers[index] ?? suppliers[0];
    return { id: `COT-${String(index + 1).padStart(4, "0")}`, supplierId: supplier?.id ?? "diesel-norte", unitId: unit.id, item: item?.name ?? "Kit contra-golpe", quantity: index + 2, total: (item?.cost ?? 890) * (index + 2), leadDays: (supplier?.leadDays ?? 3) + index, status: statuses[index] ?? "open", createdAt: new Date(Date.now() - (index + 1) * 86_400_000).toISOString() };
  });
}

export function PortalDistribuidorPage() {
  const search = useSearch({ strict: false });
  const query = useQuery(bootstrapQueryOptions(search.tenant));
  const [status, setStatus] = useState<QuoteStatus | undefined>();
  const [localQuotes, setLocalQuotes] = useState<Quote[]>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [supplierId, setSupplierId] = useState(suppliers[0]?.id ?? "diesel-norte");
  const [unitId, setUnitId] = useState("");
  const [itemName, setItemName] = useState(quoteItems[0]?.name ?? "Kit contra-golpe");
  const [quantity, setQuantity] = useState(1);
  const units = useMemo(() => query.data?.units ?? [], [query.data]);
  const quotes = useMemo(() => [...localQuotes, ...initialQuotes(units)], [localQuotes, units]);
  const filteredQuotes = quotes.filter((quote) => !status || quote.status === status);
  const openQuotes = quotes.filter((quote) => quote.status !== "closed");
  const averageLead = units.length > 0 ? units.reduce((sum, _, index) => sum + (suppliers[0]?.leadDays ?? 3) + (index % 3), 0) / units.length : 0;
  const warranties: WarrantyCase[] = units.slice(0, 3).map((unit, index) => ({ id: `GAR-${String(index + 1).padStart(4, "0")}`, supplierId: suppliers[index]?.id ?? "diesel-norte", unitId: unit.id, title: ["Lonas com desgaste prematuro", "Kit contra-golpe com trinca", "Pneu com deformação lateral"][index] ?? "Atendimento de garantia", status: index === 1 ? "in_progress" : "resolved", openedAt: new Date(query.dataUpdatedAt - (index * 8 + 5) * 86_400_000).toISOString(), days: index === 1 ? 6 : index + 3 }));

  const openDialog = () => {
    setUnitId(units[0]?.id ?? "");
    setSupplierId(suppliers[0]?.id ?? "diesel-norte");
    setItemName(quoteItems[0]?.name ?? "Kit contra-golpe");
    setQuantity(1);
    setDialogOpen(true);
  };
  const createQuote = () => {
    const item = quoteItems.find((candidate) => candidate.name === itemName);
    const supplier = suppliers.find((candidate) => candidate.id === supplierId);
    const unit = units.find((candidate) => candidate.id === unitId);
    if (!item || !supplier || !unit || quantity < 1) return;
    const quote: Quote = { id: `COT-${String(quotes.length + 1).padStart(4, "0")}`, supplierId, unitId, item: item.name, quantity, total: item.cost * quantity, leadDays: supplier.leadDays, status: "open", createdAt: new Date().toISOString() };
    setLocalQuotes((current) => [quote, ...current]);
    setStatus(undefined);
    setDialogOpen(false);
    toast.success(`${quote.id} aberta nesta prévia para ${unit.name}.`);
  };

  if (query.isPending) return <><ModuleHeader slug="portal-distribuidor" title="Portal do distribuidor" description="Homologação, cotações e garantias da rede de fornecedores." /><PageSkeleton cards={4} /></>;
  if (query.error) return <><ModuleHeader slug="portal-distribuidor" title="Portal do distribuidor" description="Homologação, cotações e garantias da rede de fornecedores." /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;
  if (units.length === 0) return <><ModuleHeader slug="portal-distribuidor" title="Portal do distribuidor" description="Homologação, cotações e garantias da rede de fornecedores." /><EmptyState icon={Building2} title="Nenhuma unidade para receber cotações" description="Cadastre uma unidade antes de abrir uma cotação com distribuidores." action={<Button asChild><Link to="/cadastros/unidades">Abrir cadastro de unidades</Link></Button>} /></>;

  return <div>
    <ModuleHeader slug="portal-distribuidor" title="Portal do distribuidor" description="Cotação e desempenho dos distribuidores homologados por unidade." actions={<Button onClick={openDialog}><PackagePlus aria-hidden="true" />Nova cotação</Button>} />
    <section aria-label="Resumo de fornecedores" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTile label="Fornecedores homologados" value={suppliers.length} intent="ok" />
      <KpiTile label="Cotações abertas" value={openQuotes.length} intent={openQuotes.length > 0 ? "warn" : "ok"} />
      <KpiTile label="Lead time médio" value={`${formatDecimal(averageLead, 1)} dias`} intent={averageLead <= 4 ? "ok" : "warn"} />
      <KpiTile label="Entregas no prazo" value={`${formatDecimal(suppliers.reduce((sum, supplier) => sum + supplier.onTime, 0) / suppliers.length, 1)}%`} intent="ok" />
    </section>

    <div className="mt-6 grid gap-4 md:grid-cols-3">{suppliers.map((supplier) => <Card key={supplier.id}><CardHeader><CardTitle className="flex items-center gap-2"><ShieldCheck className="size-5 text-status-ok" aria-hidden="true" />{supplier.name}</CardTitle><CardDescription>Homologado desde {supplier.since}</CardDescription></CardHeader><CardContent><div className="flex flex-wrap gap-2">{supplier.categories.map((category) => <Badge key={category} variant="secondary">{category}</Badge>)}</div><dl className="mt-4 space-y-2 text-sm"><div className="flex justify-between"><dt className="text-muted-foreground">Lead time de referência</dt><dd>{supplier.leadDays} dias</dd></div><div className="flex justify-between"><dt className="text-muted-foreground">Atendimento no prazo</dt><dd className="font-mono tabular-nums">{supplier.onTime}%</dd></div></dl></CardContent></Card>)}</div>

    <Card className="mt-6">
      <CardHeader><CardTitle>Cotações e acompanhamento</CardTitle><CardDescription>Valores ilustrativos; unidades de destino são reais.</CardDescription></CardHeader>
      <CardContent><div className="mb-4"><FilterSelect id="quote-status" label="Filtrar cotações por status" value={status} allLabel="Todos os status" options={quoteStatuses} onChange={(value) => setStatus(value as QuoteStatus | undefined)} /></div>{filteredQuotes.length === 0 ? <EmptyState title="Nenhuma cotação neste status" description="Altere o filtro ou abra uma nova cotação com um fornecedor homologado." action={<Button onClick={openDialog}><PackagePlus aria-hidden="true" />Nova cotação</Button>} /> : <Table><TableHeader><TableRow><TableHead>Cotação</TableHead><TableHead>Fornecedor</TableHead><TableHead>Unidade</TableHead><TableHead>Item</TableHead><TableHead>Total</TableHead><TableHead>Entrega</TableHead><TableHead>Status</TableHead><TableHead>Abertura</TableHead></TableRow></TableHeader><TableBody>{filteredQuotes.map((quote) => <TableRow key={quote.id}><TableCell className="font-mono text-xs">{quote.id}</TableCell><TableCell>{suppliers.find((supplier) => supplier.id === quote.supplierId)?.name ?? "Fornecedor"}</TableCell><TableCell>{units.find((unit) => unit.id === quote.unitId)?.name ?? "Unidade"}</TableCell><TableCell><strong>{quote.item}</strong><span className="block text-xs text-muted-foreground">{quote.quantity} unidade(s)</span></TableCell><TableCell className="font-mono tabular-nums">{formatCurrency(quote.total)}</TableCell><TableCell>{quote.leadDays} dias</TableCell><TableCell><Badge variant={quote.status === "open" ? "destructive" : "secondary"}>{quoteStatusLabels[quote.status]}</Badge></TableCell><TableCell><time dateTime={quote.createdAt}>{formatDateTime(quote.createdAt)}</time></TableCell></TableRow>)}</TableBody></Table>}</CardContent>
    </Card>

    <div className="mt-6 grid items-start gap-6 xl:grid-cols-2">
      <Card><CardHeader><CardTitle className="flex items-center gap-2"><Truck className="size-5" aria-hidden="true" />Lead time por unidade</CardTitle><CardDescription>Previsão de entrega do fornecedor de referência em cada praça.</CardDescription></CardHeader><CardContent><Table><TableHeader><TableRow><TableHead>Unidade</TableHead><TableHead>Menor prazo</TableHead><TableHead>Prazo médio</TableHead><TableHead>Confiabilidade</TableHead></TableRow></TableHeader><TableBody>{units.map((unit, index) => <TableRow key={unit.id}><TableCell className="font-medium">{unit.name}</TableCell><TableCell>{2 + (index % 3)} dias</TableCell><TableCell>{3 + (index % 4)} dias</TableCell><TableCell><Badge variant="secondary">{96 - (index % 4)}% no prazo</Badge></TableCell></TableRow>)}</TableBody></Table></CardContent></Card>
      <Card><CardHeader><CardTitle className="flex items-center gap-2"><Clock3 className="size-5" aria-hidden="true" />Histórico de garantia</CardTitle><CardDescription>Atendimentos ilustrativos e tempo até a solução.</CardDescription></CardHeader><CardContent>{warranties.length === 0 ? <EmptyState title="Sem garantias registradas" description="Nenhum atendimento de garantia no histórico das unidades." /> : <ul className="divide-y">{warranties.map((item) => <li key={item.id} className="py-4 first:pt-0 last:pb-0"><div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">{item.title}</strong><StatusBadge status={item.status} /></div><p className="mt-2 text-sm text-muted-foreground">{suppliers.find((supplier) => supplier.id === item.supplierId)?.name} · {units.find((unit) => unit.id === item.unitId)?.name}</p><p className="mt-1 text-xs text-muted-foreground">{item.id} · aberta em {formatDateTime(item.openedAt)} · {item.status === "resolved" ? `resolvida em ${item.days} dias` : `${item.days} dias em atendimento`}</p></li>)}</ul>}</CardContent></Card>
    </div>

    <Dialog open={dialogOpen} onOpenChange={setDialogOpen}><DialogContent><DialogHeader><DialogTitle>Abrir cotação</DialogTitle><DialogDescription>A cotação será registrada apenas nesta prévia, sem envio ao fornecedor.</DialogDescription></DialogHeader><div className="space-y-4"><div><Label htmlFor="quote-supplier">Distribuidor homologado</Label><Select value={supplierId} onValueChange={setSupplierId}><SelectTrigger id="quote-supplier" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent>{suppliers.map((supplier) => <SelectItem key={supplier.id} value={supplier.id}>{supplier.name}</SelectItem>)}</SelectContent></Select></div><div><Label htmlFor="quote-unit">Unidade de entrega</Label><Select value={unitId} onValueChange={setUnitId}><SelectTrigger id="quote-unit" className="mt-2 w-full"><SelectValue placeholder="Selecione a unidade" /></SelectTrigger><SelectContent>{units.map((unit) => <SelectItem key={unit.id} value={unit.id}>{unit.name}</SelectItem>)}</SelectContent></Select></div><div><Label htmlFor="quote-item">Item</Label><Select value={itemName} onValueChange={setItemName}><SelectTrigger id="quote-item" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent>{quoteItems.map((item) => <SelectItem key={item.name} value={item.name}>{item.name} — {formatCurrency(item.cost)}</SelectItem>)}</SelectContent></Select></div><div><Label htmlFor="quote-quantity">Quantidade</Label><Input id="quote-quantity" type="number" min={1} max={999} value={quantity} onChange={(event) => setQuantity(Number.isFinite(event.target.valueAsNumber) ? Math.max(1, Math.trunc(event.target.valueAsNumber)) : 1)} className="mt-2" /></div></div><DialogFooter><Button variant="outline" onClick={() => setDialogOpen(false)}>Cancelar</Button><Button disabled={!unitId || quantity < 1} onClick={createQuote}><CheckCircle2 aria-hidden="true" />Abrir cotação</Button></DialogFooter></DialogContent></Dialog>
  </div>;
}
