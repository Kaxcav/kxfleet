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
import { formatIsoDate, PREVENTIVE_STATUS_LABELS, preventiveBasisLabel, preventiveDecisionLabel, preventiveStatusMatches } from "./module-utils";

interface PreventiveData {
  plans: PreventivePlan[];
  calculators: PreventiveCalculator[];
  ruler: PreventiveStatusRow[];
}
type StatusFilter = "todos" | PreventiveStatusRow["status"];
type SequenceStep = PreventivePlan["sequence_steps"][number];
interface StepFormState { order: number; label: string; multiplier: string; checklist_template_name: string; items_count: string }
interface PlanFormState {
  name: string;
  vehicle_kind: PreventivePlan["vehicle_kind"];
  brand_model: string;
  interval_km: string;
  interval_days: string;
  warning_km: string;
  enabled: boolean;
  sequence_steps: StepFormState[];
}

const numberFormat = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const statusLabels = PREVENTIVE_STATUS_LABELS;
const statusOptions: { value: StatusFilter; label: string }[] = [
  { value: "todos", label: "Todos" },
  { value: "em_dia", label: "Em dia" },
  { value: "proxima", label: "Perto de vencer" },
  { value: "vencida", label: "Vencida" },
  { value: "sem_historico", label: "Sem histórico de preventiva" },
];
const vehicleKindLabels: Record<PreventivePlan["vehicle_kind"], string> = {
  tractor: "Cavalo mecânico",
  trailer: "Carreta / implemento",
  light: "Veículo leve",
};


// O formulário nasce vazio: nada de etapas, nomes ou números de exemplo gravados por conta do sistema.
function newStep(order: number): StepFormState {
  return { order, label: "", multiplier: "", checklist_template_name: "", items_count: "" };
}

function newPlanForm(): PlanFormState {
  return { name: "", vehicle_kind: "tractor", brand_model: "", interval_km: "", interval_days: "", warning_km: "", enabled: true, sequence_steps: [newStep(1)] };
}

