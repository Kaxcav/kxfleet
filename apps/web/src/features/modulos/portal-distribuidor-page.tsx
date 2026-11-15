import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, CheckCircle2, MapPin, PackageSearch, Plus, ShieldCheck, Star } from "lucide-react";
import { toast } from "sonner";
import {
  Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Dialog,
  DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, EmptyState,
  Input, KpiTile, Label, Progress, Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { opsApi, type Distributor } from "../../lib/ops-api";
import { useBusinessContext } from "../shared/api";
import { ErrorState, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { formatDecimal } from "./module-utils";

interface DistributorForm {
  name: string;
  cnpj: string;
  city: string;
  state: string;
  categories: string;
  lead_days: number;
  on_time_pct: number;
  rating: number;
  homologated_since: string;
  warranty_open: number;
}

function newForm(): DistributorForm {
  return { name: "", cnpj: "", city: "", state: "", categories: "", lead_days: 2, on_time_pct: 95, rating: 5, homologated_since: String(new Date().getFullYear()), warranty_open: 0 };
}

function numberInput(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function RatingStars({ rating }: { rating: number }) {
  return <span className="inline-flex items-center gap-0.5" aria-label={`${formatDecimal(rating, 1)} de 5 estrelas`}>{Array.from({ length: 5 }, (_, index) => <Star key={index} className={`size-4 ${index < Math.round(rating) ? "fill-current text-status-ok" : "text-muted-foreground"}`} aria-hidden="true" />)}<span className="ml-1 font-mono text-xs tabular-nums">{formatDecimal(rating, 1)}</span></span>;
}

export function PortalDistribuidorPage() {
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState<DistributorForm>(newForm);
  const distributorsKey = ["portal-distribuidor", tenantId] as const;
  const query = useQuery({ queryKey: distributorsKey, queryFn: () => opsApi.listDistributors() });
  const createDistributor = useMutation({
    mutationFn: (payload: Partial<Distributor>) => opsApi.createDistributor(payload),
    onSuccess: (distributor) => {
      toast.success(`Distribuidor “${distributor.name}” homologado.`);
      setDialogOpen(false);
      setForm(newForm());
      void queryClient.invalidateQueries({ queryKey: distributorsKey });
    },
    onError: (error) => toast.error(`Não foi possível cadastrar o distribuidor: ${error.message}`),
  });

  if (query.isPending) return <><ModuleHeader slug="portal-distribuidor" title="Portal do distribuidor" description="Homologação, cotações e garantias da rede de fornecedores." /><PageSkeleton cards={4} /></>;
  if (query.error) return <><ModuleHeader slug="portal-distribuidor" title="Portal do distribuidor" description="Homologação, cotações e garantias da rede de fornecedores." /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

  const distributors = query.data.items;
  const averageLead = distributors.length > 0 ? distributors.reduce((sum, supplier) => sum + supplier.lead_days, 0) / distributors.length : 0;
  const averageOnTime = distributors.length > 0 ? distributors.reduce((sum, supplier) => sum + supplier.on_time_pct, 0) / distributors.length : 0;
  const warrantyCount = distributors.reduce((sum, supplier) => sum + supplier.warranty_open, 0);
  const categoriesCovered = new Set(distributors.flatMap((supplier) => supplier.categories)).size;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const categories = form.categories.split(",").map((value) => value.trim()).filter(Boolean);
    createDistributor.mutate({
      name: form.name.trim(), cnpj: form.cnpj.trim(), city: form.city.trim(), state: form.state.trim(),
      categories, lead_days: form.lead_days, on_time_pct: form.on_time_pct, rating: form.rating,
      homologated_since: form.homologated_since.trim(), warranty_open: form.warranty_open,
    });
  };

  return <div>
    <ModuleHeader slug="portal-distribuidor" title="Portal do distribuidor" description="Distribuidores homologados, geolocalização, categorias atendidas e garantias." actions={<><Badge variant="outline"><ShieldCheck aria-hidden="true" />{distributors.length} homologados</Badge><Button onClick={() => setDialogOpen(true)}><Plus aria-hidden="true" />Novo distribuidor</Button></>} />
    <section aria-label="Resumo de fornecedores" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTile label="Fornecedores homologados" value={distributors.length} intent="ok" />
      <KpiTile label="Categorias atendidas" value={categoriesCovered} intent="neutral" />
      <KpiTile label="Lead time médio" value={`${formatDecimal(averageLead, 1)} dias`} intent={averageLead <= 4 ? "ok" : "warn"} />
      <KpiTile label="Entregas no prazo" value={`${formatDecimal(averageOnTime, 1)}%`} intent="ok" />
    </section>

    {distributors.length === 0 ? <Card className="mt-6"><CardContent><EmptyState icon={Building2} title="Nenhum distribuidor homologado" description="Cadastre o primeiro distribuidor homologado da sua rede de fornecedores." action={<Button onClick={() => setDialogOpen(true)}><Plus aria-hidden="true" />Novo distribuidor</Button>} /></CardContent></Card> : <div className="mt-6 grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">{distributors.map((supplier) => <Card key={supplier.id}>
      <CardHeader><CardTitle className="flex items-center gap-2"><ShieldCheck className="size-5 shrink-0 text-status-ok" aria-hidden="true" />{supplier.name}</CardTitle><CardDescription>{supplier.homologated_since ? `Homologado desde ${supplier.homologated_since} · ` : ""}CNPJ {supplier.cnpj || "—"}</CardDescription></CardHeader>
      <CardContent>
        <div className="flex flex-wrap gap-2">{supplier.categories.length === 0 ? <span className="text-xs text-muted-foreground">Sem categorias cadastradas</span> : supplier.categories.map((category) => <Badge key={category} variant="secondary">{category}</Badge>)}</div>
        <div className="mt-4 rounded-lg border p-3"><p className="flex items-center gap-2 text-sm font-medium"><MapPin className="size-4 text-muted-foreground" aria-hidden="true" />{supplier.city || "—"}{supplier.state ? `/${supplier.state}` : ""}{supplier.distance_km > 0 ? ` · ${formatDecimal(supplier.distance_km, 1)} km` : ""}</p><div className="mt-3"><RatingStars rating={supplier.rating} /></div></div>
        <dl className="mt-4 space-y-3 text-sm">
          <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Lead time de referência</dt><dd>{supplier.lead_days} dia(s)</dd></div>
          <div><div className="mb-2 flex justify-between gap-3"><dt className="text-muted-foreground">Entregas no prazo</dt><dd className="font-mono tabular-nums">{formatDecimal(supplier.on_time_pct, 1)}%</dd></div><Progress value={supplier.on_time_pct} aria-label={`${supplier.name}: ${formatDecimal(supplier.on_time_pct, 1)}% de entregas no prazo`} /></div>
          <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Casos de garantia</dt><dd>{supplier.warranty_open > 0 ? <Badge variant="destructive">{supplier.warranty_open} aberto(s)</Badge> : <Badge variant="secondary">Nenhum aberto</Badge>}</dd></div>
        </dl>
      </CardContent>
    </Card>)}</div>}

    <Card className="mt-6">
      <CardHeader><CardTitle className="flex items-center gap-2"><PackageSearch className="size-5" aria-hidden="true" />Cotações vinculadas às aquisições</CardTitle><CardDescription>Propostas por item e fornecedor, com preço, prazo e situação da Aquisição P2P.</CardDescription></CardHeader>
      <CardContent><EmptyState icon={PackageSearch} title="Nenhuma cotação vinculada" description="As cotações aparecem aqui quando houver aquisições abertas no módulo Aquisições, cada fornecedor respondendo pelo portal externo." /></CardContent>
    </Card>

    <Card className="mt-6">
      <CardHeader><CardTitle>Casos de garantia por distribuidor</CardTitle><CardDescription>Ocorrências abertas informadas pela operação, sem histórico simulado.</CardDescription></CardHeader>
      <CardContent>{distributors.length === 0 ? <p className="text-sm text-muted-foreground">Cadastre distribuidores para acompanhar os casos de garantia.</p> : <><Table><TableHeader><TableRow><TableHead>Distribuidor</TableHead><TableHead>Praça</TableHead><TableHead>Casos abertos</TableHead><TableHead>Situação</TableHead><TableHead>Desempenho de entrega</TableHead></TableRow></TableHeader><TableBody>{distributors.map((supplier) => <TableRow key={supplier.id}><TableCell className="font-medium">{supplier.name}</TableCell><TableCell>{supplier.city || "—"}{supplier.state ? `/${supplier.state}` : ""}</TableCell><TableCell className="font-mono tabular-nums">{supplier.warranty_open}</TableCell><TableCell>{supplier.warranty_open > 0 ? <Badge variant="destructive">Em atendimento de garantia</Badge> : <Badge variant="secondary">Sem garantias abertas</Badge>}</TableCell><TableCell>{formatDecimal(supplier.on_time_pct, 1)}% no prazo</TableCell></TableRow>)}</TableBody></Table><p className="mt-4 text-sm text-muted-foreground">{warrantyCount === 0 ? "Nenhum caso de garantia aberto na rede homologada." : `${warrantyCount} caso(s) aguardam tratativa com os distribuidores.`}</p></>}</CardContent>
    </Card>

    <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Novo distribuidor homologado</DialogTitle><DialogDescription>Cadastre um fornecedor da rede homologada. As cotações se vinculam pelas aquisições.</DialogDescription></DialogHeader>
        <form onSubmit={submit}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2"><Label htmlFor="dist-name">Nome</Label><Input id="dist-name" required className="mt-2" value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} placeholder="Ex.: Diesel Norte Distribuidora" /></div>
            <div><Label htmlFor="dist-cnpj">CNPJ</Label><Input id="dist-cnpj" className="mt-2" value={form.cnpj} onChange={(event) => setForm((current) => ({ ...current, cnpj: event.target.value }))} placeholder="00.000.000/0000-00" /></div>
            <div><Label htmlFor="dist-since">Homologado desde</Label><Input id="dist-since" className="mt-2" value={form.homologated_since} onChange={(event) => setForm((current) => ({ ...current, homologated_since: event.target.value }))} placeholder="Ex.: 2024" /></div>
            <div><Label htmlFor="dist-city">Cidade</Label><Input id="dist-city" className="mt-2" value={form.city} onChange={(event) => setForm((current) => ({ ...current, city: event.target.value }))} /></div>
            <div><Label htmlFor="dist-state">UF</Label><Input id="dist-state" className="mt-2" maxLength={2} value={form.state} onChange={(event) => setForm((current) => ({ ...current, state: event.target.value.toUpperCase() }))} placeholder="SP" /></div>
            <div className="sm:col-span-2"><Label htmlFor="dist-categories">Categorias atendidas</Label><Input id="dist-categories" className="mt-2" value={form.categories} onChange={(event) => setForm((current) => ({ ...current, categories: event.target.value }))} placeholder="Separe por vírgula: Freios, Motor, Filtros" /></div>
            <div><Label htmlFor="dist-lead">Lead time (dias)</Label><Input id="dist-lead" type="number" min={0} className="mt-2" value={form.lead_days} onChange={(event) => setForm((current) => ({ ...current, lead_days: Math.trunc(numberInput(event.target.valueAsNumber)) }))} /></div>
            <div><Label htmlFor="dist-ontime">Entregas no prazo (%)</Label><Input id="dist-ontime" type="number" min={0} max={100} step="0.1" className="mt-2" value={form.on_time_pct} onChange={(event) => setForm((current) => ({ ...current, on_time_pct: numberInput(event.target.valueAsNumber) }))} /></div>
            <div><Label htmlFor="dist-rating">Avaliação (0 a 5)</Label><Input id="dist-rating" type="number" min={0} max={5} step="0.1" className="mt-2" value={form.rating} onChange={(event) => setForm((current) => ({ ...current, rating: numberInput(event.target.valueAsNumber) }))} /></div>
            <div><Label htmlFor="dist-warranty">Casos de garantia abertos</Label><Input id="dist-warranty" type="number" min={0} className="mt-2" value={form.warranty_open} onChange={(event) => setForm((current) => ({ ...current, warranty_open: Math.trunc(numberInput(event.target.valueAsNumber)) }))} /></div>
          </div>
          <DialogFooter className="mt-6"><Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancelar</Button><Button type="submit" disabled={!form.name.trim() || createDistributor.isPending}><CheckCircle2 aria-hidden="true" />{createDistributor.isPending ? "Salvando..." : "Homologar distribuidor"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </div>;
}
