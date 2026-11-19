import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardList, Copy, Pencil, Plus, Trash2 } from "lucide-react";
import { Badge, Button, EmptyState, Input, Switch } from "ui";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { notify } from "../../shared/notify";
import { ErrorState } from "../../shared/states";
import { DELETE_PLAN_TEXT, deleteResultText, errorText, filterPlans, formatIntervals, groupByModel, planVehicleKindLabel } from "./logic";
import { preventiveApi, type Plan } from "../../../lib/ops/preventive-api";
import { ListSkeleton, PLANS_KEY } from "./shared";
import { PlanFormDialog } from "./plan-form";

type View = "lista" | "modelos";

function PlanCard({ plan, canOperate, busy, onEdit, onDuplicate, onDelete, onToggle }: {
  plan: Plan; canOperate: boolean; busy: boolean; onEdit(): void; onDuplicate(): void; onDelete(): void; onToggle(enabled: boolean): void;
}) {
  return (
    <li className="space-y-3 rounded-lg border bg-card p-4" style={plan.interval_color ? { borderLeft: `6px solid ${plan.interval_color}` } : undefined}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">{plan.name}</h3>
          {plan.description ? <p className="text-sm text-muted-foreground">{plan.description}</p> : null}
        </div>
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={plan.enabled} disabled={!canOperate || busy} aria-label={`Plano ${plan.name} ${plan.enabled ? "ativo" : "inativo"}`} onCheckedChange={onToggle} />
          {plan.enabled ? "Ativo" : "Inativo"}
        </label>
      </div>
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <div className="flex gap-2"><dt className="text-muted-foreground">Intervalo:</dt><dd className="font-medium">{formatIntervals(plan)}{plan.intervals.length > 0 && plan.recurrent ? " (recorrente)" : ""}</dd></div>
        <div className="flex gap-2"><dt className="text-muted-foreground">Tipo:</dt><dd>{planVehicleKindLabel(plan.vehicle_kind)}</dd></div>
        <div className="flex gap-2"><dt className="text-muted-foreground">Modelo:</dt><dd>{plan.brand_model || "Todos os modelos"}</dd></div>
        <div className="flex gap-2"><dt className="text-muted-foreground">Apontamentos / peças:</dt><dd>{plan.items_count} / {plan.parts_count}</dd></div>
      </dl>
      {canOperate ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={onEdit}><Pencil aria-hidden="true" />Editar</Button>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onDuplicate}><Copy aria-hidden="true" />Duplicar</Button>
          <Button type="button" size="sm" variant="outline" onClick={onDelete}><Trash2 aria-hidden="true" />Excluir</Button>
        </div>
      ) : null}
    </li>
  );
}

