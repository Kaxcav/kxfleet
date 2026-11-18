import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { ArrowRight, CheckCircle2, ExternalLink, GitCompareArrows, MessageSquare, PackageCheck, PackagePlus, Plus, Send, ShieldCheck, ShoppingCart, TimerReset, Trophy } from "lucide-react";
import {
  Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Dialog,
  DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, EmptyState,
  Input, KpiTile, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  Switch, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Tabs, TabsContent, TabsList, TabsTrigger,
} from "ui";
import { api } from "../../lib/api";
import { computeBestMix, opsApi, type AcquisitionOrder, type BudgetApproval, type Distributor, type ServiceOrderItem } from "../../lib/ops-api";
import { bootstrapQueryOptions } from "../../lib/auth";
import { unwrap, useBusinessContext } from "../shared/api";
import { ConfirmDialog } from "../shared/confirm-dialog";
import { UserError } from "../shared/errors";
import { plural } from "../shared/labels";
import { notify } from "../shared/notify";
import { ErrorState, formatDateTime, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { formatCurrency, formatPercent } from "./module-utils";

type PendingConfirm =
  | { type: "advance"; acquisition: AcquisitionOrder; phaseId: AcquisitionOrder["phase"]; phaseLabel: string }
  | { type: "revoke_invite"; inviteId: string; supplier: string }
  | { type: "revoke_budget"; budget: BudgetApproval }
  | { type: "reject_budget"; budget: BudgetApproval };

interface AcquisitionsData { acquisitions: AcquisitionOrder[]; budgets: BudgetApproval[]; distributors: Distributor[] }

const emptyNewAcquisition = { title: "", unitId: "none", priority: "normal" as AcquisitionOrder["priority"], itemName: "", itemSku: "", itemQuantity: "1", itemPrice: "" };
const emptyNewItem = { name: "", sku: "", quantity: "1", price: "" };

const phases: { id: AcquisitionOrder["phase"]; label: string }[] = [
  { id: "1_regulation", label: "Regulação" },
  { id: "2_quoting", label: "Cotação" },
  { id: "3_technical_approval", label: "Aprovação Técnica" },
  { id: "4_purchase_orders", label: "Pedidos" },
  { id: "5_completed", label: "Concluído" },
];
const priorityLabels: Record<AcquisitionOrder["priority"], string> = { normal: "Normal", urgent: "Urgente", critical_aog: "Crítica · ativo parado" };
const budgetStatusLabels: Record<BudgetApproval["status"], string> = { pending_approval: "Aguardando aprovação", approved: "Aprovado", contested: "Contestado", rejected: "Reprovado" };
const chatChannels: { id: AcquisitionOrder["chats"][number]["channel"]; label: string }[] = [
  { id: "supplier", label: "Distribuidores · externo" },
  { id: "internal", label: "Equipe · interno" },
  { id: "approver", label: "Grupo de aprovadores" },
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
  const search = useSearch({ strict: false });
  const bootstrap = useQuery(bootstrapQueryOptions(search.tenant)).data;
  const authorName = bootstrap?.user.name ?? "";
  const [createOpen, setCreateOpen] = useState(false);
  const [newAcquisition, setNewAcquisition] = useState(emptyNewAcquisition);
  const [itemOpen, setItemOpen] = useState(false);
  const [newItem, setNewItem] = useState(emptyNewItem);
  const [chatDraft, setChatDraft] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [selectedOs, setSelectedOs] = useState<ServiceOrderItem | null>(null);
  const [selectedWorkshopId, setSelectedWorkshopId] = useState("");
  const [budgetParts, setBudgetParts] = useState("");
  const [budgetLabor, setBudgetLabor] = useState("");
  const [requires2fa, setRequires2fa] = useState(true);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const query = useQuery<AcquisitionsData>({ queryKey: ["aquisicoes", tenantId], queryFn: () => opsApi.listAcquisitions() });
  const soQuery = useQuery({ queryKey: ["service-orders", tenantId], queryFn: () => opsApi.listServiceOrders() });
  const items = soQuery.data?.items ?? [];
  const workshops = soQuery.data?.service_centers ?? [];
  const unitsQuery = useQuery({ queryKey: ["aquisicoes-units", tenantId], queryFn: () => unwrap(api.GET("/units", { params: { query: { limit: 100 } } })) });
  const units = unitsQuery.data?.items ?? [];
  const updateAcquisition = (updated: AcquisitionOrder) => queryClient.setQueryData<AcquisitionsData>(["aquisicoes", tenantId], (current) => current ? { ...current, acquisitions: current.acquisitions.map((acquisition) => acquisition.id === updated.id ? updated : acquisition) } : current);
  const prependAcquisition = (created: AcquisitionOrder) => {
    queryClient.setQueryData<AcquisitionsData>(["aquisicoes", tenantId], (current) => current ? { ...current, acquisitions: [created, ...current.acquisitions] } : current);
    setSelectedId(created.id);
  };
  const createAcquisition = useMutation({
    mutationFn: (payload: Partial<AcquisitionOrder>) => opsApi.createAcquisition(payload),
    onSuccess: (created) => {
      prependAcquisition(created);
      setCreateOpen(false);
      setNewAcquisition(emptyNewAcquisition);
      notify.success(`Aquisição ${created.code} criada na fase Regulação.`);
    },
    onError: (error) => notify.error(error, "Não foi possível criar a aquisição."),
  });
  const replenish = useMutation({
    mutationFn: () => opsApi.generateReplenishmentAcquisition(typeof search.unit === "string" ? search.unit : undefined),
    onSuccess: (created) => {
      prependAcquisition(created);
      notify.success(`Lista de reposição criada: ${created.code} com ${plural(created.items.length, "item", "itens")} abaixo do estoque mínimo de reposição.`);
    },
    onError: (error) => notify.error(error, "Não foi possível gerar a lista de reposição."),
  });
  const addItem = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Partial<AcquisitionOrder["items"][number]> }) => opsApi.addAcquisitionItem(id, payload),
    onSuccess: (updated) => {
      updateAcquisition(updated);
      setItemOpen(false);
      setNewItem(emptyNewItem);
      notify.success(`Item incluído em ${updated.code}.`);
    },
    onError: (error) => notify.error(error, "Não foi possível incluir o item."),
  });
  const shownAcquisitionId = selectedId || query.data?.acquisitions[0]?.id || "";
  const invitesQuery = useQuery({
    queryKey: ["aquisicoes-invites", shownAcquisitionId, tenantId],
    queryFn: () => opsApi.listAcquisitionInvites(shownAcquisitionId),
    enabled: shownAcquisitionId.length > 0,
  });
  const invites = invitesQuery.data?.items ?? [];
  const createInvite = useMutation({
    mutationFn: ({ id, supplier }: { id: string; supplier: string }) => opsApi.createAcquisitionInvite(id, { supplier_name: supplier }),
    onSuccess: (_result, variables) => {
      setInviteName("");
      void queryClient.invalidateQueries({ queryKey: ["aquisicoes-invites"] });
      notify.success(`Convite criado para ${variables.supplier}. Cada distribuidor recebe o seu próprio link.`);
    },
    onError: (error) => notify.error(error, "Não foi possível criar o convite."),
  });
  const revokeInvite = useMutation({
    mutationFn: ({ inviteId }: { inviteId: string; supplier: string }) => opsApi.revokeAcquisitionInvite(inviteId),
    onSuccess: (_result, variables) => {
      void queryClient.invalidateQueries({ queryKey: ["aquisicoes-invites"] });
      notify.success(`Convite de ${variables.supplier} cancelado. Aquele link deixou de abrir.`);
    },
    onError: (error) => notify.error(error, "Não foi possível cancelar o convite."),
  });
  const sendChat = useMutation({
    mutationFn: ({ id, channel, message }: { id: string; channel: AcquisitionOrder["chats"][number]["channel"]; message: string }) => opsApi.addAcquisitionChat(id, channel, authorName, message),
    onSuccess: (updated) => {
      updateAcquisition(updated);
      setChatDraft("");
    },
    onError: (error) => notify.error(error, "Não foi possível enviar a mensagem."),
  });
  const advancePhase = useMutation({
    mutationFn: ({ id, phase }: { id: string; phase: AcquisitionOrder["phase"] }) => opsApi.advanceAcquisitionPhase(id, phase),
    onSuccess: (updated) => {
      updateAcquisition(updated);
      notify.success(`Aquisição ${updated.code} avançou para ${phases.find((phase) => phase.id === updated.phase)?.label ?? "a próxima fase"}.`);
    },
    onError: (error) => notify.error(error, "Não foi possível avançar a aquisição."),
  });
  const submitQuote = useMutation({
    mutationFn: ({ acquisitionId, cell }: { acquisitionId: string; cell: Parameters<typeof opsApi.submitSupplierQuote>[1] }) => opsApi.submitSupplierQuote(acquisitionId, cell),
    onSuccess: (updated) => {
      updateAcquisition(updated);
      setQuoteDialogOpen(false);
      notify.success(`Cotação atualizada em ${updated.code}. A melhor combinação de compra foi recalculada.`);
    },
    onError: (error) => notify.error(error, "Não foi possível salvar a cotação."),
  });
  const createBudget = useMutation({
    mutationFn: () => {
      if (!selectedOs || !selectedWorkshopId) {
        throw new UserError("Escolha uma Ordem de Serviço (O.S.) e uma oficina.");
      }
      return opsApi.createBudget({
        total_parts: Math.max(0, Number(budgetParts) || 0),
        total_labor: Math.max(0, Number(budgetLabor) || 0),
        requires_2fa: requires2fa,
        service_order_id: selectedOs.id,
        vehicle_id: selectedOs.vehicle_id,
        workshop_id: selectedWorkshopId,
      });
    },
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ["aquisicoes", tenantId] });
      setSelectedOs(null);
      setSelectedWorkshopId("");
      setBudgetParts("");
      setBudgetLabor("");
      setRequires2fa(true);
      notify.success(`Orçamento ${created.code} criado e enviado para aprovação.`);
    },
    onError: (error) => notify.error(error, "Não foi possível criar o orçamento."),
  });
  const revokeBudgetLink = useMutation({
    mutationFn: ({ budget }: { budget: BudgetApproval }) => opsApi.revokePortalToken("budget", budget.id),
    onSuccess: (_result, variables) => {
      void queryClient.invalidateQueries({ queryKey: ["aquisicoes", tenantId] });
      notify.success(`Link de aprovação do orçamento ${variables.budget.code} cancelado.`);
    },
    onError: (error) => notify.error(error, "Não foi possível cancelar o link."),
  });
  const contestBudget = useMutation({
    mutationFn: (budgetId: string) => opsApi.setBudgetStatus(budgetId, "contested"),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["aquisicoes", tenantId] });
      notify.success("Orçamento marcado como contestado.");
    },
    onError: (error) => notify.error(error, "Não foi possível contestar o orçamento."),
  });
  const rejectBudget = useMutation({
    mutationFn: ({ budget }: { budget: BudgetApproval }) => opsApi.setBudgetStatus(budget.id, "rejected"),
    onSuccess: (_result, variables) => {
      void queryClient.invalidateQueries({ queryKey: ["aquisicoes", tenantId] });
      notify.success(`Orçamento ${variables.budget.code} reprovado.`);
    },
    onError: (error) => notify.error(error, "Não foi possível reprovar o orçamento."),
  });

  const renderConfirm = () => {
    const close = (open: boolean) => { if (!open) setPendingConfirm(null); };
    const done = { onSettled: () => setPendingConfirm(null) };
    if (pendingConfirm?.type === "advance") {
      const { acquisition, phaseId, phaseLabel } = pendingConfirm;
      return <ConfirmDialog open onOpenChange={close} title={`Avançar ${acquisition.code} para ${phaseLabel}?`} description="A aquisição passa para a próxima fase e não volta para a anterior." confirmLabel={`Avançar para ${phaseLabel}`} tone="default" pending={advancePhase.isPending} onConfirm={() => advancePhase.mutate({ id: acquisition.id, phase: phaseId }, done)} />;
    }
    if (pendingConfirm?.type === "revoke_invite") {
      const { inviteId, supplier } = pendingConfirm;
      return <ConfirmDialog open onOpenChange={close} title={`Cancelar o convite de ${supplier}?`} description="O link enviado a esse distribuidor deixa de abrir. As propostas que ele já enviou continuam na comparação." confirmLabel="Cancelar convite" cancelLabel="Voltar" pending={revokeInvite.isPending} onConfirm={() => revokeInvite.mutate({ inviteId, supplier }, done)} />;
    }
    if (pendingConfirm?.type === "revoke_budget") {
      const { budget } = pendingConfirm;
      return <ConfirmDialog open onOpenChange={close} title={`Cancelar o link de aprovação do orçamento ${budget.code}?`} description="O link enviado ao aprovador deixa de funcionar. Você não poderá reativar este mesmo link." confirmLabel="Cancelar link" cancelLabel="Voltar" pending={revokeBudgetLink.isPending} onConfirm={() => revokeBudgetLink.mutate({ budget }, done)} />;
    }
    if (pendingConfirm?.type === "reject_budget") {
      const { budget } = pendingConfirm;
      return <ConfirmDialog open onOpenChange={close} title={`Reprovar o orçamento ${budget.code}?`} description={`O orçamento de ${budget.workshop_name} será marcado como reprovado e deixará de aguardar aprovação.`} confirmLabel="Reprovar orçamento" pending={rejectBudget.isPending} onConfirm={() => rejectBudget.mutate({ budget }, done)} />;
    }
    return null;
  };

  if (query.isPending) return <><ModuleHeader slug="aquisicoes" title="Aquisição de Peças" description="Do pedido de cotação à compra concluída." /><PageSkeleton cards={4} /></>;
  if (query.error) return <><ModuleHeader slug="aquisicoes" title="Aquisição de Peças" description="Do pedido de cotação à compra concluída." /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

  const { acquisitions, budgets, distributors } = query.data;
  const selected = acquisitions.find((acquisition) => acquisition.id === selectedId) ?? acquisitions[0];
  const mixes = acquisitions.filter((acquisition) => acquisition.quotes.length > 0).map((acquisition) => computeBestMix(acquisition));
  const savingsKnown = mixes.some((mix) => mix.savings_item_count > 0);
  const potentialSavings = mixes.reduce((sum, mix) => sum + mix.lowest_price_mix.savings, 0);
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
      notify.errorText("Informe preço, prazo e marca oferecida para salvar a cotação.");
      return;
    }
    const supplier = suppliers.find((candidate) => candidate.id === quoteSupplierId);
    const previous = selected.quotes.find((quote) => quote.item_id === quoteItemId && quote.supplier_id === quoteSupplierId);
    if (!supplier) return;
    submitQuote.mutate({ acquisitionId: selected.id, cell: { supplier_id: supplier.id, supplier_name: supplier.name, item_id: quoteItemId, unit_price: unitPrice, lead_days: leadDays, brand_offered: brand.trim(), in_stock: inStock, selected: previous?.selected } });
  };

  return <div>
    <ModuleHeader slug="aquisicoes" title="Aquisição de Peças" description="Do pedido à compra concluída, com a comparação das propostas dos distribuidores." actions={<div className="flex flex-wrap items-center gap-2"><Button size="sm" variant="outline" disabled={replenish.isPending} onClick={() => replenish.mutate()}><PackagePlus aria-hidden="true" />{replenish.isPending ? "Gerando..." : "Gerar lista de reposição"}</Button><Button size="sm" onClick={() => { setNewAcquisition(emptyNewAcquisition); setCreateOpen(true); }}><Plus aria-hidden="true" />Nova aquisição</Button></div>} />
    <section aria-label="Resumo de aquisições" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTile label="Aquisições em andamento" value={acquisitions.filter((acquisition) => acquisition.phase !== "5_completed").length} intent="neutral" />
      <KpiTile label="Em cotação" value={acquisitions.filter((acquisition) => acquisition.phase === "2_quoting").length} intent="warn" />
      <KpiTile label="Economia possível" value={savingsKnown ? formatCurrency(potentialSavings) : "Sem preço de referência"} intent={savingsKnown ? "ok" : "neutral"} />
      <KpiTile label="Orçamentos aguardando código de segurança" value={budgets.filter((budget) => budget.status === "pending_approval" && budget.requires_2fa).length} intent="warn" />
    </section>

    {!selected ? <Card className="mt-6"><CardContent><EmptyState icon={ShoppingCart} title="Nenhuma aquisição cadastrada" description="Crie uma aquisição ou gere a lista de reposição com os itens do almoxarifado que estão abaixo do estoque mínimo." action={<div className="flex flex-wrap justify-center gap-2"><Button onClick={() => { setNewAcquisition(emptyNewAcquisition); setCreateOpen(true); }}><Plus aria-hidden="true" />Nova aquisição</Button><Button variant="outline" disabled={replenish.isPending} onClick={() => replenish.mutate()}><PackagePlus aria-hidden="true" />Gerar lista de reposição</Button></div>} /></CardContent></Card> : <>
      <Card className="mt-6">
        <CardHeader><div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between"><div><CardTitle>{selected.code} · {selected.title}</CardTitle><CardDescription>{selected.unit_name}{selected.vehicle_plate ? ` · ${selected.vehicle_plate}` : ""}{selected.work_order_code ? ` · ${selected.work_order_code}` : ""} · aberta em {formatDateTime(selected.created_at)}</CardDescription></div><Badge variant={selected.priority === "critical_aog" ? "destructive" : "secondary"}>{priorityLabels[selected.priority]}</Badge></div></CardHeader>
        <CardContent><div className="flex flex-col gap-3 sm:flex-row sm:items-end"><div className="min-w-64 flex-1"><Label htmlFor="acquisition-selector">Aquisição em análise</Label><Select value={selected.id} onValueChange={setSelectedId}><SelectTrigger id="acquisition-selector" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent>{acquisitions.map((acquisition) => <SelectItem key={acquisition.id} value={acquisition.id}>{acquisition.code} · {acquisition.title}</SelectItem>)}</SelectContent></Select></div><div className="text-xs text-muted-foreground">O link de cotação é por distribuidor, logo abaixo.</div></div></CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader><CardTitle>Etapas da compra</CardTitle><CardDescription>Do pedido à compra concluída. A aquisição avança uma fase por vez e não volta para a anterior.</CardDescription></CardHeader>
        <CardContent><ol className="grid gap-3 md:grid-cols-5">{phases.map((phase, index) => <li key={phase.id} aria-current={index === phaseIndex ? "step" : undefined} className={`rounded-lg border p-3 ${index === phaseIndex ? "border-primary" : ""}`}><div className="flex items-center gap-2">{index < phaseIndex ? <CheckCircle2 className="size-5 shrink-0 text-status-ok" aria-hidden="true" /> : <span className={`flex size-5 shrink-0 items-center justify-center rounded-full border font-mono text-xs ${index === phaseIndex ? "border-primary" : ""}`}>{index + 1}</span>}<span className={`text-sm font-medium ${index <= phaseIndex ? "" : "text-muted-foreground"}`}>{phase.label}</span></div></li>)}</ol>
          <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div className="text-sm text-muted-foreground">{selected.purchase_order_code ? <span className="mr-4">Pedido de compra: <strong className="font-mono text-foreground">{selected.purchase_order_code}</strong></span> : null}{!selected.purchase_order_code ? `Fase atual: ${phases[phaseIndex]?.label ?? selected.phase}` : null}</div>{nextPhase ? <Button disabled={advancePhase.isPending} onClick={() => setPendingConfirm({ type: "advance", acquisition: selected, phaseId: nextPhase.id, phaseLabel: nextPhase.label })}>{advancePhase.isPending ? "Avançando..." : <>Avançar para {nextPhase.label}<ArrowRight aria-hidden="true" /></>}</Button> : <Badge variant="secondary"><CheckCircle2 aria-hidden="true" />Compra concluída</Badge>}</div>
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader><CardTitle className="flex items-center gap-2"><ExternalLink className="size-5" aria-hidden="true" />Convites de cotação</CardTitle><CardDescription>Cada distribuidor recebe um link próprio. O nome que aparece na proposta vem do convite, então um distribuidor não consegue enviar nem alterar a proposta de outro. Se cancelar o convite, aquele link deixa de abrir.</CardDescription></CardHeader>
        <CardContent>
          <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(event) => { event.preventDefault(); if (inviteName.trim().length === 0) return; createInvite.mutate({ id: selected.id, supplier: inviteName.trim() }); }}>
            <Input aria-label="Nome do distribuidor" value={inviteName} onChange={(event) => setInviteName(event.target.value)} placeholder="Nome do distribuidor a convidar" />
            <Button type="submit" disabled={inviteName.trim().length === 0 || createInvite.isPending}><Plus aria-hidden="true" />{createInvite.isPending ? "Gerando..." : "Gerar convite"}</Button>
          </form>
          {invites.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">Nenhum distribuidor convidado ainda.</p> : <ul className="mt-4 space-y-2">{invites.map((invite) => <li key={invite.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
            <div className="min-w-0"><strong className="text-sm">{invite.supplier_name}</strong>{invite.revoked ? <Badge className="ml-2" variant="outline">Cancelado</Badge> : null}<code className="mt-1 block break-all font-mono text-xs text-muted-foreground">/cotacao-externa/{invite.token}</code></div>
            <div className="flex gap-2">{invite.revoked ? null : <><Button size="sm" variant="outline" asChild><a href={`/cotacao-externa/${invite.token}`} target="_blank" rel="noreferrer"><ExternalLink aria-hidden="true" />Abrir</a></Button><Button size="sm" variant="ghost" disabled={revokeInvite.isPending} onClick={() => setPendingConfirm({ type: "revoke_invite", inviteId: invite.id, supplier: invite.supplier_name })}>Cancelar convite</Button></>}</div>
          </li>)}</ul>}
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader><div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div><CardTitle className="flex items-center gap-2"><GitCompareArrows className="size-5" aria-hidden="true" />Comparação das cotações</CardTitle><CardDescription>Os itens ficam nas linhas e os distribuidores nas colunas. Os selos mostram o menor preço e o menor prazo de cada item. Toque em uma célula para informar ou revisar a proposta.</CardDescription></div><Button size="sm" variant="outline" onClick={() => { setNewItem(emptyNewItem); setItemOpen(true); }}><Plus aria-hidden="true" />Adicionar item</Button></div></CardHeader>
        <CardContent>{selected.items.length === 0 ? <EmptyState title="Nenhum item na aquisição" description="Inclua os itens da compra para começar a comparar as cotações." action={<Button onClick={() => { setNewItem(emptyNewItem); setItemOpen(true); }}><Plus aria-hidden="true" />Adicionar item</Button>} /> : <Table><TableHeader><TableRow><TableHead className="min-w-56">Item</TableHead>{suppliers.map((supplier) => <TableHead key={supplier.id} className="min-w-56">{supplier.name}</TableHead>)}</TableRow></TableHeader><TableBody>{selected.items.map((item) => {
          const itemQuotes = selected.quotes.filter((quote) => quote.item_id === item.id);
          const minPrice = itemQuotes.length > 0 ? Math.min(...itemQuotes.map((quote) => quote.unit_price)) : undefined;
          const minLead = itemQuotes.length > 0 ? Math.min(...itemQuotes.map((quote) => quote.lead_days)) : undefined;
          return <TableRow key={item.id}><TableCell className="whitespace-normal"><strong>{item.name}</strong><span className="mt-1 block font-mono text-xs text-muted-foreground">{item.sku} · {plural(item.quantity, "unidade", "unidades")}</span><span className="mt-1 block text-xs text-muted-foreground">Referência: {formatCurrency(item.reference_price)}/un.</span></TableCell>{suppliers.map((supplier) => {
            const quote = selected.quotes.find((candidate) => candidate.item_id === item.id && candidate.supplier_id === supplier.id);
            return <TableCell key={supplier.id} className="whitespace-normal">{quote ? <div className="rounded-md border p-3"><div className="flex flex-wrap items-center gap-2"><strong className="font-mono text-base tabular-nums">{formatCurrency(quote.unit_price)}</strong>{quote.unit_price === minPrice ? <Badge variant="secondary">Menor preço</Badge> : null}{quote.lead_days === minLead ? <Badge variant="outline">Menor prazo</Badge> : null}</div><p className="mt-2 text-sm">{plural(quote.lead_days, "dia")} · {quote.in_stock ? "em estoque" : "sob encomenda"}</p><p className="mt-1 text-xs text-muted-foreground">{quote.brand_offered}</p><p className="mt-2 font-mono text-xs">Total: {formatCurrency(quote.unit_price * item.quantity)}</p><Button size="xs" variant="ghost" className="mt-2" onClick={() => openQuote(item.id, supplier.id)}>Revisar cotação</Button></div> : <Button size="sm" variant="outline" className="w-full" onClick={() => openQuote(item.id, supplier.id)}>Informar cotação</Button>}</TableCell>;
          })}</TableRow>;
        })}</TableBody></Table>}</CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader><CardTitle className="flex items-center gap-2"><Trophy className="size-5" aria-hidden="true" />Melhor combinação de compra</CardTitle><CardDescription>Três formas de comprar, calculadas sobre as mesmas propostas. Preço de referência da compra: {bestMix && bestMix.reference_total > 0 ? formatCurrency(bestMix.reference_total) : "sem preço de referência"}.{bestMix && bestMix.quoted_item_count < bestMix.item_count ? ` Atenção: só ${bestMix.quoted_item_count} de ${plural(bestMix.item_count, "item", "itens")} receberam proposta. Os números abaixo cobrem apenas esses itens.` : ""}</CardDescription></CardHeader>
        <CardContent>{!bestMix ? <EmptyState icon={GitCompareArrows} title="Aguardando cotações" description="Informe ao menos uma proposta na comparação das cotações para ver as formas de comprar." /> : <div className="grid items-start gap-4 xl:grid-cols-3">
          <article className="rounded-lg border p-4"><div className="flex items-center gap-2"><Trophy className="size-5 text-status-ok" aria-hidden="true" /><h3 className="font-semibold">Comprar de vários distribuidores (menor preço)</h3></div><p className="mt-4 font-mono text-2xl font-semibold tabular-nums">{formatCurrency(bestMix.lowest_price_mix.total)}</p><div className="mt-3 flex flex-wrap gap-2">{bestMix.savings_item_count > 0 ? <><Badge variant="secondary">Economia de {formatCurrency(bestMix.lowest_price_mix.savings)}</Badge><Badge variant="secondary">{formatPercent(bestMix.lowest_price_mix.savings_pct)} sobre os itens com preço de referência</Badge></> : <Badge variant="outline">Sem preço de referência</Badge>}</div><p className="mt-3 text-sm text-muted-foreground">Prazo máximo de entrega: {plural(bestMix.lowest_price_mix.max_lead_days, "dia")}</p><ul className="mt-4 space-y-3">{bestMix.lowest_price_mix.allocations.map((allocation) => <li key={allocation.item_id} className="border-t pt-3 text-sm"><strong>{allocation.item_name}</strong><span className="mt-1 block text-xs text-muted-foreground">{plural(allocation.quantity, "unidade", "unidades")} · {allocation.supplier_name} · {plural(allocation.lead_days, "dia")}</span><span className="mt-1 block font-mono text-xs">{formatCurrency(allocation.unit_price)}/un. · {formatCurrency(allocation.total_price)}</span></li>)}</ul></article>
          <article className="rounded-lg border p-4"><div className="flex items-center gap-2"><TimerReset className="size-5" aria-hidden="true" /><h3 className="font-semibold">Comprar o que chega mais rápido</h3></div>{selected.priority === "critical_aog" ? <Badge className="mt-3" variant="destructive">Prioridade máxima · ativo parado</Badge> : null}<p className="mt-4 font-mono text-2xl font-semibold tabular-nums">{formatCurrency(bestMix.fastest_delivery_mix.total)}</p><p className="mt-3 text-lg font-medium">Entrega em até {plural(bestMix.fastest_delivery_mix.max_lead_days, "dia")}</p><p className="mt-2 text-sm text-muted-foreground">{bestMix.savings_item_count > 0 ? `Economia de ${formatCurrency(bestMix.fastest_delivery_mix.savings)} sobre a referência` : "Sem preço de referência"}</p><ul className="mt-4 space-y-3">{bestMix.fastest_delivery_mix.allocations.map((allocation) => <li key={allocation.item_id} className="border-t pt-3 text-sm"><strong>{allocation.item_name}</strong><span className="mt-1 block text-xs text-muted-foreground">{allocation.supplier_name} · {plural(allocation.lead_days, "dia")}</span></li>)}</ul></article>
          <article className="rounded-lg border p-4"><div className="flex items-center gap-2"><PackageCheck className="size-5" aria-hidden="true" /><h3 className="font-semibold">Comprar de um só distribuidor</h3></div>{hasCompleteSingleSupplier ? <><p className="mt-4 text-lg font-semibold">{bestMix.single_supplier_best.supplier_name}</p><p className="mt-2 font-mono text-2xl font-semibold tabular-nums">{formatCurrency(bestMix.single_supplier_best.total)}</p><p className="mt-3 text-sm text-muted-foreground">Prazo máximo de entrega: {plural(bestMix.single_supplier_best.max_lead_days, "dia")}</p><p className="mt-2 text-sm text-muted-foreground">Diferença para comprar de vários distribuidores: {formatCurrency(Math.max(0, bestMix.single_supplier_best.total - bestMix.lowest_price_mix.total))}</p></> : <p className="mt-4 text-sm text-muted-foreground">Nenhum distribuidor cotou todos os itens. Complete as cotações para comparar uma compra em um só distribuidor.</p>}</article>
        </div>}</CardContent>
      </Card>

      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[1.2fr_1fr]">
        <Card><CardHeader><CardTitle className="flex items-center gap-2"><MessageSquare className="size-5" aria-hidden="true" />Conversas da compra</CardTitle><CardDescription>Três conversas separadas, para não misturar negociação com o distribuidor, equipe interna e aprovadores.</CardDescription></CardHeader><CardContent><Tabs key={selected.id} defaultValue="supplier"><TabsList className="mb-4 flex h-auto flex-wrap justify-start">{chatChannels.map((channel) => <TabsTrigger key={channel.id} value={channel.id}>{channel.label} ({selected.chats.filter((message) => message.channel === channel.id).length})</TabsTrigger>)}</TabsList>{chatChannels.map((channel) => {
          const messages = selected.chats.filter((message) => message.channel === channel.id);
          return <TabsContent key={channel.id} value={channel.id}>{messages.length === 0 ? <p className="rounded-lg border py-8 text-center text-sm text-muted-foreground">Nenhuma mensagem em {channel.label}. Escreva abaixo para começar a conversa.</p> : <ol className="space-y-3">{messages.map((message) => <li key={message.id} className="rounded-lg border p-3"><div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">{message.author}</strong><time className="text-xs text-muted-foreground" dateTime={message.created_at}>{formatDateTime(message.created_at)}</time></div><p className="mt-2 text-sm">{message.message}</p></li>)}</ol>}
            <form className="mt-4 flex gap-2" onSubmit={(event) => { event.preventDefault(); if (chatDraft.trim().length === 0) return; sendChat.mutate({ id: selected.id, channel: channel.id, message: chatDraft.trim() }); }}>
              <Input aria-label={`Mensagem para ${channel.label}`} value={chatDraft} onChange={(event) => setChatDraft(event.target.value)} placeholder={`Escrever para ${channel.label}…`} />
              <Button type="submit" size="icon" variant="outline" disabled={chatDraft.trim().length === 0 || authorName === "" || sendChat.isPending} aria-label="Enviar mensagem"><Send aria-hidden="true" /></Button>
            </form>
          </TabsContent>;
        })}</Tabs></CardContent></Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Plus className="size-5" aria-hidden="true" />Novo orçamento</CardTitle>
              <CardDescription>Crie um orçamento ligado a uma Ordem de Serviço (O.S.) e a uma oficina, para aprovação.</CardDescription>
            </CardHeader>
            <CardContent>
              {!soQuery.isPending && (items.length === 0 || workshops.length === 0) ? (
                <p role="alert" className="mb-4 rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
                  Cadastre uma O.S. e uma oficina em Serviços antes de criar um orçamento.
                </p>
              ) : null}
              <form
                className="space-y-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!selectedOs || !selectedWorkshopId) return;
                  createBudget.mutate();
                }}
              >
                <div>
                  <Label htmlFor="budget-os">Ordem de Serviço (O.S.)</Label>
                  <Select
                    value={selectedOs?.id ?? ""}
                    onValueChange={(value) => setSelectedOs(items.find((os) => os.id === value) ?? null)}
                    disabled={items.length === 0 || workshops.length === 0 || createBudget.isPending}
                  >
                    <SelectTrigger id="budget-os" className="mt-2 w-full">
                      <SelectValue placeholder="Selecione a O.S." />
                    </SelectTrigger>
                    <SelectContent>
                      {items.map((os) => (
                        <SelectItem key={os.id} value={os.id}>
                          {os.code} · {os.vehicle_plate}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="budget-workshop">Oficina</Label>
                  <Select
                    value={selectedWorkshopId}
                    onValueChange={setSelectedWorkshopId}
                    disabled={items.length === 0 || workshops.length === 0 || createBudget.isPending}
                  >
                    <SelectTrigger id="budget-workshop" className="mt-2 w-full">
                      <SelectValue placeholder="Selecione a oficina" />
                    </SelectTrigger>
                    <SelectContent>
                      {workshops.map((workshop) => (
                        <SelectItem key={workshop.id} value={workshop.id}>
                          {workshop.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="budget-parts">Peças (R$)</Label>
                    <Input
                      id="budget-parts"
                      type="number"
                      min={0}
                      step="0.01"
                      value={budgetParts}
                      onChange={(event) => setBudgetParts(event.target.value)}
                      placeholder="0,00"
                      disabled={items.length === 0 || workshops.length === 0 || createBudget.isPending}
                      className="mt-2 font-mono"
                    />
                  </div>
                  <div>
                    <Label htmlFor="budget-labor">Mão de obra (R$)</Label>
                    <Input
                      id="budget-labor"
                      type="number"
                      min={0}
                      step="0.01"
                      value={budgetLabor}
                      onChange={(event) => setBudgetLabor(event.target.value)}
                      placeholder="0.00"
                      disabled={items.length === 0 || workshops.length === 0 || createBudget.isPending}
                      className="mt-2 font-mono"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
                  <Label htmlFor="budget-requires-2fa" className="cursor-pointer">Exige código de segurança na aprovação</Label>
                  <Switch
                    id="budget-requires-2fa"
                    checked={requires2fa}
                    onCheckedChange={setRequires2fa}
                    disabled={items.length === 0 || workshops.length === 0 || createBudget.isPending}
                  />
                </div>
                <Button
                  type="submit"
                  className="w-full"
                  disabled={items.length === 0 || workshops.length === 0 || !selectedOs || !selectedWorkshopId || createBudget.isPending}
                >
                  <Plus aria-hidden="true" />
                  {createBudget.isPending ? "Criando..." : "Criar orçamento"}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><ShieldCheck className="size-5" aria-hidden="true" />Orçamentos para aprovação</CardTitle>
              <CardDescription>Orçamentos ligados às O.S., com o link que o aprovador usa para aprovar sem entrar no sistema.</CardDescription>
            </CardHeader>
            <CardContent>
              {budgets.length === 0 ? (
                <EmptyState title="Nenhum orçamento" description="Ainda não há orçamentos. Crie o primeiro no formulário ao lado." />
              ) : (
                <div className="space-y-4">
                  {budgets.map((budget) => (
                    <article key={budget.id} className="rounded-lg border p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <strong className="font-mono text-sm">{budget.code}</strong>
                        <Badge variant={budget.status === "approved" ? "secondary" : budget.status === "pending_approval" ? "destructive" : "outline"}>
                          {budgetStatusLabels[budget.status]}
                        </Badge>
                      </div>
                      <p className="mt-2 text-sm">{budget.workshop_name}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{budget.work_order_code} · {budget.vehicle_plate} · {formatDateTime(budget.created_at)}</p>
                      <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
                        <div><dt className="text-muted-foreground">Peças</dt><dd className="mt-1 font-mono">{formatCurrency(budget.total_parts)}</dd></div>
                        <div><dt className="text-muted-foreground">Mão de obra</dt><dd className="mt-1 font-mono">{formatCurrency(budget.total_labor)}</dd></div>
                        <div><dt className="text-muted-foreground">Total</dt><dd className="mt-1 font-mono font-semibold">{formatCurrency(budget.total_amount)}</dd></div>
                      </dl>
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                        {budget.requires_2fa ? <Badge variant="outline"><ShieldCheck aria-hidden="true" />Exige código de segurança</Badge> : <Badge variant="outline">Sem código de segurança</Badge>}
                        <div className="flex flex-wrap items-center gap-2">
                          {budget.external_token ? (
                            <>
                              <Button size="sm" variant="outline" asChild>
                                <a href={`/orcamento-aprovacao/${budget.external_token}`} target="_blank" rel="noreferrer">
                                  <ExternalLink aria-hidden="true" />Abrir aprovação
                                </a>
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={revokeBudgetLink.isPending}
                                onClick={() => setPendingConfirm({ type: "revoke_budget", budget })}
                              >
                                {revokeBudgetLink.isPending ? "Cancelando..." : "Cancelar link"}
                              </Button>
                            </>
                          ) : (
                            <Badge variant="outline">Link cancelado</Badge>
                          )}
                          {budget.status === "pending_approval" ? (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={contestBudget.isPending}
                                onClick={() => contestBudget.mutate(budget.id)}
                              >
                                {contestBudget.isPending ? "Contestando..." : "Contestar"}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="destructive"
                                disabled={rejectBudget.isPending}
                                onClick={() => setPendingConfirm({ type: "reject_budget", budget })}
                              >
                                {rejectBudget.isPending ? "Reprovando..." : "Reprovar"}
                              </Button>
                            </>
                          ) : null}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </>}

    <Dialog open={createOpen} onOpenChange={(open) => { setCreateOpen(open); if (!open) setNewAcquisition(emptyNewAcquisition); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Nova aquisição</DialogTitle><DialogDescription>Abra uma compra na fase Regulação. Inclua o primeiro item agora ou depois, na comparação das cotações.</DialogDescription></DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2"><Label htmlFor="acq-title">Título da aquisição</Label><Input id="acq-title" value={newAcquisition.title} onChange={(event) => setNewAcquisition((prev) => ({ ...prev, title: event.target.value }))} placeholder="Ex.: Reposição de pneus da frota pesada" className="mt-2" /></div>
          <div><Label htmlFor="acq-unit">Filial</Label><Select value={newAcquisition.unitId} onValueChange={(value) => setNewAcquisition((prev) => ({ ...prev, unitId: value }))}><SelectTrigger id="acq-unit" className="mt-2 w-full"><SelectValue placeholder="Selecione a filial" /></SelectTrigger><SelectContent><SelectItem value="none">Sem filial</SelectItem>{units.map((unit) => <SelectItem key={unit.id} value={unit.id}>{unit.name}</SelectItem>)}</SelectContent></Select></div>
          <div><Label htmlFor="acq-priority">Prioridade</Label><Select value={newAcquisition.priority} onValueChange={(value) => setNewAcquisition((prev) => ({ ...prev, priority: value as AcquisitionOrder["priority"] }))}><SelectTrigger id="acq-priority" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent>{(Object.keys(priorityLabels) as AcquisitionOrder["priority"][]).map((value) => <SelectItem key={value} value={value}>{priorityLabels[value]}</SelectItem>)}</SelectContent></Select></div>
          <div className="sm:col-span-2 border-t pt-4"><p className="text-sm font-medium">Primeiro item (opcional)</p></div>
          <div><Label htmlFor="acq-item-name">Descrição do item</Label><Input id="acq-item-name" value={newAcquisition.itemName} onChange={(event) => setNewAcquisition((prev) => ({ ...prev, itemName: event.target.value }))} placeholder="Ex.: Pneu 295/80 R22.5" className="mt-2" /></div>
          <div><Label htmlFor="acq-item-sku">Código (SKU)</Label><Input id="acq-item-sku" value={newAcquisition.itemSku} onChange={(event) => setNewAcquisition((prev) => ({ ...prev, itemSku: event.target.value }))} placeholder="Ex.: PN-29580-R225" className="mt-2 font-mono" /></div>
          <div><Label htmlFor="acq-item-qty">Quantidade</Label><Input id="acq-item-qty" inputMode="numeric" value={newAcquisition.itemQuantity} onChange={(event) => setNewAcquisition((prev) => ({ ...prev, itemQuantity: event.target.value }))} className="mt-2 font-mono" /></div>
          <div><Label htmlFor="acq-item-price">Preço de referência (R$/un.)</Label><Input id="acq-item-price" inputMode="decimal" value={newAcquisition.itemPrice} onChange={(event) => setNewAcquisition((prev) => ({ ...prev, itemPrice: event.target.value }))} placeholder="0,00" className="mt-2 font-mono" /></div>
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setCreateOpen(false)}>Cancelar</Button><Button disabled={newAcquisition.title.trim().length === 0 || createAcquisition.isPending} onClick={() => {
          const quantity = Math.trunc(Number(newAcquisition.itemQuantity.replace(",", "."))) || 1;
          const price = Number(newAcquisition.itemPrice.replace(",", ".")) || 0;
          const items = newAcquisition.itemName.trim().length > 0 ? [{ name: newAcquisition.itemName.trim(), sku: newAcquisition.itemSku.trim(), quantity, reference_price: price }] : [];
          createAcquisition.mutate({ title: newAcquisition.title.trim(), unit_id: newAcquisition.unitId === "none" ? undefined : newAcquisition.unitId, priority: newAcquisition.priority, items: items as AcquisitionOrder["items"] });
        }}><CheckCircle2 aria-hidden="true" />{createAcquisition.isPending ? "Criando..." : "Criar aquisição"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={itemOpen} onOpenChange={(open) => { setItemOpen(open); if (!open) setNewItem(emptyNewItem); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Adicionar item</DialogTitle><DialogDescription>{selected ? `Incluir um item na aquisição ${selected.code}.` : ""}</DialogDescription></DialogHeader>
        <div className="space-y-4">
          <div><Label htmlFor="item-name">Descrição do item</Label><Input id="item-name" value={newItem.name} onChange={(event) => setNewItem((prev) => ({ ...prev, name: event.target.value }))} placeholder="Ex.: Kit de freio" className="mt-2" /></div>
          <div><Label htmlFor="item-sku">Código (SKU)</Label><Input id="item-sku" value={newItem.sku} onChange={(event) => setNewItem((prev) => ({ ...prev, sku: event.target.value }))} className="mt-2 font-mono" /></div>
          <div><Label htmlFor="item-qty">Quantidade</Label><Input id="item-qty" inputMode="numeric" value={newItem.quantity} onChange={(event) => setNewItem((prev) => ({ ...prev, quantity: event.target.value }))} className="mt-2 font-mono" /></div>
          <div><Label htmlFor="item-price">Preço de referência (R$/un.)</Label><Input id="item-price" inputMode="decimal" value={newItem.price} onChange={(event) => setNewItem((prev) => ({ ...prev, price: event.target.value }))} placeholder="0,00" className="mt-2 font-mono" /></div>
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setItemOpen(false)}>Cancelar</Button><Button disabled={!selected || newItem.name.trim().length === 0 || addItem.isPending} onClick={() => {
          if (!selected) return;
          const quantity = Math.trunc(Number(newItem.quantity.replace(",", "."))) || 1;
          const price = Number(newItem.price.replace(",", ".")) || 0;
          addItem.mutate({ id: selected.id, payload: { name: newItem.name.trim(), sku: newItem.sku.trim(), quantity, reference_price: price } });
        }}><CheckCircle2 aria-hidden="true" />{addItem.isPending ? "Incluindo..." : "Incluir item"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={quoteDialogOpen} onOpenChange={setQuoteDialogOpen}><DialogContent><DialogHeader><DialogTitle>Cotação do distribuidor</DialogTitle><DialogDescription>{selected?.code} · {suppliers.find((supplier) => supplier.id === quoteSupplierId)?.name} · {selected?.items.find((item) => item.id === quoteItemId)?.name}</DialogDescription></DialogHeader><div className="space-y-4">
      <div><Label htmlFor="quote-unit-price">Preço unitário (R$)</Label><Input id="quote-unit-price" type="number" min={0.01} step="0.01" value={unitPrice} onChange={(event) => setUnitPrice(Number.isFinite(event.target.valueAsNumber) ? event.target.valueAsNumber : 0)} className="mt-2" /></div>
      <div><Label htmlFor="quote-lead-days">Prazo de entrega (dias)</Label><Input id="quote-lead-days" type="number" min={0} step={1} value={leadDays} onChange={(event) => setLeadDays(Number.isFinite(event.target.valueAsNumber) ? Math.max(0, Math.trunc(event.target.valueAsNumber)) : 0)} className="mt-2" /></div>
      <div><Label htmlFor="quote-brand">Marca oferecida</Label><Input id="quote-brand" value={brand} onChange={(event) => setBrand(event.target.value)} placeholder="Fabricante e especificação da peça" className="mt-2" /></div>
      <div><Label htmlFor="quote-stock">Disponibilidade</Label><Select value={inStock ? "yes" : "no"} onValueChange={(value) => setInStock(value === "yes")}><SelectTrigger id="quote-stock" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="yes">Em estoque</SelectItem><SelectItem value="no">Sob encomenda</SelectItem></SelectContent></Select></div>
    </div><DialogFooter><Button variant="outline" onClick={() => setQuoteDialogOpen(false)}>Cancelar</Button><Button disabled={unitPrice <= 0 || !brand.trim() || submitQuote.isPending} onClick={saveQuote}><CheckCircle2 aria-hidden="true" />{submitQuote.isPending ? "Salvando..." : "Salvar cotação"}</Button></DialogFooter></DialogContent></Dialog>
    {renderConfirm()}
  </div>;
}
