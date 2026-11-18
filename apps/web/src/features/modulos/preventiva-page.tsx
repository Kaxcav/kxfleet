import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Calculator, CalendarClock, CheckCircle2, Clock3, Gauge, ListChecks, Play, Plus, Trash2, Truck, Wrench } from "lucide-react";
import {
  Alert, AlertDescription, AlertTitle, Badge, Button, Card, CardContent, CardDescription,
  CardHeader, CardTitle, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader,
  DialogTitle, EmptyState, Input, KpiTile, Label, Progress, Select, SelectContent, SelectItem,
  SelectTrigger, SelectValue, Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { opsApi, type PreventiveCalculator, type PreventivePlan, type PreventiveStatusRow } from "../../lib/ops-api";
import { useBusinessContext } from "../shared/api";
import { ConfirmDialog } from "../shared/confirm-dialog";
import { friendlyError } from "../shared/errors";
import { plural } from "../shared/labels";
import { notify } from "../shared/notify";
import { ErrorState, formatDateTime, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { PREVENTIVE_STATUS_LABELS, preventiveStatusMatches } from "./module-utils";

interface PreventiveData {
  plans: PreventivePlan[];
  calculators: PreventiveCalculator[];
  ruler: PreventiveStatusRow[];
}
type StatusFilter = "todos" | PreventiveStatusRow["status"];
type SequenceStep = PreventivePlan["sequence_steps"][number];
interface PlanFormState {
  name: string;
  vehicle_kind: PreventivePlan["vehicle_kind"];
  brand_model: string;
  interval_km: number;
  interval_hours: number;
  interval_days: number;
  warning_km: number;
  sequence_steps: SequenceStep[];
}

const numberFormat = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const statusLabels = PREVENTIVE_STATUS_LABELS;
// Ordem da régua que os colaboradores conhecem: Em dia, Perto de vencer, Vencida.
const statusOptions: { value: StatusFilter; label: string }[] = [
  { value: "todos", label: "Todos" },
  { value: "em_dia", label: "Em dia" },
  { value: "proxima", label: "Perto de vencer" },
  { value: "vencida", label: "Vencida" },
];
const triggerModeLabels: Record<PreventiveCalculator["trigger_mode"], string> = {
  hybrid: "Odômetro e horímetro",
  odometer: "Odômetro",
  hour_meter: "Horímetro",
  calendar: "Calendário",
};
const vehicleKindLabels: Record<PreventivePlan["vehicle_kind"], string> = {
  tractor: "Cavalo mecânico",
  trailer: "Carreta / implemento",
  light: "Veículo leve",
};


function newPlanForm(): PlanFormState {
  return {
    name: "",
    vehicle_kind: "tractor",
    brand_model: "",
    interval_km: 10_000,
    interval_hours: 250,
    interval_days: 45,
    warning_km: 1_500,
    sequence_steps: [
      { order: 1, label: "Preventiva 10.000 km — Lubrificação e inspeção", multiplier: 1, checklist_template_name: "Checklist Preventiva 10k", items_count: 24 },
      { order: 2, label: "Preventiva 20.000 km — Óleo, filtros e freios", multiplier: 2, checklist_template_name: "Checklist Preventiva 20k", items_count: 42 },
      { order: 3, label: "Preventiva 40.000 km — Transmissão e diferencial", multiplier: 4, checklist_template_name: "Checklist Preventiva 40k", items_count: 58 },
      { order: 4, label: "Preventiva 80.000 km — Revisão geral", multiplier: 8, checklist_template_name: "Checklist Preventiva 80k", items_count: 76 },
    ],
  };
}

function cycleProgress(row: PreventiveStatusRow): number {
  const interval = row.next_service_km - row.last_service_km;
  if (interval <= 0) return row.remaining_km <= 0 ? 100 : 0;
  return Math.max(0, Math.min(100, ((row.current_km - row.last_service_km) / interval) * 100));
}

function numberInput(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

export function PreventivaPage() {
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("todos");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [planForm, setPlanForm] = useState<PlanFormState>(newPlanForm);
  const [pendingRun, setPendingRun] = useState<PreventiveCalculator | null>(null);
  const preventiveQueryKey = ["preventiva", tenantId] as const;
  const query = useQuery({
    queryKey: preventiveQueryKey,
    queryFn: opsApi.listPreventive,
  });
  const executeCalculator = useMutation({
    mutationFn: (id: string) => opsApi.executeCalculator(id),
    onSuccess: (result) => {
      queryClient.setQueryData<PreventiveData>(preventiveQueryKey, (current) => current ? {
        ...current,
        calculators: current.calculators.map((calculator) => calculator.id === result.calculator.id ? result.calculator : calculator),
      } : current);
      notify.success(`Calculador ${result.calculator.name} executado: ${plural(result.generated_orders, "O.S. gerada", "O.S. geradas")}.`);
    },
    onError: (error) => notify.error(error, "Não foi possível executar o calculador."),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: preventiveQueryKey }),
  });
  const createPlan = useMutation({
    mutationFn: (payload: Partial<PreventivePlan>) => opsApi.createPreventivePlan(payload),
    onSuccess: (plan) => {
      notify.success(`Plano de preventiva ${plan.name} criado.`);
      setDialogOpen(false);
      setPlanForm(newPlanForm());
    },
    onError: (error) => notify.error(error, "Não foi possível criar o plano."),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: preventiveQueryKey }),
  });

  const updateStep = (order: number, patch: Partial<SequenceStep>) => {
    setPlanForm((current) => ({ ...current, sequence_steps: current.sequence_steps.map((step) => step.order === order ? { ...step, ...patch } : step) }));
  };
  const addStep = () => {
    setPlanForm((current) => {
      const last = current.sequence_steps[current.sequence_steps.length - 1];
      const order = Math.max(0, ...current.sequence_steps.map((step) => step.order)) + 1;
      return { ...current, sequence_steps: [...current.sequence_steps, { order, label: `Etapa ${order} da preventiva`, multiplier: (last?.multiplier ?? 0.5) * 2, checklist_template_name: "Novo checklist preventivo", items_count: 20 }] };
    });
  };
  const submitPlan = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    createPlan.mutate({
      ...planForm,
      name: planForm.name.trim(),
      brand_model: planForm.brand_model.trim(),
      enabled: true,
      sequence_steps: planForm.sequence_steps.map((step) => ({ ...step, label: step.label.trim(), checklist_template_name: step.checklist_template_name.trim() })),
    });
  };

  if (query.isPending) return <><ModuleHeader slug="preventiva" title="Preventiva" description="Quando cada veículo precisa de revisão e quais revisões fazer, em ordem." /><PageSkeleton cards={4} /></>;
  if (query.error) return <><ModuleHeader slug="preventiva" title="Preventiva" description="Quando cada veículo precisa de revisão e quais revisões fazer, em ordem." /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

  const { plans, calculators, ruler } = query.data;
  const statusCount = (status: StatusFilter) => ruler.filter((row) => preventiveStatusMatches(status, row.status)).length;
  const overdue = ruler.filter((row) => preventiveStatusMatches("vencida", row.status)).length;
  const filteredRuler = ruler.filter((row) => preventiveStatusMatches(statusFilter, row.status));
  const planValid = planForm.name.trim().length > 0 && planForm.brand_model.trim().length > 0 && planForm.interval_km > 0 && planForm.interval_hours > 0 && planForm.interval_days > 0 && planForm.warning_km >= 0 && planForm.sequence_steps.length > 0 && planForm.sequence_steps.every((step) => step.label.trim() && step.checklist_template_name.trim() && step.multiplier > 0 && step.items_count > 0);

  return <div>
    <ModuleHeader slug="preventiva" title="Preventiva" description="Quando cada veículo precisa de revisão e quais revisões fazer, em ordem." actions={<Button onClick={() => setDialogOpen(true)}><Plus aria-hidden="true" />Novo plano</Button>} />

    <section aria-label="Resumo da manutenção preventiva" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTile label="Ativos acompanhados" value={ruler.length} intent="neutral" />
      <KpiTile label="Em dia" value={statusCount("em_dia")} intent="ok" />
      <KpiTile label="Perto de vencer" value={statusCount("proxima")} intent={statusCount("proxima") > 0 ? "warn" : "ok"} />
      <KpiTile label="Vencidas" value={overdue} intent={overdue > 0 ? "fail" : "ok"} />
    </section>

    <Card className="mt-6">
      <CardHeader><CardTitle className="flex items-center gap-2"><Gauge className="size-5" aria-hidden="true" />Situação das revisões da frota</CardTitle><CardDescription>Onde cada ativo está no ciclo do plano, da última revisão até a próxima. Em dia, Perto de vencer ou Vencida.</CardDescription></CardHeader>
      <CardContent>
        <div className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5" aria-label="Filtro rápido da situação das revisões">
          {statusOptions.map((option) => {
            const count = option.value === "todos" ? ruler.length : statusCount(option.value);
            return <Button key={option.value} type="button" variant={statusFilter === option.value ? "default" : "outline"} className="justify-between" onClick={() => setStatusFilter(option.value)}>{option.label}<Badge variant={statusFilter === option.value ? "outline" : "secondary"}>{count}</Badge></Button>;
          })}
        </div>
        <div className="mb-5 max-w-sm"><Label htmlFor="preventive-status-filter">Filtrar ativos por situação</Label><Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as StatusFilter)}><SelectTrigger id="preventive-status-filter" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent>{statusOptions.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent></Select></div>
        {filteredRuler.length === 0 ? <EmptyState icon={CheckCircle2} title="Nenhum ativo nesta situação" description={ruler.length === 0 ? "Nenhum ativo está ligado a um plano de preventiva ainda. Cadastre um plano para começar." : "Escolha outra situação para ver os demais ativos."} action={statusFilter !== "todos" ? <Button onClick={() => setStatusFilter("todos")}>Ver todos</Button> : undefined} /> : <Table><TableHeader><TableRow><TableHead>Placa</TableHead><TableHead>Frota</TableHead><TableHead>Filial</TableHead><TableHead>Plano</TableHead><TableHead>Odômetro atual</TableHead><TableHead>Última revisão</TableHead><TableHead>Próxima revisão</TableHead><TableHead>Km restantes</TableHead><TableHead>Etapa da sequência</TableHead><TableHead>Situação</TableHead></TableRow></TableHeader><TableBody>{filteredRuler.map((row) => <TableRow key={row.vehicle_id}><TableCell className="font-mono font-semibold">{row.vehicle_plate}</TableCell><TableCell className="font-mono">{row.fleet_number}</TableCell><TableCell>{row.unit_name}</TableCell><TableCell className="min-w-48">{row.plan_name}</TableCell><TableCell className="font-mono tabular-nums">{numberFormat.format(row.current_km)} km</TableCell><TableCell className="font-mono tabular-nums">{numberFormat.format(row.last_service_km)} km</TableCell><TableCell className="font-mono tabular-nums">{numberFormat.format(row.next_service_km)} km</TableCell><TableCell><div className="min-w-40"><span className={`font-mono text-xs tabular-nums ${row.remaining_km < 0 ? "text-status-fail" : ""}`}>{row.remaining_km < 0 ? `${numberFormat.format(Math.abs(row.remaining_km))} km vencidos` : `${numberFormat.format(row.remaining_km)} km restantes`}</span><Progress className="mt-2" value={cycleProgress(row)} aria-label={`Andamento do ciclo de preventiva de ${row.vehicle_plate}: ${Math.round(cycleProgress(row))}%`} /></div></TableCell><TableCell className="min-w-52">{row.next_step_label}</TableCell><TableCell><Badge variant={row.status === "vencida" || row.status === "em_atraso" ? "destructive" : row.status === "proxima" ? "outline" : "secondary"}>{statusLabels[row.status]}</Badge></TableCell></TableRow>)}</TableBody></Table>}
      </CardContent>
    </Card>

    <section className="mt-6" aria-labelledby="preventive-calculators-title">
      <div className="mb-4"><h2 id="preventive-calculators-title" className="flex items-center gap-2 text-lg font-semibold"><Calculator className="size-5" aria-hidden="true" />Calculadores de preventiva</h2><p className="mt-1 text-sm text-muted-foreground">Calculam sozinhos, pelo odômetro, pelo horímetro ou pelos dois, quando cada ativo precisa de revisão, e podem abrir a O.S. automaticamente.</p></div>
      {calculators.length === 0 ? <Card><CardContent><EmptyState icon={Calculator} title="Nenhum calculador configurado" description="Ligue um calculador a um plano para avaliar a frota automaticamente." /></CardContent></Card> : <div className="grid items-stretch gap-4 xl:grid-cols-2">{calculators.map((calculator) => <Card key={calculator.id}>
        <CardHeader><div className="flex items-start justify-between gap-3"><div><CardTitle>{calculator.name}</CardTitle><CardDescription className="mt-1">{calculator.plan_name}</CardDescription></div><Badge variant={calculator.enabled ? "secondary" : "outline"}>{calculator.enabled ? "Ativa" : "Inativa"}</Badge></div></CardHeader>
        <CardContent>
          <dl className="grid gap-4 text-sm sm:grid-cols-2"><div><dt className="text-muted-foreground">Calcula por</dt><dd className="mt-1 font-medium">{triggerModeLabels[calculator.trigger_mode]}</dd></div><div><dt className="text-muted-foreground">Última execução</dt><dd className="mt-1 inline-flex items-center gap-1 font-medium"><Clock3 className="size-4" aria-hidden="true" /><time dateTime={calculator.last_run_at}>{formatDateTime(calculator.last_run_at)}</time></dd></div><div><dt className="text-muted-foreground">Ativos avaliados</dt><dd className="mt-1 font-mono text-lg font-semibold tabular-nums">{calculator.evaluated_vehicles}</dd></div><div><dt className="text-muted-foreground">Revisões encontradas</dt><dd className="mt-1 font-mono text-lg font-semibold tabular-nums">{calculator.triggered_count}</dd></div></dl>
          <div className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">{calculator.auto_open_os ? <Wrench className="size-4" aria-hidden="true" /> : <CalendarClock className="size-4" aria-hidden="true" />}{calculator.auto_open_os ? "Abre a O.S. automaticamente" : "Só avalia, não abre O.S."}</div>
          <Button className="mt-5 w-full" disabled={!calculator.enabled || executeCalculator.isPending} onClick={() => { if (calculator.auto_open_os) setPendingRun(calculator); else executeCalculator.mutate(calculator.id); }}><Play aria-hidden="true" />{executeCalculator.isPending && executeCalculator.variables === calculator.id ? "Executando..." : "Executar agora"}</Button>
        </CardContent>
      </Card>)}</div>}
    </section>

    <section className="mt-6" aria-labelledby="preventive-plans-title">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><h2 id="preventive-plans-title" className="flex items-center gap-2 text-lg font-semibold"><ListChecks className="size-5" aria-hidden="true" />Planos de preventiva</h2><p className="mt-1 text-sm text-muted-foreground">Intervalo, aviso e checklist de cada etapa do ciclo de revisões (por exemplo 10.000 km, 20.000 km e assim por diante).</p></div><Button variant="outline" onClick={() => setDialogOpen(true)}><Plus aria-hidden="true" />Novo plano</Button></div>
      {plans.length === 0 ? <Card><CardContent><EmptyState icon={Truck} title="Nenhum plano de revisão cadastrado" description="Cadastre o primeiro plano e as etapas dele para acompanhar a frota." action={<Button onClick={() => setDialogOpen(true)}><Plus aria-hidden="true" />Novo plano</Button>} /></CardContent></Card> : <div className="space-y-4">{plans.map((plan) => <Card key={plan.id}>
        <CardHeader><div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between"><div><CardTitle>{plan.name}</CardTitle><CardDescription className="mt-1">{vehicleKindLabels[plan.vehicle_kind]} · {plan.brand_model}</CardDescription></div><div className="flex flex-wrap gap-2"><Badge variant={plan.enabled ? "secondary" : "outline"}>{plan.enabled ? "Plano ativo" : "Plano inativo"}</Badge><Badge variant="outline">{plural(plan.active_vehicles, "ativo", "ativos")}</Badge></div></div></CardHeader>
        <CardContent>
          <dl className="grid gap-3 rounded-lg border p-4 text-sm sm:grid-cols-2 xl:grid-cols-4"><div><dt className="text-muted-foreground">Intervalo base</dt><dd className="mt-1 font-mono font-medium tabular-nums">{numberFormat.format(plan.interval_km)} km</dd></div><div><dt className="text-muted-foreground">Horímetro</dt><dd className="mt-1 font-mono font-medium tabular-nums">{numberFormat.format(plan.interval_hours)} h</dd></div><div><dt className="text-muted-foreground">Calendário</dt><dd className="mt-1 font-mono font-medium tabular-nums">{plural(plan.interval_days, "dia")}</dd></div><div><dt className="text-muted-foreground">Aviso antecipado</dt><dd className="mt-1 font-mono font-medium tabular-nums">{numberFormat.format(plan.warning_km)} km</dd></div></dl>
          <div className="mt-4 grid gap-3 lg:grid-cols-2">{[...plan.sequence_steps].sort((a, b) => a.order - b.order).map((step) => <article key={step.order} className="rounded-lg border p-4"><div className="flex items-start justify-between gap-3"><Badge variant="secondary">Etapa {step.order} · {numberFormat.format(plan.interval_km * step.multiplier)} km</Badge><span className="text-xs text-muted-foreground">{step.multiplier}× intervalo</span></div><h3 className="mt-3 text-sm font-semibold leading-5">{step.label}</h3><p className="mt-2 text-sm text-muted-foreground">{step.checklist_template_name}</p><p className="mt-2 inline-flex items-center gap-1 text-xs text-muted-foreground"><ListChecks className="size-3.5" aria-hidden="true" />{plural(step.items_count, "item", "itens")} no checklist</p></article>)}</div>
        </CardContent>
      </Card>)}</div>}
    </section>

    {executeCalculator.error ? <Alert variant="destructive" className="mt-6"><AlertTriangle aria-hidden="true" /><AlertTitle>Calculador não executado</AlertTitle><AlertDescription>{friendlyError(executeCalculator.error)}</AlertDescription></Alert> : null}

    <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader><DialogTitle>Novo plano de preventiva</DialogTitle><DialogDescription>Defina os intervalos do plano e as etapas de revisão (por exemplo 10.000 km, 20.000 km, 40.000 km), ou outra sequência.</DialogDescription></DialogHeader>
        <form onSubmit={submitPlan}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2"><Label htmlFor="plan-name">Nome do plano</Label><Input id="plan-name" required className="mt-2" value={planForm.name} onChange={(event) => setPlanForm((current) => ({ ...current, name: event.target.value }))} placeholder="Ex.: Plano Ouro Cavalos Mecânicos" /></div>
            <div><Label htmlFor="plan-kind">Tipo de ativo</Label><Select value={planForm.vehicle_kind} onValueChange={(value) => setPlanForm((current) => ({ ...current, vehicle_kind: value as PreventivePlan["vehicle_kind"] }))}><SelectTrigger id="plan-kind" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="tractor">Cavalo mecânico</SelectItem><SelectItem value="trailer">Carreta / implemento</SelectItem><SelectItem value="light">Veículo leve</SelectItem></SelectContent></Select></div>
            <div><Label htmlFor="plan-brand-model">Marcas e modelos</Label><Input id="plan-brand-model" required className="mt-2" value={planForm.brand_model} onChange={(event) => setPlanForm((current) => ({ ...current, brand_model: event.target.value }))} placeholder="Ex.: Volvo FH / Scania R" /></div>
            <div><Label htmlFor="plan-interval-km">Intervalo base (km)</Label><Input id="plan-interval-km" required type="number" min={1} className="mt-2" value={planForm.interval_km} onChange={(event) => setPlanForm((current) => ({ ...current, interval_km: numberInput(event.target.valueAsNumber) }))} /></div>
            <div><Label htmlFor="plan-warning-km">Aviso antecipado (km)</Label><Input id="plan-warning-km" required type="number" min={0} className="mt-2" value={planForm.warning_km} onChange={(event) => setPlanForm((current) => ({ ...current, warning_km: numberInput(event.target.valueAsNumber) }))} /></div>
            <div><Label htmlFor="plan-interval-hours">Intervalo por horímetro (h)</Label><Input id="plan-interval-hours" required type="number" min={1} className="mt-2" value={planForm.interval_hours} onChange={(event) => setPlanForm((current) => ({ ...current, interval_hours: numberInput(event.target.valueAsNumber) }))} /></div>
            <div><Label htmlFor="plan-interval-days">Intervalo por calendário (dias)</Label><Input id="plan-interval-days" required type="number" min={1} className="mt-2" value={planForm.interval_days} onChange={(event) => setPlanForm((current) => ({ ...current, interval_days: numberInput(event.target.valueAsNumber) }))} /></div>
          </div>

          <div className="my-5 flex items-center justify-between gap-3 border-t pt-5"><div><h3 className="font-medium">Etapas da sequência</h3><p className="mt-1 text-sm text-muted-foreground">O multiplicador define a quilometragem de cada etapa sobre o intervalo base.</p></div><Button type="button" variant="outline" size="sm" onClick={addStep}><Plus aria-hidden="true" />Adicionar etapa</Button></div>
          <div className="space-y-4">{planForm.sequence_steps.map((step, index) => <fieldset key={step.order} className="rounded-lg border p-4"><legend className="px-1 text-sm font-medium">Etapa {index + 1} · {numberFormat.format(planForm.interval_km * step.multiplier)} km</legend><div className="grid gap-3 sm:grid-cols-2"><div className="sm:col-span-2"><Label htmlFor={`step-label-${step.order}`}>Descrição da etapa</Label><Input id={`step-label-${step.order}`} required className="mt-2" value={step.label} onChange={(event) => updateStep(step.order, { label: event.target.value })} /></div><div><Label htmlFor={`step-checklist-${step.order}`}>Formulário do checklist</Label><Input id={`step-checklist-${step.order}`} required className="mt-2" value={step.checklist_template_name} onChange={(event) => updateStep(step.order, { checklist_template_name: event.target.value })} /></div><div><Label htmlFor={`step-multiplier-${step.order}`}>Multiplicador do intervalo</Label><Input id={`step-multiplier-${step.order}`} required type="number" min={0.01} step="0.01" className="mt-2" value={step.multiplier} onChange={(event) => updateStep(step.order, { multiplier: numberInput(event.target.valueAsNumber) })} /></div><div><Label htmlFor={`step-items-${step.order}`}>Itens do checklist</Label><Input id={`step-items-${step.order}`} required type="number" min={1} className="mt-2" value={step.items_count} onChange={(event) => updateStep(step.order, { items_count: Math.trunc(numberInput(event.target.valueAsNumber)) })} /></div><div className="flex items-end justify-end"><Button type="button" variant="ghost" size="sm" disabled={planForm.sequence_steps.length === 1} onClick={() => setPlanForm((current) => ({ ...current, sequence_steps: current.sequence_steps.filter((item) => item.order !== step.order) }))}><Trash2 aria-hidden="true" />Remover etapa</Button></div></div></fieldset>)}</div>

          {createPlan.error ? <Alert variant="destructive" className="mt-4"><AlertTriangle aria-hidden="true" /><AlertTitle>Nenhum plano de revisão cadastrado</AlertTitle><AlertDescription>{friendlyError(createPlan.error)}</AlertDescription></Alert> : null}
          <DialogFooter className="mt-6"><Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancelar</Button><Button type="submit" disabled={!planValid || createPlan.isPending}><CheckCircle2 aria-hidden="true" />{createPlan.isPending ? "Salvando plano..." : "Cadastrar plano"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    {pendingRun ? <ConfirmDialog open onOpenChange={(open) => { if (!open) setPendingRun(null); }} title={`Executar o calculador ${pendingRun.name} agora?`} description="Ele vai avaliar a frota e abrir Ordens de Serviço (O.S.) de verdade para os ativos que precisam de revisão." confirmLabel="Executar agora" tone="default" pending={executeCalculator.isPending} onConfirm={() => executeCalculator.mutate(pendingRun.id, { onSettled: () => setPendingRun(null) })} /> : null}
  </div>;
}
