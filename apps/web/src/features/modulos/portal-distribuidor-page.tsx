import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Building2, ExternalLink, MapPin, PackageSearch, ShieldCheck, Star, Truck } from "lucide-react";
import {
  Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState,
  KpiTile, Progress, Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { opsApi } from "../../lib/ops-api";
import { useBusinessContext } from "../shared/api";
import { FilterSelect } from "../shared/filters";
import { ErrorState, formatDateTime, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { formatCurrency, formatDecimal } from "./module-utils";

const phaseLabels = { "1_regulation": "Regulação", "2_quoting": "Em cotação", "3_technical_approval": "Aprovação técnica", "4_purchase_orders": "Pedido emitido", "5_completed": "Concluída / NF" } as const;

function RatingStars({ rating }: { rating: number }) {
  return <span className="inline-flex items-center gap-0.5" aria-label={`${formatDecimal(rating, 1)} de 5 estrelas`}>{Array.from({ length: 5 }, (_, index) => <Star key={index} className={`size-4 ${index < Math.round(rating) ? "fill-current text-status-ok" : "text-muted-foreground"}`} aria-hidden="true" />)}<span className="ml-1 font-mono text-xs tabular-nums">{formatDecimal(rating, 1)}</span></span>;
}

export function PortalDistribuidorPage() {
  const { tenantId } = useBusinessContext();
  const [supplierId, setSupplierId] = useState<string | undefined>();
  const query = useQuery({ queryKey: ["portal-distribuidor", tenantId], queryFn: () => opsApi.listAcquisitions() });

  if (query.isPending) return <><ModuleHeader slug="portal-distribuidor" title="Portal do distribuidor" description="Homologação, cotações e garantias da rede de fornecedores." /><PageSkeleton cards={4} /></>;
  if (query.error) return <><ModuleHeader slug="portal-distribuidor" title="Portal do distribuidor" description="Homologação, cotações e garantias da rede de fornecedores." /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

  const { distributors, acquisitions } = query.data;
  const averageLead = distributors.length > 0 ? distributors.reduce((sum, supplier) => sum + supplier.lead_days, 0) / distributors.length : 0;
  const averageOnTime = distributors.length > 0 ? distributors.reduce((sum, supplier) => sum + supplier.on_time_pct, 0) / distributors.length : 0;
  const warrantyCount = distributors.reduce((sum, supplier) => sum + supplier.warranty_open, 0);
  const quoteRows = acquisitions.flatMap((acquisition) => acquisition.quotes.filter((quote) => !supplierId || quote.supplier_id === supplierId).map((quote) => {
    const item = acquisition.items.find((candidate) => candidate.id === quote.item_id);
    return { acquisition, quote, item };
  })).sort((a, b) => b.acquisition.created_at.localeCompare(a.acquisition.created_at));

  return <div>
    <ModuleHeader slug="portal-distribuidor" title="Portal do distribuidor" description="Distribuidores homologados, geolocalização, cotações vinculadas e garantias." actions={<Badge variant="outline"><ShieldCheck aria-hidden="true" />{distributors.length} homologados</Badge>} />
    <section aria-label="Resumo de fornecedores" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTile label="Fornecedores homologados" value={distributors.length} intent="ok" />
      <KpiTile label="Aquisições em cotação" value={acquisitions.filter((acquisition) => acquisition.phase === "2_quoting").length} intent="warn" />
      <KpiTile label="Lead time médio" value={`${formatDecimal(averageLead, 1)} dias`} intent={averageLead <= 4 ? "ok" : "warn"} />
      <KpiTile label="Entregas no prazo" value={`${formatDecimal(averageOnTime, 1)}%`} intent="ok" />
    </section>

    {distributors.length === 0 ? <Card className="mt-6"><CardContent><EmptyState icon={Building2} title="Nenhum distribuidor homologado" description="A rede de fornecedores ainda não possui distribuidores homologados." /></CardContent></Card> : <div className="mt-6 grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">{distributors.map((supplier) => {
      const supplierQuotes = acquisitions.reduce((sum, acquisition) => sum + acquisition.quotes.filter((quote) => quote.supplier_id === supplier.id).length, 0);
      return <Card key={supplier.id}>
        <CardHeader><CardTitle className="flex items-center gap-2"><ShieldCheck className="size-5 shrink-0 text-status-ok" aria-hidden="true" />{supplier.name}</CardTitle><CardDescription>Homologado desde {supplier.homologated_since} · CNPJ {supplier.cnpj}</CardDescription></CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-2">{supplier.categories.map((category) => <Badge key={category} variant="secondary">{category}</Badge>)}</div>
          <div className="mt-4 rounded-lg border p-3"><p className="flex items-center gap-2 text-sm font-medium"><MapPin className="size-4 text-muted-foreground" aria-hidden="true" />{supplier.city}/{supplier.state} · {formatDecimal(supplier.distance_km, 1)} km</p><p className="mt-1 font-mono text-xs text-muted-foreground">Lat. {supplier.lat.toFixed(4)} · Long. {supplier.lng.toFixed(4)}</p><div className="mt-3"><RatingStars rating={supplier.rating} /></div></div>
          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Lead time de referência</dt><dd>{supplier.lead_days} dia(s)</dd></div>
            <div><div className="mb-2 flex justify-between gap-3"><dt className="text-muted-foreground">Entregas no prazo</dt><dd className="font-mono tabular-nums">{formatDecimal(supplier.on_time_pct, 1)}%</dd></div><Progress value={supplier.on_time_pct} aria-label={`${supplier.name}: ${formatDecimal(supplier.on_time_pct, 1)}% de entregas no prazo`} /></div>
            <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Cotações vinculadas</dt><dd className="font-mono tabular-nums">{supplierQuotes}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Casos de garantia</dt><dd>{supplier.warranty_open > 0 ? <Badge variant="destructive">{supplier.warranty_open} aberto(s)</Badge> : <Badge variant="secondary">Nenhum aberto</Badge>}</dd></div>
          </dl>
        </CardContent>
      </Card>;
    })}</div>}

    <Card className="mt-6">
      <CardHeader><CardTitle className="flex items-center gap-2"><PackageSearch className="size-5" aria-hidden="true" />Cotações vinculadas às aquisições</CardTitle><CardDescription>Propostas por item e fornecedor, com preço, prazo, marca e situação da Aquisição P2P.</CardDescription></CardHeader>
      <CardContent><div className="mb-4"><FilterSelect id="portal-supplier" label="Filtrar cotações por distribuidor" value={supplierId} allLabel="Todos os distribuidores" options={distributors.map((supplier) => ({ value: supplier.id, label: supplier.name }))} onChange={setSupplierId} /></div>
        {quoteRows.length === 0 ? <EmptyState icon={PackageSearch} title="Nenhuma cotação vinculada" description="Não há propostas de fornecedor no recorte selecionado." action={supplierId ? <Button variant="outline" onClick={() => setSupplierId(undefined)}>Ver todos os distribuidores</Button> : undefined} /> : <Table><TableHeader><TableRow><TableHead>Aquisição</TableHead><TableHead>Distribuidor</TableHead><TableHead>Item</TableHead><TableHead>Preço unitário</TableHead><TableHead>Total</TableHead><TableHead>Prazo</TableHead><TableHead>Fase</TableHead><TableHead>Portal</TableHead></TableRow></TableHeader><TableBody>{quoteRows.map(({ acquisition, quote, item }) => <TableRow key={`${acquisition.id}-${quote.supplier_id}-${quote.item_id}`}>
          <TableCell><strong className="font-mono text-xs">{acquisition.code}</strong><span className="block max-w-56 truncate text-xs text-muted-foreground" title={acquisition.title}>{acquisition.title}</span><time className="block text-xs text-muted-foreground" dateTime={acquisition.created_at}>{formatDateTime(acquisition.created_at)}</time></TableCell>
          <TableCell>{quote.supplier_name}{quote.selected ? <Badge className="ml-2" variant="secondary">Selecionado</Badge> : null}</TableCell>
          <TableCell><strong>{item?.name ?? quote.item_id}</strong><span className="block text-xs text-muted-foreground">{item?.sku ?? "—"} · {item?.quantity ?? 1} un. · {quote.brand_offered}</span></TableCell>
          <TableCell className="font-mono tabular-nums">{formatCurrency(quote.unit_price)}</TableCell>
          <TableCell className="font-mono tabular-nums">{formatCurrency(quote.unit_price * (item?.quantity ?? 1))}</TableCell>
          <TableCell><span className="inline-flex items-center gap-1"><Truck className="size-4 text-muted-foreground" aria-hidden="true" />{quote.lead_days} dia(s)</span><span className="block text-xs text-muted-foreground">{quote.in_stock ? "Em estoque" : "Sob encomenda"}</span></TableCell>
          <TableCell><Badge variant="outline">{phaseLabels[acquisition.phase]}</Badge></TableCell>
          <TableCell><Button size="sm" variant="ghost" asChild><a href={`/cotacao-externa/${acquisition.external_supplier_token}`} target="_blank" rel="noreferrer" aria-label={`Abrir cotação ${acquisition.code} no portal externo`}><ExternalLink aria-hidden="true" />Abrir</a></Button></TableCell>
        </TableRow>)}</TableBody></Table>}
      </CardContent>
    </Card>

    <Card className="mt-6">
      <CardHeader><CardTitle>Casos de garantia por distribuidor</CardTitle><CardDescription>Ocorrências abertas informadas pela operação, sem histórico simulado.</CardDescription></CardHeader>
      <CardContent><Table><TableHeader><TableRow><TableHead>Distribuidor</TableHead><TableHead>Praça</TableHead><TableHead>Casos abertos</TableHead><TableHead>Situação</TableHead><TableHead>Desempenho de entrega</TableHead></TableRow></TableHeader><TableBody>{distributors.map((supplier) => <TableRow key={supplier.id}><TableCell className="font-medium">{supplier.name}</TableCell><TableCell>{supplier.city}/{supplier.state}</TableCell><TableCell className="font-mono tabular-nums">{supplier.warranty_open}</TableCell><TableCell>{supplier.warranty_open > 0 ? <Badge variant="destructive">Em atendimento de garantia</Badge> : <Badge variant="secondary">Sem garantias abertas</Badge>}</TableCell><TableCell>{formatDecimal(supplier.on_time_pct, 1)}% no prazo</TableCell></TableRow>)}</TableBody></Table>{warrantyCount === 0 ? <p className="mt-4 text-sm text-muted-foreground">Nenhum caso de garantia aberto na rede homologada.</p> : <p className="mt-4 text-sm text-muted-foreground">{warrantyCount} caso(s) aguardam tratativa com os distribuidores.</p>}</CardContent>
    </Card>
  </div>;
}
