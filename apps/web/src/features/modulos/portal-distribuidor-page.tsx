import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, CheckCircle2, MapPin, Pencil, Plus, ShieldCheck, Star, Trash2 } from "lucide-react";
import {
  Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Dialog,
  DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, EmptyState,
  Input, KpiTile, Label, Progress, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { BR_STATES } from "../../lib/br-validators";
import { opsApi, requestOpsStrict, type Distributor } from "../../lib/ops-api";
import { useBusinessContext } from "../shared/api";
import { ConfirmDialog } from "../shared/confirm-dialog";
import { plural } from "../shared/labels";
import { notify } from "../shared/notify";
import { ErrorState, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { formatDecimal } from "./module-utils";
import {
  distributorErrorMessage,
  distributorToForm,
  informedAverage,
  isInformed,
  newDistributorForm,
  NOT_INFORMED_LABEL,
  toDistributorPayload,
  validateDistributorForm,
  type DistributorForm,
} from "./portal-distribuidor-utils";

const NO_UF = "none";

function numberInput(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function RatingStars({ rating }: { rating: number }) {
  if (!isInformed(rating)) return <span className="text-xs text-muted-foreground">Avaliação {NOT_INFORMED_LABEL.toLowerCase()}</span>;
  return <span className="inline-flex items-center gap-0.5" aria-label={`${formatDecimal(rating, 1)} de 5 estrelas`}>{Array.from({ length: 5 }, (_, index) => <Star key={index} className={`size-4 ${index < Math.round(rating) ? "fill-current text-status-ok" : "text-muted-foreground"}`} aria-hidden="true" />)}<span className="ml-1 font-mono text-xs tabular-nums">{formatDecimal(rating, 1)}</span></span>;
}

export function PortalDistribuidorPage() {
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Distributor | null>(null);
  const [deleting, setDeleting] = useState<Distributor | null>(null);
  const [form, setForm] = useState<DistributorForm>(() => newDistributorForm());
  const distributorsKey = ["portal-distribuidor", tenantId] as const;
  const query = useQuery({ queryKey: distributorsKey, queryFn: () => opsApi.listDistributors() });

  const openCreate = () => {
    setEditing(null);
    setForm(newDistributorForm());
    setDialogOpen(true);
  };

  const openEdit = (supplier: Distributor) => {
    setEditing(supplier);
    setForm(distributorToForm(supplier));
    setDialogOpen(true);
  };

  const closeDialog = () => {
    setDialogOpen(false);
    setEditing(null);
    setForm(newDistributorForm());
  };

  const saveDistributor = useMutation({
    mutationFn: ({ id, payload }: { id?: string; payload: Partial<Distributor> }) => {
      if (id) {
        return requestOpsStrict<Distributor>(`/ops/distributors/${encodeURIComponent(id)}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
      }
      return opsApi.createDistributor(payload);
    },
    onSuccess: (distributor, variables) => {
      notify.success(
        variables.id
          ? `Distribuidor ${distributor.name} atualizado.`
          : `Distribuidor ${distributor.name} cadastrado como aprovado.`,
      );
      closeDialog();
      void queryClient.invalidateQueries({ queryKey: distributorsKey });
      void queryClient.invalidateQueries({ queryKey: ["aquisicoes"] });
    },
    onError: (error, variables) =>
      notify.errorText(
        distributorErrorMessage(
          error,
          variables.id
            ? "Não foi possível salvar as alterações do distribuidor."
            : "Não foi possível cadastrar o distribuidor.",
        ),
      ),
  });

  const removeDistributor = useMutation({
    mutationFn: (supplier: Distributor) =>
      requestOpsStrict<{ ok: boolean }>(`/ops/distributors/${encodeURIComponent(supplier.id)}`, {
        method: "DELETE",
      }),
    onSuccess: (_, supplier) => {
      notify.success(`Distribuidor ${supplier.name} excluído.`);
      void queryClient.invalidateQueries({ queryKey: distributorsKey });
      void queryClient.invalidateQueries({ queryKey: ["aquisicoes"] });
    },
    onError: (error) =>
      notify.errorText(distributorErrorMessage(error, "Não foi possível excluir o distribuidor.")),
  });

  if (query.isPending) return <><ModuleHeader slug="portal-distribuidor" title="Portal Distribuidor" description="Fornecedores aprovados, o que cada um vende e garantias." /><PageSkeleton cards={4} /></>;
  if (query.error) return <><ModuleHeader slug="portal-distribuidor" title="Portal Distribuidor" description="Fornecedores aprovados, o que cada um vende e garantias." /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

  const distributors = query.data.items;
  // Só entra na média quem informou o número no cadastro; zero de fábrica não vira dado.
  const averageLead = informedAverage(distributors.map((supplier) => supplier.lead_days));
  const averageOnTime = informedAverage(distributors.map((supplier) => supplier.on_time_pct));
  const warrantyCount = distributors.reduce((sum, supplier) => sum + supplier.warranty_open, 0);
  const categoriesCovered = new Set(distributors.flatMap((supplier) => supplier.categories)).size;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const problem = validateDistributorForm(form);
    if (problem) {
      notify.errorText(problem);
      return;
    }
    saveDistributor.mutate({
      id: editing?.id,
      payload: toDistributorPayload(form),
    });
  };

  return <div>
    <ModuleHeader slug="portal-distribuidor" title="Portal Distribuidor" description="Fornecedores aprovados, o que cada um vende e garantias." actions={<><Button onClick={openCreate}><Plus aria-hidden="true" />Novo distribuidor</Button></>} />
    <section aria-label="Resumo de fornecedores" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTile label="Fornecedores aprovados" value={distributors.length} intent="ok" />
      <KpiTile label="Categorias atendidas" value={categoriesCovered} intent="neutral" />
      <KpiTile label="Prazo de entrega informado (média)" value={averageLead === undefined ? NOT_INFORMED_LABEL : `${formatDecimal(averageLead, 1)} dias`} intent="neutral" />
      <KpiTile label="Entregas no prazo informadas (média)" value={averageOnTime === undefined ? NOT_INFORMED_LABEL : `${formatDecimal(averageOnTime, 1)}%`} intent="neutral" />
    </section>
    <p className="mt-3 text-xs leading-5 text-muted-foreground">Prazo, entregas no prazo, avaliação e casos de garantia são dados informados no cadastro de cada distribuidor. O sistema ainda não mede esses números. A média considera só quem informou.</p>

    {distributors.length === 0 ? <Card className="mt-6"><CardContent><EmptyState icon={Building2} title="Nenhum distribuidor aprovado" description="Cadastre o primeiro distribuidor aprovado da sua rede de fornecedores." action={<Button onClick={openCreate}><Plus aria-hidden="true" />Novo distribuidor</Button>} /></CardContent></Card> : <div className="mt-6 grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">{distributors.map((supplier) => <Card key={supplier.id}>
      <CardHeader>
        <div className="flex items-start justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2"><ShieldCheck className="size-5 shrink-0 text-status-ok" aria-hidden="true" />{supplier.name}</CardTitle>
            <CardDescription className="mt-1">{supplier.homologated_since ? `Aprovado desde ${supplier.homologated_since} · ` : ""}CNPJ {supplier.cnpj || "--"}</CardDescription>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button size="sm" variant="outline" aria-label={`Editar ${supplier.name}`} onClick={() => openEdit(supplier)}><Pencil aria-hidden="true" />Editar</Button>
            <Button size="sm" variant="ghost" aria-label={`Excluir ${supplier.name}`} onClick={() => setDeleting(supplier)}><Trash2 aria-hidden="true" />Excluir</Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="flex flex-wrap gap-2">{supplier.categories.length === 0 ? <span className="text-xs text-muted-foreground">Sem categorias cadastradas</span> : supplier.categories.map((category) => <Badge key={category} variant="secondary">{category}</Badge>)}</div>
        <div className="mt-4 rounded-lg border p-3"><p className="flex items-center gap-2 text-sm font-medium"><MapPin className="size-4 text-muted-foreground" aria-hidden="true" />{supplier.city || "--"}{supplier.state ? `/${supplier.state}` : ""}{supplier.distance_km > 0 ? ` · ${formatDecimal(supplier.distance_km, 1)} km` : ""}</p><div className="mt-3"><RatingStars rating={supplier.rating} /></div></div>
        <dl className="mt-4 space-y-3 text-sm">
          <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Prazo de entrega informado</dt><dd>{isInformed(supplier.lead_days) ? plural(supplier.lead_days, "dia") : NOT_INFORMED_LABEL}</dd></div>
          <div><div className="mb-2 flex justify-between gap-3"><dt className="text-muted-foreground">Entregas no prazo (informado)</dt><dd className="font-mono tabular-nums">{isInformed(supplier.on_time_pct) ? `${formatDecimal(supplier.on_time_pct, 1)}%` : NOT_INFORMED_LABEL}</dd></div>{isInformed(supplier.on_time_pct) ? <Progress value={supplier.on_time_pct} aria-label={`${supplier.name}: ${formatDecimal(supplier.on_time_pct, 1)}% de entregas no prazo, informado no cadastro`} /> : null}</div>
          <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Casos de garantia (informado)</dt><dd>{supplier.warranty_open > 0 ? <Badge variant="destructive">{plural(supplier.warranty_open, "aberto", "abertos")}</Badge> : <Badge variant="secondary">Nenhum caso informado</Badge>}</dd></div>
        </dl>
      </CardContent>
    </Card>)}</div>}

    <Card className="mt-6">
      <CardHeader><CardTitle>Casos de garantia por distribuidor</CardTitle><CardDescription>Ocorrências de garantia abertas, informadas pela operação.</CardDescription></CardHeader>
      <CardContent>{distributors.length === 0 ? <p className="text-sm text-muted-foreground">Cadastre distribuidores aprovados para acompanhar os casos de garantia.</p> : <><Table><TableHeader><TableRow><TableHead>Distribuidor</TableHead><TableHead>Praça</TableHead><TableHead>Casos abertos</TableHead><TableHead>Situação</TableHead><TableHead>Entregas no prazo (informado)</TableHead></TableRow></TableHeader><TableBody>{distributors.map((supplier) => <TableRow key={supplier.id}><TableCell className="font-medium">{supplier.name}</TableCell><TableCell>{supplier.city || "--"}{supplier.state ? `/${supplier.state}` : ""}</TableCell><TableCell className="font-mono tabular-nums">{supplier.warranty_open}</TableCell><TableCell>{supplier.warranty_open > 0 ? <Badge variant="destructive">Em atendimento de garantia</Badge> : <Badge variant="secondary">Nenhum caso informado</Badge>}</TableCell><TableCell>{isInformed(supplier.on_time_pct) ? `${formatDecimal(supplier.on_time_pct, 1)}% no prazo` : NOT_INFORMED_LABEL}</TableCell></TableRow>)}</TableBody></Table><p className="mt-4 text-sm text-muted-foreground">{warrantyCount === 0 ? "Nenhum caso de garantia foi informado para a rede de fornecedores aprovados." : `${plural(warrantyCount, "caso aguarda", "casos aguardam")} tratamento com os distribuidores.`}</p></>}</CardContent>
    </Card>

    <Dialog open={dialogOpen} onOpenChange={(open) => { if (!open) closeDialog(); else setDialogOpen(true); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{editing ? "Editar distribuidor aprovado" : "Novo distribuidor aprovado"}</DialogTitle>
          <DialogDescription>
            {editing
              ? "Atualize os dados do fornecedor aprovado. Prazo, entregas no prazo, avaliação e garantias com valor 0 aparecem como “Não informado”."
              : "Cadastre um fornecedor da sua rede de aprovados. As cotações dele aparecem na Aquisição de Peças. Prazo, entregas no prazo, avaliação e garantias são números que você informa aqui; deixe 0 no que você não souber e a tela mostra “Não informado”."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2"><Label htmlFor="dist-name">Nome</Label><Input id="dist-name" required className="mt-2" value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} placeholder="Ex.: Diesel Norte Distribuidora" /></div>
            <div><Label htmlFor="dist-cnpj">CNPJ</Label><Input id="dist-cnpj" className="mt-2" value={form.cnpj} onChange={(event) => setForm((current) => ({ ...current, cnpj: event.target.value }))} placeholder="00.000.000/0000-00" /></div>
            <div><Label htmlFor="dist-since">Aprovado desde</Label><Input id="dist-since" className="mt-2" value={form.homologated_since} onChange={(event) => setForm((current) => ({ ...current, homologated_since: event.target.value }))} placeholder="Ex.: 2024" /></div>
            <div><Label htmlFor="dist-city">Cidade</Label><Input id="dist-city" className="mt-2" value={form.city} onChange={(event) => setForm((current) => ({ ...current, city: event.target.value }))} /></div>
            <div>
              <Label htmlFor="dist-state">UF</Label>
              <Select value={form.state || NO_UF} onValueChange={(value) => setForm((current) => ({ ...current, state: value === NO_UF ? "" : value }))}>
                <SelectTrigger id="dist-state" className="mt-2">
                  <SelectValue placeholder="Não informado" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_UF}>Não informado</SelectItem>
                  {BR_STATES.map((uf) => <SelectItem key={uf} value={uf}>{uf}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="sm:col-span-2"><Label htmlFor="dist-categories">Categorias atendidas</Label><Input id="dist-categories" className="mt-2" value={form.categories} onChange={(event) => setForm((current) => ({ ...current, categories: event.target.value }))} placeholder="Separe por vírgula: Freios, Motor, Filtros" /></div>
            <div><Label htmlFor="dist-lead">Prazo de entrega informado (dias)</Label><Input id="dist-lead" type="number" min={0} className="mt-2" value={form.lead_days} onChange={(event) => setForm((current) => ({ ...current, lead_days: Math.trunc(numberInput(event.target.valueAsNumber)) }))} /></div>
            <div><Label htmlFor="dist-ontime">Entregas no prazo informadas (%)</Label><Input id="dist-ontime" type="number" min={0} max={100} step="0.1" className="mt-2" value={form.on_time_pct} onChange={(event) => setForm((current) => ({ ...current, on_time_pct: numberInput(event.target.valueAsNumber) }))} /></div>
            <div><Label htmlFor="dist-rating">Avaliação informada (0 a 5)</Label><Input id="dist-rating" type="number" min={0} max={5} step="0.1" className="mt-2" value={form.rating} onChange={(event) => setForm((current) => ({ ...current, rating: numberInput(event.target.valueAsNumber) }))} /></div>
            <div><Label htmlFor="dist-warranty">Casos de garantia abertos</Label><Input id="dist-warranty" type="number" min={0} className="mt-2" value={form.warranty_open} onChange={(event) => setForm((current) => ({ ...current, warranty_open: Math.trunc(numberInput(event.target.valueAsNumber)) }))} /></div>
          </div>
          <DialogFooter className="mt-6"><Button type="button" variant="outline" onClick={closeDialog}>Cancelar</Button><Button type="submit" disabled={!form.name.trim() || saveDistributor.isPending}><CheckCircle2 aria-hidden="true" />{saveDistributor.isPending ? "Salvando..." : editing ? "Salvar alterações" : "Cadastrar distribuidor"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <ConfirmDialog
      open={deleting !== null}
      onOpenChange={(open) => { if (!open) setDeleting(null); }}
      title={deleting ? `Excluir o distribuidor ${deleting.name}?` : "Excluir distribuidor?"}
      description="O cadastro será removido da rede de fornecedores aprovados. Se este distribuidor já tiver convite, cotação ou pedido de compra, a exclusão será recusada para preservar o histórico."
      confirmLabel="Excluir"
      pending={removeDistributor.isPending}
      onConfirm={() => {
        if (deleting) {
          removeDistributor.mutate(deleting, { onSettled: () => setDeleting(null) });
        }
      }}
    />
  </div>;
}
