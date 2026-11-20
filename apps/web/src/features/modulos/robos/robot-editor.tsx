/** Editor de robô em passos: 1 nome e gatilho, 2 condições, 3 ações, 4 resumo e salvar. */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Button, Input, Label } from "ui";
import { robotErrorText, robotsApi, type Robot, type RobotCatalog, type RobotConfig } from "../../../lib/ops/robots-api";
import { notify } from "../../shared/notify";
import { CheckGroup, Section, SelectField, TextField, TokenTextField, type Option } from "./robot-fields";
import {
  ACTION_LABELS, ACTION_STEP_VALUES, ACTION_TYPES, allowedConditionTypes, answerChoices, bool, buildNodes, CONDITION_LABELS, defaultConfig, type DraftNode, formsForTrigger, moveItem, daysFromText, NC_SEVERITIES, normalizePreventiveStatuses, num, nums, OPERATOR_LABELS, OS_FIELDS, preventiveStatusOptions, type RobotDraft, SERVICE_ORDER_EVENTS, stepErrors, STOCK_LEVELS, str, strs, summarizeDraft, summaryLines, TRIGGER_LABELS, TRIGGER_TYPES, UPDATE_SOURCES, validateDraft, WEEKDAY_NAMES, withCurrentOption,
} from "./robots-logic";

const STEP_TITLES = ["Nome e gatilho", "Condições", "Ações", "Resumo"] as const;
const toOptions = (map: Record<string, string>): Option[] => Object.entries(map).map(([value, label]) => ({ value, label }));

interface Props {
  initial: RobotDraft;
  robot?: Robot;
  catalog: RobotCatalog;
  onCancel(): void;
  onSaved(robot: Robot): void;
}

