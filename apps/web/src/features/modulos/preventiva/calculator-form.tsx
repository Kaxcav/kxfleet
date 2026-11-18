import { useId, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Switch } from "ui";
import { preventiveApi, type AnalysisType, type Calculator, type FilterField, type FilterOp } from "../../../lib/ops/preventive-api";
import { notify } from "../../shared/notify";
import {
  ANALYSIS_FORMULAS, ANALYSIS_LABELS, buildCalculatorBody, calculatorToForm, emptyCalculatorForm, errorText, FILTER_FIELD_LABELS,
  FILTER_OP_LABELS, movePlan, validateCalculatorForm, type CalculatorForm,
} from "./logic";
import { CALCULATORS_KEY, Field, FormErrors, PLANS_KEY, selectClass } from "./shared";

function CalculatorFormBody({ calculator, onClose }: { calculator: Calculator | null; onClose(): void }) {
  const queryClient = useQueryClient();
  const id = useId();
  const [form, setForm] = useState<CalculatorForm>(() => (calculator ? calculatorToForm(calculator) : emptyCalculatorForm()));
  const [errors, setErrors] = useState<string[]>([]);
  const plans = useQuery({ queryKey: [PLANS_KEY], queryFn: preventiveApi.listPlans });
  const save = useMutation({
    mutationFn: () => {
      const body = buildCalculatorBody(form);
      return calculator ? preventiveApi.updateCalculator(calculator.id, body) : preventiveApi.createCalculator(body);
    },
    onSuccess: (saved) => {
      notify.success(calculator ? `Calculador ${saved.name} atualizado.` : `Calculador ${saved.name} criado.`);
      void queryClient.invalidateQueries({ queryKey: [CALCULATORS_KEY] });
      onClose();
    },
    onError: (error) => setErrors([errorText(error, "Não foi possível salvar o calculador.")]),
  });
  const patch = (next: Partial<CalculatorForm>) => { setForm((current) => ({ ...current, ...next })); setErrors([]); };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const found = validateCalculatorForm(form);
    setErrors(found);
    if (found.length === 0) save.mutate();
  };
  const allPlans = plans.data?.items ?? [];
  const nameOf = (planId: string) => allPlans.find((plan) => plan.id === planId)?.name ?? calculator?.plans.find((plan) => plan.id === planId)?.name ?? "Plano";
  const available = allPlans.filter((plan) => plan.enabled && !form.plan_ids.includes(plan.id));

  return (
    <form onSubmit={submit} className="space-y-5">
      <DialogHeader>
        <DialogTitle>{calculator ? "Editar Calculador de Preventiva" : "Novo Calculador de Preventiva"}</DialogTitle>
        <DialogDescription>O calculador analisa os ativos escolhidos e informa a situação da preventiva de cada um.</DialogDescription>
      </DialogHeader>

      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Nome do calculador" htmlFor={`${id}-nome`}><Input id={`${id}-nome`} value={form.name} onChange={(event) => patch({ name: event.target.value })} /></Field>
        <div className="flex items-end pb-2">
          <label className="flex items-center gap-2 text-sm"><Switch checked={form.enabled} onCheckedChange={(value) => patch({ enabled: value })} />{form.enabled ? "Cálculo ativado" : "Cálculo desativado"}</label>
        </div>
        <Field label="Selecionar horário" htmlFor={`${id}-hora`} hint="Horário de ativação da análise. Sem horário, o calculador só roda quando você mandar executar.">
          <div className="flex items-center gap-2">
            <Input id={`${id}-hora`} type="time" className="w-36" value={form.run_time} onChange={(event) => patch({ run_time: event.target.value })} />
            {form.run_time !== "" ? <Button type="button" size="sm" variant="ghost" onClick={() => patch({ run_time: "" })}>Sem horário</Button> : null}
          </div>
        </Field>
      </div>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">Escolher ativos</legend>
        {form.filters.length === 0 ? <p className="text-sm text-muted-foreground">Sem filtro: todos os ativos que têm os planos escolhidos.</p> : null}
        {form.filters.map((filter, index) => {
          const change = (next: Partial<typeof filter>) => patch({ filters: form.filters.map((other, position) => (position === index ? { ...other, ...next } : other)) });
          return (
            <div key={index} className="flex flex-wrap items-end gap-2">
              <Field label="Campo" htmlFor={`${id}-fc${index}`}>
                <select id={`${id}-fc${index}`} className={`${selectClass} w-40`} value={filter.field} onChange={(event) => change({ field: event.target.value as FilterField })}>
                  {(Object.keys(FILTER_FIELD_LABELS) as FilterField[]).map((field) => <option key={field} value={field}>{FILTER_FIELD_LABELS[field]}</option>)}
                </select>
              </Field>
              <Field label="Condição" htmlFor={`${id}-fo${index}`}>
                <select id={`${id}-fo${index}`} className={`${selectClass} w-40`} value={filter.op} onChange={(event) => change({ op: event.target.value as FilterOp })}>
                  {(Object.keys(FILTER_OP_LABELS) as FilterOp[]).map((op) => <option key={op} value={op}>{FILTER_OP_LABELS[op]}</option>)}
                </select>
              </Field>
              <Field label="Valor" htmlFor={`${id}-fv${index}`}><Input id={`${id}-fv${index}`} className="w-52" value={filter.value} onChange={(event) => change({ value: event.target.value })} /></Field>
              <Button type="button" size="sm" variant="ghost" onClick={() => patch({ filters: form.filters.filter((_, position) => position !== index) })}><Trash2 aria-hidden="true" />Remover filtro</Button>
            </div>
          );
        })}
        <Button type="button" size="sm" variant="outline" onClick={() => patch({ filters: [...form.filters, { field: "family", op: "eq", value: "" }] })}><Plus aria-hidden="true" />Adicionar filtro</Button>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">Planos aplicados (na ordem)</legend>
        {plans.isPending ? <p role="status" className="text-sm text-muted-foreground">Carregando os planos…</p> : null}
        {plans.isError ? <p role="alert" className="text-sm text-destructive">Não foi possível carregar os planos.</p> : null}
        {form.plan_ids.length > 0 ? (
          <ol className="space-y-1">
            {form.plan_ids.map((planId, index) => (
              <li key={planId} className="flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm">
                <span className="w-6 text-muted-foreground">{index + 1}.</span>
                <span className="flex-1">{nameOf(planId)}</span>
                <Button type="button" size="icon-xs" variant="ghost" aria-label={`Subir ${nameOf(planId)}`} disabled={index === 0} onClick={() => patch({ plan_ids: movePlan(form.plan_ids, index, -1) })}><ArrowUp aria-hidden="true" /></Button>
                <Button type="button" size="icon-xs" variant="ghost" aria-label={`Descer ${nameOf(planId)}`} disabled={index === form.plan_ids.length - 1} onClick={() => patch({ plan_ids: movePlan(form.plan_ids, index, 1) })}><ArrowDown aria-hidden="true" /></Button>
                <Button type="button" size="icon-xs" variant="ghost" aria-label={`Remover ${nameOf(planId)}`} onClick={() => patch({ plan_ids: form.plan_ids.filter((other) => other !== planId) })}><Trash2 aria-hidden="true" /></Button>
              </li>
            ))}
          </ol>
        ) : null}
        {plans.data && available.length > 0 ? (
          <Field label="Adicionar plano" htmlFor={`${id}-plano`}>
            <select id={`${id}-plano`} className={`${selectClass} max-w-sm`} value="" onChange={(event) => { if (event.target.value) patch({ plan_ids: [...form.plan_ids, event.target.value] }); }}>
              <option value="">Escolha um plano ativo</option>
              {available.map((plan) => <option key={plan.id} value={plan.id}>{plan.name}</option>)}
            </select>
          </Field>
        ) : null}
        {plans.data && allPlans.filter((plan) => plan.enabled).length === 0 ? <p className="text-sm text-muted-foreground">Não há planos ativos. Ative ou crie um plano na aba Planos.</p> : null}
        <label className="flex items-center gap-2 text-sm"><Switch checked={form.auto_open_orders} onCheckedChange={(value) => patch({ auto_open_orders: value })} />Abrir O.S. de preventiva para ativos vencidos</label>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">Tipo de análise</legend>
        <div role="radiogroup" aria-label="Tipo de análise" className="flex gap-2">
          {(["km", "time"] as AnalysisType[]).map((type) => (
            <Button key={type} type="button" role="radio" aria-checked={form.analysis_type === type} size="sm" variant={form.analysis_type === type ? "default" : "outline"} onClick={() => patch({ analysis_type: type })}>
              {ANALYSIS_LABELS[type]}
            </Button>
          ))}
        </div>
        <ul className="rounded-md border bg-muted/30 px-4 py-2 text-sm">
          {ANALYSIS_FORMULAS[form.analysis_type].map((formula) => <li key={formula}>{formula}</li>)}
        </ul>
      </fieldset>

      <FormErrors errors={errors} />
      <DialogFooter className="gap-2 sm:gap-2">
        <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>Cancelar</Button>
        <Button type="submit" disabled={save.isPending}>{save.isPending ? "Salvando…" : "Salvar alterações"}</Button>
      </DialogFooter>
    </form>
  );
}

export function CalculatorFormDialog({ open, calculator, onClose }: { open: boolean; calculator: Calculator | null; onClose(): void }) {
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        {open ? <CalculatorFormBody calculator={calculator} onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}
