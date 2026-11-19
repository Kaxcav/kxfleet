/** Orçamentos de oficina: criar orçamento ligado a uma O.S. e aprovar por link. */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, ExternalLink, Plus, RefreshCw, ShieldCheck } from "lucide-react";
import {
  Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, Input, Label,
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch,
} from "ui";
import { opsApi, type BudgetApproval, type ServiceOrderItem } from "../../../lib/ops-api";
import { acquisitionApi } from "../../../lib/ops/acquisition-api";
import { useBusinessContext } from "../../shared/api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { UserError } from "../../shared/errors";
import { notify } from "../../shared/notify";
import { ErrorState, formatDateTime, PageSkeleton } from "../../shared/states";
import { formatCurrency } from "../module-utils";
import { isBudgetAwaitingDecision, resolveBudgetLinkDisplay } from "./acquisition-logic";

type PendingConfirm =
  | { type: "revoke_budget"; budget: BudgetApproval }
  | { type: "reissue_budget"; budget: BudgetApproval }
  | { type: "reject_budget"; budget: BudgetApproval };

const budgetStatusLabels: Record<BudgetApproval["status"], string> = { pending_approval: "Aguardando aprovação", approved: "Aprovado", contested: "Contestado", rejected: "Reprovado" };

function copyApprovalLink(url: string): void {
  navigator.clipboard.writeText(url).then(
    () => notify.success("Link copiado."),
    () => notify.errorText("Não foi possível copiar. Selecione o link e copie à mão."),
  );
}

interface BudgetCardProps {
  budget: BudgetApproval;
  tenantId: string;
  sessionToken: string;
  canOperate: boolean;
  revokePending: boolean;
  reissuePending: boolean;
  contestPending: boolean;
  rejectPending: boolean;
  onRevoke(): void;
  onReissue(): void;
  onContest(): void;
  onReject(): void;
}