export function RobotEditor({ initial, robot, catalog, onCancel, onSaved }: Props) {
  const [draft, setDraft] = useState<RobotDraft>(initial);
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [showErrors, setShowErrors] = useState(false);
  const [serverError, setServerError] = useState("");

  const save = useMutation({
    mutationFn: () => {
      const payload = { name: draft.name.trim(), description: draft.description.trim(), nodes: buildNodes(draft) };
      return robot ? robotsApi.update(robot.id, payload) : robotsApi.create({ ...payload, enabled: false });
    },
    onSuccess: (saved) => {
      notify.success(robot ? `Robô ${saved.name} salvo.` : `Robô ${saved.name} criado. Ele começa desligado: ligue quando quiser.`);
      onSaved(saved);
    },
    onError: (error) => setServerError(robotErrorText(error, "Não foi possível salvar o robô.")),
  });

  const currentErrors = step === 4 ? validateDraft(draft, catalog) : stepErrors(draft, step, catalog);
  const next = () => {
    if (currentErrors.length > 0) { setShowErrors(true); return; }
    setShowErrors(false);
    setStep((s) => (s < 4 ? ((s + 1) as 1 | 2 | 3 | 4) : s));
  };
  const back = () => { setShowErrors(false); setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4) : s)); };
  const submit = () => {
    const errors = validateDraft(draft, catalog);
    if (errors.length > 0) { setShowErrors(true); return; }
    setServerError("");
    save.mutate();
  };

  const setTrigger = (type: string) => setDraft((d) => {
    const allowed = allowedConditionTypes(type);
    return { ...d, trigger: { type, config: defaultConfig("trigger", type) }, conditions: d.conditions.filter((c) => allowed.includes(c.type)) };
  });
  const patchTrigger = (patch: RobotConfig) => setDraft((d) => ({ ...d, trigger: { ...d.trigger, config: { ...d.trigger.config, ...patch } } }));

  const setConditions = (conditions: DraftNode[]) => setDraft((d) => ({
    ...d, conditions, actions: conditions.length === 0 ? d.actions.map((a) => ({ ...a, branch: "yes" as const })) : d.actions,
  }));
  const setActions = (actions: DraftNode[]) => setDraft((d) => ({ ...d, actions }));

  return (
    <div className="space-y-5">
      <nav aria-label="Passos do robô">
        <ol className="flex flex-wrap gap-2 text-sm">
          {STEP_TITLES.map((title, i) => (
            <li key={title} aria-current={step === i + 1 ? "step" : undefined}
              className={`rounded-full border px-3 py-1 ${step === i + 1 ? "border-primary bg-primary/10 font-semibold" : "text-muted-foreground"}`}>
              {i + 1}. {title}
            </li>
          ))}
        </ol>
      </nav>

      {step === 1 ? (
        <div className="space-y-4">
          <TextField label="Nome do robô" value={draft.name} onChange={(name) => setDraft((d) => ({ ...d, name }))} placeholder="Ex.: Avisar o gestor quando o freio reprovar" />
          <TextField label="Descrição (opcional)" value={draft.description} onChange={(description) => setDraft((d) => ({ ...d, description }))} placeholder="O que este robô faz, em uma frase" />
          <Section title="Gatilho: quando o robô começa">
            <SelectField label="Gatilho" value={draft.trigger.type} onChange={setTrigger} placeholder="Escolha o gatilho"
              options={TRIGGER_TYPES.map((value) => ({ value, label: TRIGGER_LABELS[value] ?? value }))} />
            <TriggerFields trigger={draft.trigger} patch={patchTrigger} catalog={catalog} />
          </Section>
        </div>
      ) : null}

      {step === 2 ? (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Condições são opcionais. Quando houver, todas precisam valer para o robô seguir o caminho Sim; se alguma não valer, ele segue o caminho Não (se você criar um).
          </p>
          {draft.conditions.map((condition, index) => (
            <Section key={index} title={`Condição ${index + 1}`}>
              <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-56 flex-1">
                  <SelectField label="Tipo da condição" value={condition.type}
                    onChange={(type) => setConditions(draft.conditions.map((c, i) => (i === index ? { type, config: defaultConfig("condition", type) } : c)))}
                    options={allowedConditionTypes(draft.trigger.type).map((value) => ({ value, label: CONDITION_LABELS[value] ?? value }))} />
                </div>
                <Button type="button" variant="outline" size="sm" onClick={() => setConditions(draft.conditions.filter((_, i) => i !== index))}>
                  <Trash2 className="size-4" aria-hidden="true" /> Remover condição {index + 1}
                </Button>
              </div>
              <ConditionFields condition={condition} trigger={draft.trigger} catalog={catalog}
                patch={(patch) => setConditions(draft.conditions.map((c, i) => (i === index ? { ...c, config: { ...c.config, ...patch } } : c)))} />
            </Section>
          ))}
          {draft.conditions.length === 0 ? <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">Nenhuma condição: o robô age sempre que o gatilho acontecer.</p> : null}
          <Button type="button" variant="outline" disabled={draft.conditions.length >= catalog.limits.max_conditions}
            onClick={() => {
              const type = allowedConditionTypes(draft.trigger.type)[0] ?? "unit";
              setConditions([...draft.conditions, { type, config: defaultConfig("condition", type) }]);
            }}>
            <Plus className="size-4" aria-hidden="true" /> Adicionar condição
          </Button>
          {draft.conditions.length >= catalog.limits.max_conditions ? <p className="text-xs text-muted-foreground">Limite de {catalog.limits.max_conditions} condições.</p> : null}
        </div>
      ) : null}

      {step === 3 ? (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">As ações rodam na ordem da lista.{draft.conditions.length > 0 ? " Escolha o caminho de cada uma: Sim (as condições valeram) ou Não (alguma não valeu)." : ""}</p>
          {draft.actions.map((action, index) => (
            <Section key={index} title={`Ação ${index + 1}`}>
              <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-56 flex-1">
                  <SelectField label="Tipo da ação" value={action.type}
                    onChange={(type) => setActions(draft.actions.map((a, i) => (i === index ? { ...a, type, config: defaultConfig("action", type) } : a)))}
                    options={ACTION_TYPES.map((value) => ({ value, label: ACTION_LABELS[value] ?? value }))} />
                </div>
                {draft.conditions.length > 0 ? (
                  <div className="w-32">
                    <SelectField label="Caminho" value={action.branch ?? "yes"}
                      onChange={(branch) => setActions(draft.actions.map((a, i) => (i === index ? { ...a, branch: branch === "no" ? "no" : "yes" } : a)))}
                      options={[{ value: "yes", label: "Sim" }, { value: "no", label: "Não" }]} />
                  </div>
                ) : null}
                <Button type="button" variant="outline" size="sm" disabled={index === 0} aria-label={`Subir a ação ${index + 1}`} onClick={() => setActions(moveItem(draft.actions, index, -1))}><ArrowUp className="size-4" aria-hidden="true" /></Button>
                <Button type="button" variant="outline" size="sm" disabled={index === draft.actions.length - 1} aria-label={`Descer a ação ${index + 1}`} onClick={() => setActions(moveItem(draft.actions, index, 1))}><ArrowDown className="size-4" aria-hidden="true" /></Button>
                <Button type="button" variant="outline" size="sm" onClick={() => setActions(draft.actions.filter((_, i) => i !== index))}><Trash2 className="size-4" aria-hidden="true" /> Remover ação {index + 1}</Button>
              </div>
              <ActionFields action={action} trigger={draft.trigger} catalog={catalog}
                patch={(patch) => setActions(draft.actions.map((a, i) => (i === index ? { ...a, config: { ...a.config, ...patch } } : a)))} />
            </Section>
          ))}
          {draft.actions.length === 0 ? <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">Nenhuma ação ainda. Acrescente ao menos uma.</p> : null}
          <Button type="button" variant="outline" disabled={draft.actions.length >= catalog.limits.max_actions}
            onClick={() => setActions([...draft.actions, { type: "send_notification", config: defaultConfig("action", "send_notification"), branch: "yes" }])}>
            <Plus className="size-4" aria-hidden="true" /> Adicionar ação
          </Button>
          {draft.actions.length >= catalog.limits.max_actions ? <p className="text-xs text-muted-foreground">Limite de {catalog.limits.max_actions} ações.</p> : null}
        </div>
      ) : null}

      {step === 4 ? (
        <div className="space-y-3">
          <h3 className="text-base font-semibold">{draft.name || "Robô sem nome"}</h3>
          {draft.description ? <p className="text-sm text-muted-foreground">{draft.description}</p> : null}
          <ul className="space-y-1 rounded-lg border bg-muted/30 p-4 text-sm">
            {summaryLines(summarizeDraft(draft, catalog)).map((line, i) => <li key={i}>{line}.</li>)}
          </ul>
          {!robot ? <p className="text-xs text-muted-foreground">O robô novo é criado desligado. Ligue-o na lista quando estiver pronto.</p> : null}
        </div>
      ) : null}

      {showErrors && currentErrors.length > 0 ? (
        <div role="alert" className="rounded-md border border-destructive/50 bg-destructive/5 p-3 text-sm text-destructive">
          <p className="font-medium">Falta preencher:</p>
          <ul className="list-disc pl-5">{currentErrors.map((e) => <li key={e}>{e}</li>)}</ul>
        </div>
      ) : null}
      {serverError ? <div role="alert" className="rounded-md border border-destructive/50 bg-destructive/5 p-3 text-sm text-destructive">{serverError}</div> : null}

      <div className="flex flex-wrap justify-between gap-2 border-t pt-4">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={save.isPending}>Cancelar</Button>
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={back} disabled={step === 1 || save.isPending}>Voltar</Button>
          {step < 4 ? <Button type="button" onClick={next}>Próximo</Button>
            : <Button type="button" onClick={submit} disabled={save.isPending}>{save.isPending ? "Salvando..." : "Salvar robô"}</Button>}
        </div>
      </div>
    </div>
  );
}

/* ---------------- gatilho ---------------- */
function TriggerFields({ trigger, patch, catalog }: { trigger: RobotDraft["trigger"]; patch(p: RobotConfig): void; catalog: RobotCatalog }) {
  const c = trigger.config;
  switch (trigger.type) {
    case "checklist_submitted":
      return <CheckGroup legend="Formulários (nenhum marcado = qualquer formulário)" options={catalog.forms.map((f) => ({ value: f.id, label: f.name }))}
        selected={strs(c, "template_ids")} onChange={(template_ids) => patch({ template_ids })} empty="Nenhum formulário cadastrado." />;
    case "service_order":
      return <>
        <SelectField label="O que acontece com a O.S." value={str(c, "event")}
          onChange={(event) => patch(event === "step_changed" ? { event } : { event, step: "", stage_id: "" })} options={toOptions(SERVICE_ORDER_EVENTS)} />
        {str(c, "event") === "step_changed" ? <>
          <SelectField label="Mudou para a etapa do quadro (opcional)" value={str(c, "stage_id")} onChange={(stage_id) => patch({ stage_id, step: "" })}
            placeholder="Qualquer etapa" options={catalog.stages.map((s) => ({ value: s.id, label: s.name }))} />
          {str(c, "step") && !str(c, "stage_id") ? (
            <SelectField label="Situação escolhida antes (robô antigo)" value={str(c, "step")} onChange={(step) => patch({ step, stage_id: "" })}
              placeholder="Qualquer situação" options={catalog.steps} />
          ) : null}
        </> : null}
      </>;
    case "schedule":
      return <>
        <TextField label="Horário" type="time" value={str(c, "time")} onChange={(time) => patch({ time })} />
        <CheckGroup legend="Dias da semana (nenhum marcado = todos os dias)" options={WEEKDAY_NAMES.map((label, i) => ({ value: String(i), label }))}
          selected={nums(c, "weekdays").map(String)} onChange={(next) => patch({ weekdays: next.map(Number).sort() })} />
      </>;
    case "preventive_plan":
      return <>
        <CheckGroup legend="Situação do plano" options={preventiveStatusOptions(catalog)} selected={normalizePreventiveStatuses(strs(c, "statuses"))} onChange={(statuses) => patch({ statuses })} />
        <CheckGroup legend="Planos (nenhum marcado = qualquer plano)" options={catalog.preventive_plans.map((p) => ({ value: p.id, label: p.name }))}
          selected={strs(c, "plan_ids")} onChange={(plan_ids) => patch({ plan_ids })} empty="Nenhum plano cadastrado." />
      </>;
    case "stock_movement":
      return <SelectField label="Nível do estoque" value={str(c, "level")} onChange={(level) => patch({ level })} options={toOptions(STOCK_LEVELS)} />;
    case "nonconformity":
      return <SelectField label="Gravidade" value={str(c, "severity")} onChange={(severity) => patch({ severity })} options={toOptions(NC_SEVERITIES)} />;
    default:
      return <p className="text-xs text-muted-foreground">Escolha o gatilho para ver as opções.</p>;
  }
}

/* ---------------- condição ---------------- */
function OpValue({ c, patch, catalog, valueOptions, valueChoices }: { c: RobotConfig; patch(p: RobotConfig): void; catalog: RobotCatalog; valueOptions?: string[]; valueChoices?: Option[] }) {
  const ops = catalog.operators.length > 0 ? catalog.operators : toOptions(OPERATOR_LABELS);
  const needsValue = str(c, "op") !== "empty" && str(c, "op") !== "not_empty";
  const choices: Option[] = valueChoices ?? (valueOptions ?? []).map((v) => ({ value: v, label: v }));
  return <div className="grid gap-3 sm:grid-cols-2">
    <SelectField label="Comparação" value={str(c, "op")} onChange={(op) => patch({ op })} options={ops} />
    {needsValue ? (choices.length > 0
      ? <SelectField label="Valor" value={str(c, "value")} onChange={(value) => patch({ value })} placeholder="Escolha" options={choices} />
      : <TextField label="Valor" value={str(c, "value")} onChange={(value) => patch({ value })} />) : null}
  </div>;
}

function ConditionFields({ condition, trigger, catalog, patch }: { condition: DraftNode; trigger: RobotDraft["trigger"]; catalog: RobotCatalog; patch(p: RobotConfig): void }) {
  const c = condition.config;
  switch (condition.type) {
    case "checklist_answer": {
      const forms = formsForTrigger(trigger, catalog);
      const form = forms.find((f) => f.id === str(c, "template_id"));
      return <>
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label="Formulário" value={str(c, "template_id")} onChange={(template_id) => patch({ template_id, question_code: "" })} placeholder="Escolha o formulário" options={forms.map((f) => ({ value: f.id, label: f.name }))} />
          <SelectField label="Questão" value={str(c, "question_code")} onChange={(question_code) => patch({ question_code, value: "" })} placeholder="Escolha a questão" options={(form?.questions ?? []).map((q) => ({ value: q.code, label: q.label }))} disabled={!form} />
        </div>
        <OpValue c={c} patch={patch} catalog={catalog} valueChoices={answerChoices(form?.questions.find((q) => q.code === str(c, "question_code"))?.type)} />
      </>;
    }
    case "asset_field": {
      const field = catalog.custom_fields.find((f) => f.code === str(c, "field_code"));
      return <>
        <SelectField label="Campo personalizado" value={str(c, "field_code")} onChange={(field_code) => patch({ field_code, value: "" })} placeholder="Escolha o campo" options={catalog.custom_fields.map((f) => ({ value: f.code, label: f.label }))} />
        <OpValue c={c} patch={patch} catalog={catalog} valueOptions={field?.options} />
      </>;
    }
    case "os_field": {
      const field = str(c, "field");
      const options: Option[] = field === "kind" ? catalog.os_kinds : field === "criticality" ? catalog.criticalities : catalog.os_categories.map((v) => ({ value: v, label: v }));
      return <>
        <SelectField label="O que conferir" value={field} onChange={(f) => patch({ field: f, values: [] })} options={toOptions(OS_FIELDS)} />
        <CheckGroup legend="Vale se for um destes" options={options} selected={strs(c, "values")} onChange={(values) => patch({ values })} />
      </>;
    }
    case "unit":
      return <CheckGroup legend="Filiais" options={catalog.units.map((u) => ({ value: u.id, label: u.name }))} selected={strs(c, "unit_ids")} onChange={(unit_ids) => patch({ unit_ids })} empty="Nenhuma filial cadastrada." />;
    case "overdue_os":
      return <MinCount value={num(c, "min_count")} onChange={(min_count) => patch({ min_count })} />;
    default: return null;
  }
}

function MinCount({ value, onChange }: { value: number; onChange(n: number): void }) {
  return <div className="max-w-56 space-y-1.5">
    <Label htmlFor="robot-min-count">Quantidade mínima de O.S. fora do prazo</Label>
    <Input id="robot-min-count" type="number" min={1} step={1} value={value || ""} onChange={(e) => onChange(Number(e.target.value))} />
  </div>;
}

/* ---------------- ação ---------------- */
function Recipients({ c, patch, catalog }: { c: RobotConfig; patch(p: RobotConfig): void; catalog: RobotCatalog }) {
  return <div className="grid gap-3 sm:grid-cols-2">
    <CheckGroup legend="Usuários" options={catalog.users.map((u) => ({ value: u.id, label: u.name }))} selected={strs(c, "user_ids")} onChange={(user_ids) => patch({ user_ids })} empty="Nenhum usuário disponível." />
    <CheckGroup legend="Papéis (todos que têm o papel)" options={catalog.roles} selected={strs(c, "roles")} onChange={(roles) => patch({ roles })} />
  </div>;
}

function ActionFields({ action, trigger, catalog, patch }: { action: DraftNode; trigger: RobotDraft["trigger"]; catalog: RobotCatalog; patch(p: RobotConfig): void }) {
  const c = action.config;
  const tokens = catalog.placeholders;
  const userOptions = catalog.users.map((u) => ({ value: u.id, label: u.name }));
  const actionSteps = catalog.steps.filter((s) => ACTION_STEP_VALUES.includes(s.value));
  switch (action.type) {
    case "add_card":
      return <>
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label="Etapa do card" value={str(c, "step")} onChange={(step) => patch({ step })} options={actionSteps} />
          <SelectField label="Categoria (opcional)" value={str(c, "category")} onChange={(category) => patch({ category })} placeholder="Sem categoria" options={withCurrentOption(catalog.os_categories.map((v) => ({ value: v, label: v })), str(c, "category"))} />
        </div>
        <TokenTextField label="Título do card" value={str(c, "title")} onChange={(title) => patch({ title })} tokens={tokens} />
        <TokenTextField label="Observação do agendamento (opcional)" value={str(c, "appointment")} onChange={(appointment) => patch({ appointment })} tokens={tokens} />
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label="Criticidade (opcional)" value={str(c, "criticality")} onChange={(criticality) => patch({ criticality })} placeholder="Sem criticidade" options={catalog.criticalities} />
          <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" className="size-4" checked={bool(c, "critical")} onChange={(e) => patch({ critical: e.target.checked })} /> Marcar como crítico</label>
        </div>
      </>;
    case "move_card":
      return <SelectField label="Mover para a etapa" value={str(c, "step")} onChange={(step) => patch({ step })} options={catalog.steps} />;
    case "assign_member":
      return <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label="Responsável" value={str(c, "responsible_id")} onChange={(responsible_id) => patch({ responsible_id })} placeholder="Nenhum" options={userOptions} />
        <SelectField label="Executor" value={str(c, "executor_id")} onChange={(executor_id) => patch({ executor_id })} placeholder="Nenhum" options={userOptions} />
      </div>;
    case "set_criticality":
      return <SelectField label="Criticidade" value={str(c, "criticality")} onChange={(criticality) => patch({ criticality })} placeholder="Escolha" options={catalog.criticalities} />;
    case "update_field": {
      const source = str(c, "source");
      const forms = formsForTrigger(trigger, catalog);
      const questions = forms.flatMap((f) => f.questions.map((q) => ({ value: q.code, label: forms.length > 1 ? `${q.label} (${f.name})` : q.label })));
      return <>
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label="Campo a atualizar" value={str(c, "field_code")} onChange={(field_code) => patch({ field_code })} placeholder="Escolha o campo" options={catalog.custom_fields.map((f) => ({ value: f.code, label: f.label }))} />
          <SelectField label="De onde vem o valor" value={source} onChange={(s) => patch({ source: s })} options={toOptions(UPDATE_SOURCES)} />
        </div>
        {source === "fixed" ? <TextField label="Valor" value={str(c, "value")} onChange={(value) => patch({ value })} /> : null}
        {source === "checklist_answer" ? <SelectField label="Questão do checklist" value={str(c, "question_code")} onChange={(question_code) => patch({ question_code })} placeholder="Escolha a questão" options={questions} /> : null}
      </>;
    }
    case "send_email":
      return <>
        <Recipients c={c} patch={patch} catalog={catalog} />
        <TokenTextField label="Assunto" value={str(c, "subject")} onChange={(subject) => patch({ subject })} tokens={tokens} />
        <TokenTextField label="Mensagem" value={str(c, "body")} onChange={(body) => patch({ body })} tokens={tokens} multiline />
      </>;
    case "send_push":
    case "send_notification":
      return <>
        <Recipients c={c} patch={patch} catalog={catalog} />
        <TokenTextField label="Título" value={str(c, "title")} onChange={(title) => patch({ title })} tokens={tokens} />
        <TokenTextField label="Mensagem" value={str(c, "body")} onChange={(body) => patch({ body })} tokens={tokens} multiline />
      </>;
    case "add_task":
      return <>
        <TokenTextField label="Tarefa do card" value={str(c, "title")} onChange={(title) => patch({ title })} tokens={tokens} />
        <div className="max-w-56 space-y-1.5">
          <Label htmlFor="robot-task-days">Prazo da tarefa em dias (opcional, de 0 a 365)</Label>
          <Input id="robot-task-days" type="number" min={0} max={365} step={1} value={c.due_days === undefined ? "" : num(c, "due_days")}
            onChange={(e) => patch({ due_days: daysFromText(e.target.value) })} />
        </div>
        <p className="text-xs text-muted-foreground">Vale para a O.S. do gatilho ou para o card criado antes, no mesmo caminho.</p>
      </>;
    case "set_label":
      return <SelectField label="Etiqueta do card" value={str(c, "label_id")} onChange={(label_id) => patch({ label_id })} placeholder="Escolha a etiqueta"
        options={catalog.labels.map((l) => ({ value: l.id, label: l.name }))} />;
    case "set_delivery":
      return <div className="max-w-56 space-y-1.5">
        <Label htmlFor="robot-delivery-days">Entrega daqui a quantos dias (de 0 a 365)</Label>
        <Input id="robot-delivery-days" type="number" min={0} max={365} step={1} value={c.days === undefined ? "" : num(c, "days")}
          onChange={(e) => patch({ days: daysFromText(e.target.value) })} />
      </div>;
    case "stock_replenishment":
      return <p className="text-sm text-muted-foreground">Gera o pedido de reposição dos itens que chegaram ao ponto de reposição. Não precisa de mais nada.</p>;
    default: return null;
  }
}