export function PlansTab({ canOperate }: { canOperate: boolean }) {
  const queryClient = useQueryClient();
  const plans = useQuery({ queryKey: [PLANS_KEY], queryFn: preventiveApi.listPlans });
  const [view, setView] = useState<View>("lista");
  const [search, setSearch] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Plan | null>(null);
  const [deleting, setDeleting] = useState<Plan | null>(null);
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: [PLANS_KEY] });
    void queryClient.invalidateQueries({ queryKey: ["preventiva-visao"] });
  };
  const toggle = useMutation({
    mutationFn: (input: { plan: Plan; enabled: boolean }) => preventiveApi.setPlanEnabled(input.plan.id, input.enabled),
    onSuccess: (plan) => { notify.success(`Plano ${plan.name} ${plan.enabled ? "ativado" : "desativado"}.`); refresh(); },
    onError: (error) => notify.errorText(errorText(error, "Não foi possível mudar a situação do plano.")),
  });
  const duplicate = useMutation({
    mutationFn: (plan: Plan) => preventiveApi.duplicatePlan(plan.id),
    onSuccess: (plan) => { notify.success(`Plano ${plan.name} criado.`); refresh(); },
    onError: (error) => notify.errorText(errorText(error, "Não foi possível duplicar o plano.")),
  });
  const remove = useMutation({
    mutationFn: (plan: Plan) => preventiveApi.deletePlan(plan.id).then((result) => ({ plan, result })),
    onSuccess: ({ plan, result }) => { setDeleting(null); notify.success(deleteResultText(plan.name, result.archived)); refresh(); },
    onError: (error) => { setDeleting(null); notify.errorText(errorText(error, "Não foi possível excluir o plano.")); },
  });
  const busy = toggle.isPending || duplicate.isPending;
  const openForm = (plan: Plan | null) => { setEditing(plan); setFormOpen(true); };

  const content = () => {
    if (plans.isPending) return <ListSkeleton label="Carregando os planos" />;
    if (plans.isError) return <ErrorState error={plans.error} onRetry={() => void plans.refetch()} />;
    if (plans.data.items.length === 0) {
      return (
        <EmptyState icon={ClipboardList} title="Nenhum plano de preventiva cadastrado." description="Crie um plano com o intervalo e os apontamentos da preventiva."
          action={canOperate ? <Button type="button" onClick={() => openForm(null)}><Plus aria-hidden="true" />Novo plano</Button> : undefined} />
      );
    }
    const filtered = filterPlans(plans.data.items, search);
    if (filtered.length === 0) return <EmptyState icon={ClipboardList} title="Nenhum plano nesta busca" description="Troque o texto da busca." />;
    const card = (plan: Plan) => (
      <PlanCard key={plan.id} plan={plan} canOperate={canOperate} busy={busy} onEdit={() => openForm(plan)}
        onDuplicate={() => duplicate.mutate(plan)} onDelete={() => setDeleting(plan)} onToggle={(enabled) => toggle.mutate({ plan, enabled })} />
    );
    if (view === "lista") return <ul className="grid gap-3 lg:grid-cols-2">{filtered.map(card)}</ul>;
    return (
      <div className="space-y-6">
        {groupByModel(filtered).map((group) => (
          <section key={group.key} aria-label={group.label} className="space-y-2">
            <h3 className="flex flex-wrap items-center gap-2 font-semibold">
              {group.label}
              {group.kinds.map((kind) => <Badge key={kind} variant="secondary">{kind}</Badge>)}
              <span className="text-sm font-normal text-muted-foreground">{group.plans.length === 1 ? "1 plano" : `${group.plans.length} planos`}</span>
            </h3>
            <ul className="grid gap-3 lg:grid-cols-2">{group.plans.map(card)}</ul>
          </section>
        ))}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Visão dos planos" className="inline-flex rounded-md border p-0.5">
          {(["lista", "modelos"] as View[]).map((option) => (
            <Button key={option} type="button" size="sm" variant={view === option ? "default" : "ghost"} aria-pressed={view === option} onClick={() => setView(option)}>
              {option === "lista" ? "Lista" : "Modelos"}
            </Button>
          ))}
        </div>
        <label htmlFor="planos-busca" className="sr-only">Buscar plano ou modelo</label>
        <Input id="planos-busca" className="max-w-xs" placeholder="Buscar plano ou modelo" value={search} onChange={(event) => setSearch(event.target.value)} />
        {canOperate ? <Button type="button" className="ml-auto" onClick={() => openForm(null)}><Plus aria-hidden="true" />Novo plano</Button> : null}
      </div>
      {content()}
      <PlanFormDialog open={formOpen} plan={editing} onClose={() => setFormOpen(false)} />
      <ConfirmDialog open={deleting !== null} onOpenChange={(open) => { if (!open) setDeleting(null); }} pending={remove.isPending}
        title="Excluir plano de preventiva" description={`${deleting ? `Excluir o plano ${deleting.name}? ` : ""}${DELETE_PLAN_TEXT}`}
        confirmLabel="Excluir" onConfirm={() => { if (deleting) remove.mutate(deleting); }} />
    </div>
  );
}