function BudgetCard({
  budget, tenantId, sessionToken, canOperate, revokePending, reissuePending, contestPending, rejectPending,
  onRevoke, onReissue, onContest, onReject,
}: BudgetCardProps) {
  const linkQuery = useQuery({
    queryKey: ["budget-link", tenantId, budget.id],
    queryFn: () => acquisitionApi.budgetLink(budget.id),
    enabled: sessionToken === "",
  });

  const display = resolveBudgetLinkDisplay({
    budgetStatus: budget.status,
    sessionToken,
    link: linkQuery.data,
    linkLoading: sessionToken === "" && linkQuery.isPending,
    linkError: sessionToken === "" && linkQuery.isError,
    canOperate,
    origin: typeof window !== "undefined" ? window.location.origin : "",
  });

  return <article className="rounded-lg border p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong className="font-mono text-sm">{budget.code}</strong>
      <Badge variant={budget.status === "approved" ? "secondary" : budget.status === "pending_approval" ? "destructive" : "outline"}>{budgetStatusLabels[budget.status]}</Badge>
    </div>
    <p className="mt-2 text-sm">{budget.workshop_name}</p>
    <p className="mt-1 text-xs text-muted-foreground">{budget.work_order_code} · {budget.vehicle_plate} · {formatDateTime(budget.created_at)}</p>
    <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
      <div><dt className="text-muted-foreground">Peças</dt><dd className="mt-1 font-mono">{formatCurrency(budget.total_parts)}</dd></div>
      <div><dt className="text-muted-foreground">Mão de obra</dt><dd className="mt-1 font-mono">{formatCurrency(budget.total_labor)}</dd></div>
      <div><dt className="text-muted-foreground">Total</dt><dd className="mt-1 font-mono font-semibold">{formatCurrency(budget.total_amount)}</dd></div>
    </dl>
    {display.mode === "full_link" ? <code className="mt-3 block break-all rounded bg-muted/50 px-2.5 py-1.5 font-mono text-xs text-muted-foreground">{display.url}</code> : null}
    {display.mode === "status" && isBudgetAwaitingDecision(budget.status) ? <p className="mt-2 text-xs text-muted-foreground">O link inteiro só aparece na hora em que é gerado. Para enviar de novo ao aprovador, gere outro link.</p> : null}
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
      {budget.requires_2fa ? <Badge variant="outline"><ShieldCheck aria-hidden="true" />Exige código de segurança</Badge> : <Badge variant="outline">Sem código de segurança</Badge>}
      <div className="flex flex-wrap items-center gap-2">
        {display.mode === "full_link" ? <>
          <Button type="button" size="sm" variant="outline" onClick={() => copyApprovalLink(display.url)}><Copy aria-hidden="true" />Copiar link</Button>
          <Button size="sm" variant="outline" asChild><a href={display.url} target="_blank" rel="noreferrer"><ExternalLink aria-hidden="true" />Abrir aprovação</a></Button>
          {display.canCancel ? <Button type="button" size="sm" variant="outline" disabled={revokePending} onClick={onRevoke}>{revokePending ? "Cancelando..." : "Cancelar link"}</Button> : null}
        </> : null}
        {display.mode === "loading" ? <span role="status" className="text-xs text-muted-foreground">Consultando link…</span> : null}
        {display.mode === "error" ? <>
          <span role="alert" className="text-xs text-destructive">Não foi possível consultar o link.</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void linkQuery.refetch()}>Tentar novamente</Button>
          {canOperate && isBudgetAwaitingDecision(budget.status) ? <Button type="button" size="sm" variant="outline" disabled={reissuePending} onClick={onReissue}><RefreshCw aria-hidden="true" />{reissuePending ? "Gerando..." : "Gerar novo link"}</Button> : null}
        </> : null}
        {display.mode === "status" ? <>
          <Badge variant={display.status === "active" ? "secondary" : display.status === "expired" ? "destructive" : "outline"}>{display.label}</Badge>
          {display.last4 ? <span className="font-mono text-xs text-muted-foreground">final {display.last4}</span> : null}
          {display.canReissue ? <Button type="button" size="sm" variant="outline" disabled={reissuePending} onClick={onReissue}><RefreshCw aria-hidden="true" />{reissuePending ? "Gerando..." : "Gerar novo link"}</Button> : null}
          {display.canCancel ? <Button type="button" size="sm" variant="outline" disabled={revokePending} onClick={onRevoke}>{revokePending ? "Cancelando..." : "Cancelar link"}</Button> : null}
        </> : null}
        {canOperate && budget.status === "pending_approval" ? <>
          <Button type="button" size="sm" variant="outline" disabled={contestPending} onClick={onContest}>{contestPending ? "Contestando..." : "Contestar"}</Button>
          <Button type="button" size="sm" variant="destructive" disabled={rejectPending} onClick={onReject}>{rejectPending ? "Reprovando..." : "Reprovar"}</Button>
        </> : null}
      </div>
    </div>
  </article>;
}