function toNumber(value: string): number {
  const parsed = Number(value.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : 0;
}

function cycleProgress(row: PreventiveStatusRow): number {
  if (row.last_service_km === null || row.next_service_km === null || row.remaining_km === null) return 0;
  const interval = row.next_service_km - row.last_service_km;
  if (interval <= 0) return row.remaining_km <= 0 ? 100 : 0;
  return Math.max(0, Math.min(100, ((row.current_km - row.last_service_km) / interval) * 100));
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

  const updateStep = (order: number, patch: Partial<StepFormState>) => {
    setPlanForm((current) => ({ ...current, sequence_steps: current.sequence_steps.map((step) => step.order === order ? { ...step, ...patch } : step) }));
  };
  const addStep = () => {
    setPlanForm((current) => ({ ...current, sequence_steps: [...current.sequence_steps, newStep(Math.max(0, ...current.sequence_steps.map((step) => step.order)) + 1)] }));
  };
  const submitPlan = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    createPlan.mutate({
      name: planForm.name.trim(),
      vehicle_kind: planForm.vehicle_kind,
      brand_model: planForm.brand_model.trim(),
      interval_km: Math.trunc(toNumber(planForm.interval_km)),
      interval_days: Math.trunc(toNumber(planForm.interval_days)),
      warning_km: Math.trunc(toNumber(planForm.warning_km)),
      enabled: planForm.enabled,
      sequence_steps: planForm.sequence_steps.map((step): SequenceStep => ({ order: step.order, label: step.label.trim(), multiplier: toNumber(step.multiplier), checklist_template_name: step.checklist_template_name.trim(), items_count: Math.trunc(toNumber(step.items_count)) })),
    });
  };

  if (query.isPending) return <><ModuleHeader slug="preventiva" title="Preventiva" description="Quando cada veículo precisa de revisão e quais revisões fazer, em ordem." /><PageSkeleton cards={4} /></>;
  if (query.error) return <><ModuleHeader slug="preventiva" title="Preventiva" description="Quando cada veículo precisa de revisão e quais revisões fazer, em ordem." /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

  const { plans, calculators, ruler } = query.data;
  const statusCount = (status: StatusFilter) => ruler.filter((row) => preventiveStatusMatches(status, row.status)).length;
  const overdue = ruler.filter((row) => preventiveStatusMatches("vencida", row.status)).length;
  const filteredRuler = ruler.filter((row) => preventiveStatusMatches(statusFilter, row.status));
  const formKm = toNumber(planForm.interval_km);
  const formDays = toNumber(planForm.interval_days);
  const planValid = planForm.name.trim().length > 0 && planForm.brand_model.trim().length > 0 && (formKm > 0 || formDays > 0) && toNumber(planForm.warning_km) >= 0 && planForm.sequence_steps.length > 0 && planForm.sequence_steps.every((step) => step.label.trim() && toNumber(step.multiplier) > 0);
  const semHistorico = statusCount("sem_historico");
  const planById = new Map(plans.map((plan) => [plan.id, plan]));

  return <div>
    <ModuleHeader slug="preventiva" title="Preventiva" description="Quando cada veículo precisa de revisão e quais revisões fazer, em ordem." actions={<Button onClick={() => setDialogOpen(true)}><Plus aria-hidden="true" />Novo plano</Button>} />

    <section aria-label="Resumo da manutenção preventiva" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
      <KpiTile label="Ativos acompanhados" value={ruler.length} intent="neutral" />
      <KpiTile label="Em dia" value={statusCount("em_dia")} intent="ok" />
      <KpiTile label="Perto de vencer" value={statusCount("proxima")} intent={statusCount("proxima") > 0 ? "warn" : "ok"} />
      <KpiTile label="Vencidas" value={overdue} intent={overdue > 0 ? "fail" : "ok"} />
      <KpiTile label="Sem histórico de preventiva" value={semHistorico} intent="neutral" />
    </section>

    <Card className="mt-6">
      <CardHeader><CardTitle className="flex items-center gap-2"><Gauge className="size-5" aria-hidden="true" />Situação das revisões da frota</CardTitle><CardDescription>Onde cada ativo está no ciclo do plano, da última revisão até a próxima. Vale a pior situação entre o KM e o tempo. Ativo sem preventiva concluída fica separado, em Sem histórico de preventiva.</CardDescription></CardHeader>
      <CardContent>
        <div className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5" aria-label="Filtro rápido da situação das revisões">
          {statusOptions.map((option) => {
            const count = option.value === "todos" ? ruler.length : statusCount(option.value);
            return <Button key={option.value} type="button" variant={statusFilter === option.value ? "default" : "outline"} className="justify-between" onClick={() => setStatusFilter(option.value)}>{option.label}<Badge variant={statusFilter === option.value ? "outline" : "secondary"}>{count}</Badge></Button>;
          })}
        </div>
        <div className="mb-5 max-w-sm"><Label htmlFor="preventive-status-filter">Filtrar ativos por situação</Label><Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as StatusFilter)}><SelectTrigger id="preventive-status-filter" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent>{statusOptions.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent></Select></div>
        {filteredRuler.length === 0 ? <EmptyState icon={CheckCircle2} title="Nenhum ativo nesta situação" description={ruler.length === 0 ? "Nenhum ativo está ligado a um plano de preventiva ainda. Cadastre um plano para começar." : "Escolha outra situação para ver os demais ativos."} action={statusFilter !== "todos" ? <Button onClick={() => setStatusFilter("todos")}>Ver todos</Button> : undefined} /> : <Table><TableHeader><TableRow><TableHead>Placa</TableHead><TableHead>Frota</TableHead><TableHead>Filial</TableHead><TableHead>Plano</TableHead><TableHead>KM atual</TableHead><TableHead>Última KM</TableHead><TableHead>Próxima KM</TableHead><TableHead>KM faltante</TableHead><TableHead>Última data</TableHead><TableHead>Data da próxima</TableHead><TableHead>Dias restantes</TableHead><TableHead>Etapa da sequência</TableHead><TableHead>Situação</TableHead></TableRow></TableHeader><TableBody>{filteredRuler.map((row) => <TableRow key={row.vehicle_id}><TableCell className="font-mono font-semibold">{row.vehicle_plate}</TableCell><TableCell className="font-mono">{row.fleet_number}</TableCell><TableCell>{row.unit_name}</TableCell><TableCell className="min-w-48">{row.plan_name}</TableCell><TableCell className="font-mono tabular-nums">{numberFormat.format(row.current_km)} km</TableCell><TableCell className="font-mono tabular-nums">{row.last_service_km === null ? "—" : `${numberFormat.format(row.last_service_km)} km`}</TableCell><TableCell className="font-mono tabular-nums">{row.next_service_km === null ? "—" : `${numberFormat.format(row.next_service_km)} km`}</TableCell><TableCell>{row.remaining_km === null ? <span className="font-mono text-xs">—</span> : <div className="min-w-40"><span className={`font-mono text-xs tabular-nums ${row.remaining_km < 0 ? "text-status-fail" : ""}`}>{row.remaining_km < 0 ? `${numberFormat.format(Math.abs(row.remaining_km))} km vencidos` : `${numberFormat.format(row.remaining_km)} km faltantes`}</span><Progress className="mt-2" value={cycleProgress(row)} aria-label={`Andamento do ciclo de preventiva de ${row.vehicle_plate}: ${Math.round(cycleProgress(row))}%`} /></div>}</TableCell><TableCell className="font-mono tabular-nums">{formatIsoDate(row.last_service_date)}</TableCell><TableCell className="font-mono tabular-nums">{formatIsoDate(row.next_service_date)}</TableCell><TableCell className={`font-mono text-xs tabular-nums ${row.remaining_days !== null && row.remaining_days < 0 ? "text-status-fail" : ""}`}>{row.remaining_days === null ? "—" : row.remaining_days < 0 ? `${plural(Math.abs(row.remaining_days), "dia")} vencidos` : plural(row.remaining_days, "dia")}</TableCell><TableCell className="min-w-52">{row.next_step_label || "—"}</TableCell><TableCell className="min-w-44"><Badge variant={row.status === "vencida" ? "destructive" : row.status === "proxima" ? "outline" : "secondary"}>{statusLabels[row.status]}</Badge>{row.status === "sem_historico" ? <p className="mt-1 text-xs text-muted-foreground">Registre a última preventiva deste ativo (O.S. de preventiva concluída, com o KM) para começar a contar.</p> : row.decided_by ? <p className="mt-1 text-xs text-muted-foreground">{preventiveDecisionLabel(row.decided_by)}</p> : null}</TableCell></TableRow>)}</TableBody></Table>}
      </CardContent>
    </Card>

    <section className="mt-6" aria-labelledby="preventive-calculators-title">
      <div className="mb-4"><h2 id="preventive-calculators-title" className="flex items-center gap-2 text-lg font-semibold"><Calculator className="size-5" aria-hidden="true" />Calculadores de preventiva</h2><p className="mt-1 text-sm text-muted-foreground">Calculam quando cada ativo precisa de revisão, pelo KM, pelo tempo ou pelos dois, e abrem a O.S. dos ativos vencidos quando você manda executar.</p>
        <div className="mt-3 rounded-lg border p-4 text-sm" aria-label="Fórmulas do cálculo">
          <p className="font-medium">Como o cálculo é feito</p>
          <ul className="mt-2 space-y-1 font-mono text-xs">
            <li>Próxima KM = Última KM + Intervalo de KM</li>
            <li>KM Faltante = Próxima KM − KM Atual</li>
            <li>Data da próxima preventiva = Última data da preventiva + Intervalo em dias</li>
          </ul>
          <p className="mt-3 text-muted-foreground">A última KM e a última data vêm da última O.S. de preventiva concluída do ativo. O ativo fica na pior situação entre KM e tempo, e a tabela acima mostra qual dos dois decidiu. O aviso de Perto de vencer, no tempo, é a mesma parte do ciclo que o aviso em KM representa. Ativo sem preventiva concluída não entra no cálculo.</p>
        </div></div>
      {calculators.length === 0 ? <Card><CardContent><EmptyState icon={Calculator} title="Nenhum calculador configurado" description="Ligue um calculador a um plano para avaliar a frota automaticamente." /></CardContent></Card> : <div className="grid items-stretch gap-4 xl:grid-cols-2">{calculators.map((calculator) => <Card key={calculator.id}>
        <CardHeader><div className="flex items-start justify-between gap-3"><div><CardTitle>{calculator.name}</CardTitle><CardDescription className="mt-1">{calculator.plan_name}</CardDescription></div><Badge variant={calculator.enabled ? "secondary" : "outline"}>{calculator.enabled ? "Ativa" : "Inativa"}</Badge></div></CardHeader>
        <CardContent>
          <dl className="grid gap-4 text-sm sm:grid-cols-2"><div><dt className="text-muted-foreground">Calcula por</dt><dd className="mt-1 font-medium">{planById.has(calculator.plan_id) ? preventiveBasisLabel(planById.get(calculator.plan_id)?.interval_km ?? 0, planById.get(calculator.plan_id)?.interval_days ?? 0) : "—"}</dd></div><div><dt className="text-muted-foreground">Última execução</dt><dd className="mt-1 inline-flex items-center gap-1 font-medium"><Clock3 className="size-4" aria-hidden="true" /><time dateTime={calculator.last_run_at}>{formatDateTime(calculator.last_run_at)}</time></dd></div><div><dt className="text-muted-foreground">Ativos avaliados</dt><dd className="mt-1 font-mono text-lg font-semibold tabular-nums">{calculator.evaluated_vehicles}</dd></div><div><dt className="text-muted-foreground">O.S. abertas por este calculador</dt><dd className="mt-1 font-mono text-lg font-semibold tabular-nums">{calculator.triggered_count}</dd></div></dl>
          <div className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">{calculator.auto_open_os ? <Wrench className="size-4" aria-hidden="true" /> : <CalendarClock className="size-4" aria-hidden="true" />}{calculator.auto_open_os ? "Abre a O.S. automaticamente" : "Só avalia, não abre O.S."}</div>
          <Button className="mt-5 w-full" disabled={!calculator.enabled || executeCalculator.isPending} onClick={() => { if (calculator.auto_open_os) setPendingRun(calculator); else executeCalculator.mutate(calculator.id); }}><Play aria-hidden="true" />{executeCalculator.isPending && executeCalculator.variables === calculator.id ? "Executando..." : "Executar agora"}</Button>
        </CardContent>
      </Card>)}</div>}
    </section>

    <section className="mt-6" aria-labelledby="preventive-plans-title">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><h2 id="preventive-plans-title" className="flex items-center gap-2 text-lg font-semibold"><ListChecks className="size-5" aria-hidden="true" />Planos de preventiva</h2><p className="mt-1 text-sm text-muted-foreground">Intervalo em KM e em Dias, aviso antecipado e as etapas do ciclo de revisões, como você cadastrou.</p></div><Button variant="outline" onClick={() => setDialogOpen(true)}><Plus aria-hidden="true" />Novo plano</Button></div>
      {plans.length === 0 ? <Card><CardContent><EmptyState icon={Truck} title="Nenhum plano de revisão cadastrado" description="Cadastre o primeiro plano e as etapas dele para acompanhar a frota." action={<Button onClick={() => setDialogOpen(true)}><Plus aria-hidden="true" />Novo plano</Button>} /></CardContent></Card> : <div className="space-y-4">{plans.map((plan) => <Card key={plan.id}>
        <CardHeader><div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between"><div><CardTitle>{plan.name}</CardTitle><CardDescription className="mt-1">{vehicleKindLabels[plan.vehicle_kind]} · {plan.brand_model}</CardDescription></div><div className="flex flex-wrap gap-2"><Badge variant={plan.enabled ? "secondary" : "outline"}>{plan.enabled ? "Plano ativo" : "Plano inativo"}</Badge><Badge variant="outline">{plural(plan.active_vehicles, "ativo", "ativos")}</Badge></div></div></CardHeader>
        <CardContent>
          <dl className="grid gap-3 rounded-lg border p-4 text-sm sm:grid-cols-2 xl:grid-cols-3"><div><dt className="text-muted-foreground">Intervalo em KM</dt><dd className="mt-1 font-mono font-medium tabular-nums">{plan.interval_km > 0 ? `${numberFormat.format(plan.interval_km)} KM` : "Não usa"}</dd></div><div><dt className="text-muted-foreground">Intervalo em Dias</dt><dd className="mt-1 font-mono font-medium tabular-nums">{plan.interval_days > 0 ? plural(plan.interval_days, "dia") : "Não usa"}</dd></div><div><dt className="text-muted-foreground">Aviso antecipado</dt><dd className="mt-1 font-mono font-medium tabular-nums">{plan.warning_km > 0 ? `${numberFormat.format(plan.warning_km)} KM` : "Sem aviso"}</dd></div></dl>
          <div className="mt-4 grid gap-3 lg:grid-cols-2">{[...plan.sequence_steps].sort((a, b) => a.order - b.order).map((step) => <article key={step.order} className="rounded-lg border p-4"><div className="flex items-start justify-between gap-3"><Badge variant="secondary">Etapa {step.order}{plan.interval_km > 0 ? ` · ${numberFormat.format(plan.interval_km * step.multiplier)} KM` : ""}</Badge><span className="text-xs text-muted-foreground">{step.multiplier}× intervalo</span></div><h3 className="mt-3 text-sm font-semibold leading-5">{step.label}</h3>{step.checklist_template_name ? <p className="mt-2 text-sm text-muted-foreground">{step.checklist_template_name}</p> : null}{step.items_count > 0 ? <p className="mt-2 inline-flex items-center gap-1 text-xs text-muted-foreground"><ListChecks className="size-3.5" aria-hidden="true" />{plural(step.items_count, "item", "itens")} informados para o checklist</p> : null}</article>)}</div>
        </CardContent>
      </Card>)}</div>}
    </section>

    {executeCalculator.error ? <Alert variant="destructive" className="mt-6"><AlertTriangle aria-hidden="true" /><AlertTitle>Calculador não executado</AlertTitle><AlertDescription>{friendlyError(executeCalculator.error)}</AlertDescription></Alert> : null}

    <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader><DialogTitle>Novo plano de preventiva</DialogTitle><DialogDescription>Informe o intervalo em KM, em Dias ou nos dois. Depois descreva as etapas de revisão, na ordem em que acontecem.</DialogDescription></DialogHeader>
        <form onSubmit={submitPlan}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2"><Label htmlFor="plan-name">Nome do plano</Label><Input id="plan-name" required className="mt-2" value={planForm.name} onChange={(event) => setPlanForm((current) => ({ ...current, name: event.target.value }))} placeholder="Ex.: Plano Ouro Cavalos Mecânicos" /></div>
            <div><Label htmlFor="plan-kind">Tipo de ativo</Label><Select value={planForm.vehicle_kind} onValueChange={(value) => setPlanForm((current) => ({ ...current, vehicle_kind: value as PreventivePlan["vehicle_kind"] }))}><SelectTrigger id="plan-kind" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="tractor">Cavalo mecânico</SelectItem><SelectItem value="trailer">Carreta / implemento</SelectItem><SelectItem value="light">Veículo leve</SelectItem></SelectContent></Select></div>
            <div><Label htmlFor="plan-brand-model">Marcas e modelos</Label><Input id="plan-brand-model" required className="mt-2" value={planForm.brand_model} onChange={(event) => setPlanForm((current) => ({ ...current, brand_model: event.target.value }))} placeholder="Ex.: Volvo FH / Scania R" /></div>
            <div><Label htmlFor="plan-interval-km">Intervalo em KM</Label><Input id="plan-interval-km" type="number" inputMode="numeric" min={1} className="mt-2" value={planForm.interval_km} onChange={(event) => setPlanForm((current) => ({ ...current, interval_km: event.target.value }))} placeholder="Distância entre duas preventivas, em KM" /></div>
            <div><Label htmlFor="plan-interval-days">Intervalo em Dias</Label><Input id="plan-interval-days" type="number" inputMode="numeric" min={1} className="mt-2" value={planForm.interval_days} onChange={(event) => setPlanForm((current) => ({ ...current, interval_days: event.target.value }))} placeholder="Tempo entre duas preventivas, em dias" /></div>
            <div className="sm:col-span-2"><Label htmlFor="plan-warning-km">Aviso antecipado (KM)</Label><Input id="plan-warning-km" type="number" inputMode="numeric" min={0} className="mt-2" value={planForm.warning_km} onChange={(event) => setPlanForm((current) => ({ ...current, warning_km: event.target.value }))} placeholder="Quantos KM antes do vencimento o ativo passa a Perto de vencer" /><p className="mt-1 text-xs text-muted-foreground">Preencha ao menos um intervalo. Com os dois, vale a pior situação. Deixe o aviso em branco para o ativo ir direto de Em dia para Vencida.</p></div>
            <div className="flex items-center gap-2 sm:col-span-2"><input id="plan-enabled" type="checkbox" className="size-4" checked={planForm.enabled} onChange={(event) => setPlanForm((current) => ({ ...current, enabled: event.target.checked }))} /><Label htmlFor="plan-enabled">Plano ativo (só planos ativos entram no cálculo)</Label></div>
          </div>

          <div className="my-5 flex items-center justify-between gap-3 border-t pt-5"><div><h3 className="font-medium">Etapas da sequência</h3><p className="mt-1 text-sm text-muted-foreground">Cada etapa tem um multiplicador sobre o intervalo em KM (1 = a cada intervalo, 2 = a cada dois intervalos). Ainda não há etapas: descreva a primeira.</p></div><Button type="button" variant="outline" size="sm" onClick={addStep}><Plus aria-hidden="true" />Adicionar etapa</Button></div>
          <div className="space-y-4">{planForm.sequence_steps.map((step, index) => <fieldset key={step.order} className="rounded-lg border p-4"><legend className="px-1 text-sm font-medium">Etapa {index + 1}{formKm > 0 && toNumber(step.multiplier) > 0 ? ` · ${numberFormat.format(formKm * toNumber(step.multiplier))} KM` : ""}</legend><div className="grid gap-3 sm:grid-cols-2"><div className="sm:col-span-2"><Label htmlFor={`step-label-${step.order}`}>Descrição da etapa</Label><Input id={`step-label-${step.order}`} required className="mt-2" value={step.label} onChange={(event) => updateStep(step.order, { label: event.target.value })} placeholder="O que é feito nesta etapa da revisão" /></div><div><Label htmlFor={`step-checklist-${step.order}`}>Nome do checklist (opcional)</Label><Input id={`step-checklist-${step.order}`} className="mt-2" value={step.checklist_template_name} onChange={(event) => updateStep(step.order, { checklist_template_name: event.target.value })} placeholder="Nome do formulário usado, se houver" /></div><div><Label htmlFor={`step-multiplier-${step.order}`}>Multiplicador do intervalo</Label><Input id={`step-multiplier-${step.order}`} required type="number" min={0.01} step="0.01" className="mt-2" value={step.multiplier} onChange={(event) => updateStep(step.order, { multiplier: event.target.value })} placeholder="Ex.: 1 para cada intervalo" /></div><div><Label htmlFor={`step-items-${step.order}`}>Quantidade de itens (opcional)</Label><Input id={`step-items-${step.order}`} type="number" inputMode="numeric" min={0} className="mt-2" value={step.items_count} onChange={(event) => updateStep(step.order, { items_count: event.target.value })} placeholder="Quantos itens o checklist tem" /></div><div className="flex items-end justify-end"><Button type="button" variant="ghost" size="sm" disabled={planForm.sequence_steps.length === 1} onClick={() => setPlanForm((current) => ({ ...current, sequence_steps: current.sequence_steps.filter((item) => item.order !== step.order) }))}><Trash2 aria-hidden="true" />Remover etapa</Button></div></div></fieldset>)}</div>

          {createPlan.error ? <Alert variant="destructive" className="mt-4"><AlertTriangle aria-hidden="true" /><AlertTitle>Não foi possível cadastrar o plano</AlertTitle><AlertDescription>{friendlyError(createPlan.error)}</AlertDescription></Alert> : null}
          <DialogFooter className="mt-6"><Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancelar</Button><Button type="submit" disabled={!planValid || createPlan.isPending}><CheckCircle2 aria-hidden="true" />{createPlan.isPending ? "Salvando plano..." : "Cadastrar plano"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    {pendingRun ? <ConfirmDialog open onOpenChange={(open) => { if (!open) setPendingRun(null); }} title={`Executar o calculador ${pendingRun.name} agora?`} description="Ele vai avaliar a frota e abrir Ordens de Serviço (O.S.) de verdade para os ativos que precisam de revisão." confirmLabel="Executar agora" tone="default" pending={executeCalculator.isPending} onConfirm={() => executeCalculator.mutate(pendingRun.id, { onSettled: () => setPendingRun(null) })} /> : null}
  </div>;
}
