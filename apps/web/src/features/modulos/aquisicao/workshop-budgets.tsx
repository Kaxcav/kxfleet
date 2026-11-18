/** Orçamentos de oficina: criar orçamento ligado a uma O.S. e aprovar por link. Código movido da tela antiga, sem mudar o comportamento. */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Plus, ShieldCheck } from "lucide-react";
import {
  Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, Input, Label,
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch,
} from "ui";
import { opsApi, type BudgetApproval, type ServiceOrderItem } from "../../../lib/ops-api";
import { useBusinessContext } from "../../shared/api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { UserError } from "../../shared/errors";
import { notify } from "../../shared/notify";
import { ErrorState, formatDateTime, PageSkeleton } from "../../shared/states";
import { formatCurrency } from "../module-utils";

type PendingConfirm = { type: "revoke_budget"; budget: BudgetApproval } | { type: "reject_budget"; budget: BudgetApproval };

const budgetStatusLabels: Record<BudgetApproval["status"], string> = { pending_approval: "Aguardando aprovação", approved: "Aprovado", contested: "Contestado", rejected: "Reprovado" };

export function WorkshopBudgets({ canOperate }: { canOperate: boolean }) {
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const [selectedOs, setSelectedOs] = useState<ServiceOrderItem | null>(null);
  const [selectedWorkshopId, setSelectedWorkshopId] = useState("");
  const [budgetParts, setBudgetParts] = useState("");
  const [budgetLabor, setBudgetLabor] = useState("");
  const [requires2fa, setRequires2fa] = useState(true);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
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
      void queryClient.invalidateQueries({ queryKey: ["aquisicoes", tenantId] });
      setSelectedOs(null); setSelectedWorkshopId(""); setBudgetParts(""); setBudgetLabor(""); setRequires2fa(true);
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
              <div><Label htmlFor="budget-labor">Mão de obra (R$)</Label><Input id="budget-labor" type="number" min={0} step="0.01" value={budgetLabor} onChange={(event) => setBudgetLabor(event.target.value)} placeholder="0.00" disabled={blocked} className="mt-2 font-mono" /></div>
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
            {budgets.map((budget) => <article key={budget.id} className="rounded-lg border p-4">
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
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                {budget.requires_2fa ? <Badge variant="outline"><ShieldCheck aria-hidden="true" />Exige código de segurança</Badge> : <Badge variant="outline">Sem código de segurança</Badge>}
                <div className="flex flex-wrap items-center gap-2">
                  {budget.external_token ? <>
                    <Button size="sm" variant="outline" asChild><a href={`/orcamento-aprovacao/${budget.external_token}`} target="_blank" rel="noreferrer"><ExternalLink aria-hidden="true" />Abrir aprovação</a></Button>
                    {canOperate ? <Button type="button" size="sm" variant="outline" disabled={revokeBudgetLink.isPending} onClick={() => setPendingConfirm({ type: "revoke_budget", budget })}>{revokeBudgetLink.isPending ? "Cancelando..." : "Cancelar link"}</Button> : null}
                  </> : <Badge variant="outline">Link cancelado</Badge>}
                  {canOperate && budget.status === "pending_approval" ? <>
                    <Button type="button" size="sm" variant="outline" disabled={contestBudget.isPending} onClick={() => contestBudget.mutate(budget.id)}>{contestBudget.isPending ? "Contestando..." : "Contestar"}</Button>
                    <Button type="button" size="sm" variant="destructive" disabled={rejectBudget.isPending} onClick={() => setPendingConfirm({ type: "reject_budget", budget })}>{rejectBudget.isPending ? "Reprovando..." : "Reprovar"}</Button>
                  </> : null}
                </div>
              </div>
            </article>)}
          </div>}
        </CardContent>
      </Card>
    </div>

    {pendingConfirm?.type === "revoke_budget" ? <ConfirmDialog open onOpenChange={close} title={`Cancelar o link de aprovação do orçamento ${pendingConfirm.budget.code}?`} description="O link enviado ao aprovador deixa de funcionar. Você não poderá reativar este mesmo link." confirmLabel="Cancelar link" cancelLabel="Voltar" pending={revokeBudgetLink.isPending} onConfirm={() => revokeBudgetLink.mutate({ budget: pendingConfirm.budget }, done)} /> : null}
    {pendingConfirm?.type === "reject_budget" ? <ConfirmDialog open onOpenChange={close} title={`Reprovar o orçamento ${pendingConfirm.budget.code}?`} description={`O orçamento de ${pendingConfirm.budget.workshop_name} será marcado como reprovado e deixará de aguardar aprovação.`} confirmLabel="Reprovar orçamento" pending={rejectBudget.isPending} onConfirm={() => rejectBudget.mutate({ budget: pendingConfirm.budget }, done)} /> : null}
  </div>;
}