export function WorkshopBudgets({ canOperate }: { canOperate: boolean }) {
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const [selectedOs, setSelectedOs] = useState<ServiceOrderItem | null>(null);
  const [selectedWorkshopId, setSelectedWorkshopId] = useState("");
  const [budgetParts, setBudgetParts] = useState("");
  const [budgetLabor, setBudgetLabor] = useState("");
  const [requires2fa, setRequires2fa] = useState(true);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  // O servidor guarda só o resumo do código do link: o link inteiro existe uma única vez, na resposta de quem
  // cria o orçamento ou gera outro link. Enquanto esta tela estiver aberta, guardamos o token aqui.
  const [tokens, setTokens] = useState<Record<string, string>>({});
  const rememberToken = (id: string, token: string) => { if (token) setTokens((previous) => ({ ...previous, [id]: token })); };
  const forgetToken = (id: string) => { setTokens((previous) => Object.fromEntries(Object.entries(previous).filter(([key]) => key !== id))); };

  const query = useQuery({ queryKey: ["aquisicoes", tenantId], queryFn: () => opsApi.listAcquisitions() });
  const soQuery = useQuery({ queryKey: ["service-orders", tenantId], queryFn: () => opsApi.listServiceOrders() });
  const items = soQuery.data?.items ?? [];
  const workshops = soQuery.data?.service_centers ?? [];

  const createBudget = useMutation({
    mutationFn: () => {
      if (!selectedOs || !selectedWorkshopId) throw new UserError("Escolha uma Ordem de Serviço (O.S.) e uma oficina.");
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
      rememberToken(created.id, created.external_token);
      void queryClient.invalidateQueries({ queryKey: ["aquisicoes", tenantId] });
      setSelectedOs(null); setSelectedWorkshopId(""); setBudgetParts(""); setBudgetLabor(""); setRequires2fa(true);
      notify.success(`Orçamento ${created.code} criado. Copie o link agora: ele só aparece inteiro enquanto esta tela estiver aberta.`);
    },
    onError: (error) => notify.error(error, "Não foi possível criar o orçamento."),
  });
  const reissueBudgetLink = useMutation({
    mutationFn: ({ budget }: { budget: BudgetApproval }) => acquisitionApi.reissueBudgetLink(budget.id),
    onSuccess: (issued, variables) => {
      rememberToken(variables.budget.id, issued.token);
      queryClient.setQueryData(["budget-link", tenantId, variables.budget.id], issued.link);
      void queryClient.invalidateQueries({ queryKey: ["aquisicoes", tenantId] });
      notify.success("Link novo gerado. O anterior deixou de abrir.");
    },
    onError: (error) => notify.error(error, "Não foi possível gerar outro link."),
  });
  const revokeBudgetLink = useMutation({
    mutationFn: ({ budget }: { budget: BudgetApproval }) => opsApi.revokePortalToken("budget", budget.id),
    onSuccess: (_result, variables) => {
      forgetToken(variables.budget.id);
      void queryClient.invalidateQueries({ queryKey: ["budget-link", tenantId, variables.budget.id] });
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
      forgetToken(variables.budget.id);
      void queryClient.invalidateQueries({ queryKey: ["aquisicoes", tenantId] });
      notify.success(`Orçamento ${variables.budget.code} reprovado.`);
    },
    onError: (error) => notify.error(error, "Não foi possível reprovar o orçamento."),
  });

  if (query.isPending) return <PageSkeleton cards={2} />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const budgets = query.data.budgets;
  const close = (open: boolean) => { if (!open) setPendingConfirm(null); };
  const done = { onSettled: () => setPendingConfirm(null) };
  const blocked = items.length === 0 || workshops.length === 0 || createBudget.isPending;

  return <div className="space-y-6">
    <p className="text-sm text-muted-foreground">Orçamentos de oficina são os valores que uma oficina passa para uma O.S. Não é a cotação de peças com distribuidores.</p>
    <div className="grid items-start gap-6 xl:grid-cols-[1fr_1.2fr]">
      {canOperate ? <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Plus className="size-5" aria-hidden="true" />Novo orçamento</CardTitle>
          <CardDescription>Crie um orçamento ligado a uma Ordem de Serviço (O.S.) e a uma oficina, para aprovação.</CardDescription>
        </CardHeader>
        <CardContent>
          {!soQuery.isPending && (items.length === 0 || workshops.length === 0) ? <p role="alert" className="mb-4 rounded-lg border border-dashed p-3 text-sm text-muted-foreground">Cadastre uma O.S. e uma oficina em Serviços antes de criar um orçamento.</p> : null}
          <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (!selectedOs || !selectedWorkshopId) return; createBudget.mutate(); }}>
            <div>
              <Label htmlFor="budget-os">Ordem de Serviço (O.S.)</Label>
              <Select value={selectedOs?.id ?? ""} onValueChange={(value) => setSelectedOs(items.find((os) => os.id === value) ?? null)} disabled={blocked}>
                <SelectTrigger id="budget-os" className="mt-2 w-full"><SelectValue placeholder="Selecione a O.S." /></SelectTrigger>
                <SelectContent>{items.map((os) => <SelectItem key={os.id} value={os.id}>{os.code} · {os.vehicle_plate}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="budget-workshop">Oficina</Label>
              <Select value={selectedWorkshopId} onValueChange={setSelectedWorkshopId} disabled={blocked}>
                <SelectTrigger id="budget-workshop" className="mt-2 w-full"><SelectValue placeholder="Selecione a oficina" /></SelectTrigger>
                <SelectContent>{workshops.map((workshop) => <SelectItem key={workshop.id} value={workshop.id}>{workshop.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><Label htmlFor="budget-parts">Peças (R$)</Label><Input id="budget-parts" type="number" min={0} step="0.01" value={budgetParts} onChange={(event) => setBudgetParts(event.target.value)} placeholder="0,00" disabled={blocked} className="mt-2 font-mono" /></div>
              <div><Label htmlFor="budget-labor">Mão de obra (R$)</Label><Input id="budget-labor" type="number" min={0} step="0.01" value={budgetLabor} onChange={(event) => setBudgetLabor(event.target.value)} placeholder="0,00" disabled={blocked} className="mt-2 font-mono" /></div>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
              <Label htmlFor="budget-requires-2fa" className="cursor-pointer">Exige código de segurança na aprovação</Label>
              <Switch id="budget-requires-2fa" checked={requires2fa} onCheckedChange={setRequires2fa} disabled={blocked} />
            </div>
            <Button type="submit" className="w-full" disabled={blocked || !selectedOs || !selectedWorkshopId}><Plus aria-hidden="true" />{createBudget.isPending ? "Criando..." : "Criar orçamento"}</Button>
          </form>
        </CardContent>
      </Card> : null}

      <Card className={canOperate ? "" : "xl:col-span-2"}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><ShieldCheck className="size-5" aria-hidden="true" />Orçamentos para aprovação</CardTitle>
          <CardDescription>Orçamentos ligados às O.S., com o link que o aprovador usa para aprovar sem entrar no sistema.</CardDescription>
        </CardHeader>
        <CardContent>
          {budgets.length === 0 ? <EmptyState title="Nenhum orçamento" description={canOperate ? "Ainda não há orçamentos. Crie o primeiro no formulário ao lado." : "Ainda não há orçamentos."} /> : <div className="space-y-4">
            {budgets.map((budget) => (
              <BudgetCard
                key={budget.id}
                budget={budget}
                tenantId={tenantId}
                sessionToken={tokens[budget.id] || budget.external_token}
                canOperate={canOperate}
                revokePending={revokeBudgetLink.isPending}
                reissuePending={reissueBudgetLink.isPending}
                contestPending={contestBudget.isPending}
                rejectPending={rejectBudget.isPending}
                onRevoke={() => setPendingConfirm({ type: "revoke_budget", budget })}
                onReissue={() => setPendingConfirm({ type: "reissue_budget", budget })}
                onContest={() => contestBudget.mutate(budget.id)}
                onReject={() => setPendingConfirm({ type: "reject_budget", budget })}
              />
            ))}
          </div>}
        </CardContent>
      </Card>
    </div>

    {pendingConfirm?.type === "revoke_budget" ? <ConfirmDialog open onOpenChange={close} title={`Cancelar o link de aprovação do orçamento ${pendingConfirm.budget.code}?`} description="O link enviado ao aprovador deixa de funcionar. Você não poderá reativar este mesmo link." confirmLabel="Cancelar link" cancelLabel="Voltar" pending={revokeBudgetLink.isPending} onConfirm={() => revokeBudgetLink.mutate({ budget: pendingConfirm.budget }, done)} /> : null}
    {pendingConfirm?.type === "reissue_budget" ? <ConfirmDialog open onOpenChange={close} tone="default" title={`Gerar outro link para o orçamento ${pendingConfirm.budget.code}?`} description="O link anterior deixa de abrir. Envie o novo link ao aprovador." confirmLabel="Gerar novo link" cancelLabel="Voltar" pending={reissueBudgetLink.isPending} onConfirm={() => reissueBudgetLink.mutate({ budget: pendingConfirm.budget }, done)} /> : null}
    {pendingConfirm?.type === "reject_budget" ? <ConfirmDialog open onOpenChange={close} title={`Reprovar o orçamento ${pendingConfirm.budget.code}?`} description={`O orçamento de ${pendingConfirm.budget.workshop_name} será marcado como reprovado e deixará de aguardar aprovação.`} confirmLabel="Reprovar orçamento" pending={rejectBudget.isPending} onConfirm={() => rejectBudget.mutate({ budget: pendingConfirm.budget }, done)} /> : null}
  </div>;
}
