/** Regras puras dos robôs de automação: rótulos, rascunho, validação, nós e resumo. Sem React. */
import type {
  ActivityQuery, Robot, RobotBranch, RobotCatalog, RobotConfig, RobotNode, RobotStatus,
} from "../../../lib/ops/robots-api";

export const TRIGGER_LABELS: Record<string, string> = {
  checklist_submitted: "Checklist finalizado",
  service_order: "Ordem de serviço",
  schedule: "Repetição",
  preventive_plan: "Plano de preventiva",
  stock_movement: "Movimentação de estoque",
  nonconformity: "Não conformidade aberta",
};
export const TRIGGER_TYPES = Object.keys(TRIGGER_LABELS);

export const CONDITION_LABELS: Record<string, string> = {
  checklist_answer: "Resposta de checklist",
  asset_field: "Campo personalizado do ativo",
  os_field: "Categoria, criticidade ou tipo da O.S.",
  unit: "Filial",
  overdue_os: "O.S. fora do prazo",
};

export const ACTION_LABELS: Record<string, string> = {
  add_card: "Adicionar card",
  move_card: "Mover card",
  assign_member: "Marcar membro",
  set_criticality: "Mudar criticidade",
  update_field: "Atualizar campo",
  send_email: "E-mail",
  send_push: "Push no app",
  send_notification: "Notificação interna",
  stock_replenishment: "Gerar pedido de reposição",
  add_task: "Adicionar tarefa",
  set_label: "Marcar etiqueta",
  set_delivery: "Data de entrega",
};
export const ACTION_TYPES = Object.keys(ACTION_LABELS);

export const OPERATOR_LABELS: Record<string, string> = {
  eq: "Igual a", neq: "Diferente de", contains: "Contém", not_contains: "Não contém", empty: "Está vazio",
  not_empty: "Não está vazio", gt: "Maior que", lt: "Menor que", gte: "Maior ou igual a", lte: "Menor ou igual a",
};
export const OPERATORS_WITHOUT_VALUE = ["empty", "not_empty"];

export const STATUS_LABELS: Record<RobotStatus, string> = {
  executed: "Executado", done: "Efetuada", waiting: "Esperando", attention: "Atenção", filtered: "Filtrada",
};
export const STATUS_CODES = Object.keys(STATUS_LABELS) as RobotStatus[];

export const SERVICE_ORDER_EVENTS: Record<string, string> = {
  created: "Criada", step_changed: "Mudou de etapa", cancelled: "Cancelada", completed: "Concluída",
};
export const WEEKDAY_NAMES = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
/** Situações da régua. O servidor manda a lista em `catalog.preventive_statuses`; esta é só a reserva. */
export const PREVENTIVE_STATUSES: Record<string, string> = { prevista: "Prevista", perto_de_vencer: "Perto de vencer", vencida: "Vencida" };
/** Robôs antigos gravaram "proxima" para o que hoje se chama "perto de vencer". */
const LEGACY_PREVENTIVE_STATUS: Record<string, string> = { proxima: "perto_de_vencer" };

/** Troca o código antigo pelo atual e tira repetidos, mantendo a ordem. */
export function normalizePreventiveStatuses(statuses: string[]): string[] {
  const out: string[] = [];
  for (const s of statuses) {
    const code = LEGACY_PREVENTIVE_STATUS[s] ?? s;
    if (!out.includes(code)) out.push(code);
  }
  return out;
}

export function preventiveStatusOptions(catalog: Pick<RobotCatalog, "preventive_statuses">): { value: string; label: string }[] {
  const fromServer = catalog.preventive_statuses ?? [];
  return fromServer.length > 0 ? fromServer : Object.entries(PREVENTIVE_STATUSES).map(([value, label]) => ({ value, label }));
}

/** Quem vê cada botão da lista de robôs. Excluir apaga o histórico e é só do administrador (o servidor recusa o gestor). */
export function robotPermissions(access: { canOperate: boolean; isAdmin: boolean; loading?: boolean }) {
  const ready = !access.loading;
  return { canOperate: ready && access.canOperate, canDelete: ready && access.isAdmin };
}

/** Mantém o valor já gravado na lista, mesmo que a configuração atual não o ofereça mais. */
export function withCurrentOption(options: { value: string; label: string }[], current: string): { value: string; label: string }[] {
  return current && !options.some((o) => o.value === current) ? [...options, { value: current, label: current }] : options;
}
export const STOCK_LEVELS: Record<string, string> = { minimum: "Estoque mínimo", reorder_point: "Ponto de reposição" };
export const NC_SEVERITIES: Record<string, string> = { critical: "Somente crítica", any: "Qualquer gravidade" };
export const OS_FIELDS: Record<string, string> = { category: "Categoria", criticality: "Criticidade", kind: "Tipo" };
export const UPDATE_SOURCES: Record<string, string> = {
  fixed: "Valor fixo", plate: "Placa do veículo", checklist_datetime: "Data e hora do checklist", checklist_answer: "Resposta do checklist",
};
export const ACTION_STEP_VALUES = ["open", "in_progress", "waiting_parts", "waiting_approval"];

export function statusLabel(code: string): string {
  return (STATUS_LABELS as Record<string, string>)[code] ?? code;
}
export function triggerLabel(type: string): string { return TRIGGER_LABELS[type] ?? type; }

/* ---------- ajudantes de configuração ---------- */
export const str = (c: RobotConfig, k: string): string => (typeof c[k] === "string" ? (c[k] as string) : "");
export const strs = (c: RobotConfig, k: string): string[] =>
  Array.isArray(c[k]) ? (c[k] as unknown[]).filter((v): v is string => typeof v === "string") : [];
export const nums = (c: RobotConfig, k: string): number[] =>
  Array.isArray(c[k]) ? (c[k] as unknown[]).filter((v): v is number => typeof v === "number") : [];
export const num = (c: RobotConfig, k: string): number => (typeof c[k] === "number" ? (c[k] as number) : 0);
export const bool = (c: RobotConfig, k: string): boolean => c[k] === true;

export function toggleIn<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

/** Move o item uma posição para cima (-1) ou para baixo (+1). */
export function moveItem<T>(list: T[], index: number, dir: -1 | 1): T[] {
  const to = index + dir;
  if (index < 0 || index >= list.length || to < 0 || to >= list.length) return list;
  const next = [...list];
  const a = next[index] as T;
  next[index] = next[to] as T;
  next[to] = a;
  return next;
}

/** Acrescenta um marcador ({placa}, {os}...) ao fim do texto. */
export function appendToken(text: string, token: string): string {
  if (!text) return token;
  return /\s$/.test(text) ? text + token : `${text} ${token}`;
}

/* ---------- rascunho ---------- */
export interface DraftNode { type: string; config: RobotConfig; branch?: RobotBranch }
export interface RobotDraft {
  name: string;
  description: string;
  trigger: { type: string; config: RobotConfig };
  conditions: DraftNode[];
  actions: DraftNode[];
}

export function defaultConfig(kind: "trigger" | "condition" | "action", type: string): RobotConfig {
  if (kind === "trigger") {
    switch (type) {
      case "checklist_submitted": return { template_ids: [] };
      case "service_order": return { event: "created", step: "", stage_id: "" };
      case "schedule": return { time: "08:00", weekdays: [] };
      case "preventive_plan": return { statuses: [], plan_ids: [] };
      case "stock_movement": return { level: "minimum" };
      case "nonconformity": return { severity: "critical" };
      default: return {};
    }
  }
  if (kind === "condition") {
    switch (type) {
      case "checklist_answer": return { template_id: "", question_code: "", op: "eq", value: "" };
      case "asset_field": return { field_code: "", op: "eq", value: "" };
      case "os_field": return { field: "category", values: [] };
      case "unit": return { unit_ids: [] };
      case "overdue_os": return { min_count: 1 };
      default: return {};
    }
  }
  switch (type) {
    case "add_card": return { step: "open", category: "", title: "", appointment: "", critical: false, criticality: "" };
    case "move_card": return { step: "in_progress" };
    case "assign_member": return { responsible_id: "", executor_id: "" };
    case "set_criticality": return { criticality: "" };
    case "update_field": return { field_code: "", source: "fixed", value: "", question_code: "" };
    case "send_email": return { user_ids: [], roles: [], subject: "", body: "" };
    case "send_push":
    case "send_notification": return { user_ids: [], roles: [], title: "", body: "" };
    case "add_task": return { title: "" };
    case "set_label": return { label_id: "" };
    case "set_delivery": return {};
    default: return {};
  }
}

/** Texto digitado de um prazo em dias: vazio some do config (opcional); senão vira número inteiro. */
export function daysFromText(text: string): number | undefined {
  if (text.trim() === "") return undefined;
  const n = Number(text);
  return Number.isFinite(n) ? Math.trunc(n) : undefined;
}

/** Tira do config as chaves sem valor, para não mandar `undefined` nem etapa vazia ao servidor. */
function cleanConfig(config: RobotConfig): RobotConfig {
  return Object.fromEntries(Object.entries(config).filter(([k, v]) => v !== undefined && !(k === "stage_id" && v === "")));
}

export function emptyDraft(): RobotDraft {
  return { name: "", description: "", trigger: { type: "", config: {} }, conditions: [], actions: [] };
}

/** Condições que o gatilho aceita. */
export function allowedConditionTypes(triggerType: string): string[] {
  return Object.keys(CONDITION_LABELS).filter((type) => {
    if (type === "checklist_answer") return triggerType === "checklist_submitted";
    if (type === "overdue_os") return triggerType === "schedule";
    return true;
  });
}

/** Formulários que a condição de resposta pode usar (todos, ou os que o gatilho filtra). */
export function formsForTrigger(trigger: RobotDraft["trigger"], catalog: RobotCatalog) {
  const ids = trigger.type === "checklist_submitted" ? strs(trigger.config, "template_ids") : [];
  return ids.length === 0 ? catalog.forms : catalog.forms.filter((f) => ids.includes(f.id));
}

/** Lê o gatilho gravado: robôs antigos ("proxima", só `step`) abrem mostrando o que eram. */
function normalizeTriggerConfig(type: string, config: RobotConfig): RobotConfig {
  const copy = { ...config };
  if (type === "preventive_plan") copy.statuses = normalizePreventiveStatuses(strs(config, "statuses"));
  return copy;
}

export function draftFromNodes(name: string, description: string, nodes: RobotNode[]): RobotDraft {
  const trigger = nodes.find((n) => n.node_kind === "trigger");
  return {
    name, description,
    trigger: trigger ? { type: trigger.type, config: normalizeTriggerConfig(trigger.type, trigger.config) } : { type: "", config: {} },
    conditions: nodes.filter((n) => n.node_kind === "condition").map((n) => ({ type: n.type, config: { ...n.config } })),
    actions: nodes.filter((n) => n.node_kind === "action").map((n) => {
      const { branch, ...rest } = n.config;
      return { type: n.type, config: { ...rest }, branch: branch === "no" ? "no" : "yes" } as DraftNode;
    }),
  };
}

export function draftFromRobot(robot: Robot): RobotDraft {
  return draftFromNodes(robot.name, robot.description, robot.nodes);
}

/** Constrói os nós a enviar: t1, c1.., a1.., com `config.branch` nas ações. O servidor refaz as ligações. */
export function buildNodes(draft: RobotDraft): RobotNode[] {
  const hasConditions = draft.conditions.length > 0;
  const nodes: RobotNode[] = [{
    node_key: "t1", node_kind: "trigger", type: draft.trigger.type, label: triggerLabel(draft.trigger.type),
    config: cleanConfig(draft.trigger.config), parent_keys: [], children_keys: [],
  }];
  draft.conditions.forEach((c, i) => nodes.push({
    node_key: `c${i + 1}`, node_kind: "condition", type: c.type, label: CONDITION_LABELS[c.type] ?? c.type,
    config: { ...c.config }, parent_keys: [], children_keys: [],
  }));
  draft.actions.forEach((a, i) => nodes.push({
    node_key: `a${i + 1}`, node_kind: "action", type: a.type, label: ACTION_LABELS[a.type] ?? a.type,
    config: cleanConfig({ ...a.config, branch: a.branch === "no" && hasConditions ? "no" : "yes" }), parent_keys: [], children_keys: [],
  }));
  return nodes;
}

/* ---------- validação ---------- */
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function triggerErrors(t: RobotDraft["trigger"]): string[] {
  const c = t.config;
  switch (t.type) {
    case "checklist_submitted": return [];
    case "service_order":
      return str(c, "event") ? [] : ["Gatilho: escolha o que acontece com a O.S."];
    case "schedule":
      return TIME_RE.test(str(c, "time")) ? [] : ["Gatilho: informe o horário no formato 08:00."];
    case "preventive_plan":
      return strs(c, "statuses").length === 0 ? ["Gatilho: escolha ao menos uma situação do plano (prevista, perto de vencer ou vencida)."] : [];
    case "stock_movement":
      return str(c, "level") ? [] : ["Gatilho: escolha o nível do estoque."];
    case "nonconformity":
      return str(c, "severity") ? [] : ["Gatilho: escolha a gravidade da não conformidade."];
    default: return ["Gatilho: escolha o gatilho do robô."];
  }
}

function conditionErrors(c: DraftNode, n: number, trigger: RobotDraft["trigger"]): string[] {
  const p = `Condição ${n}`;
  const cfg = c.config;
  const needsValue = !OPERATORS_WITHOUT_VALUE.includes(str(cfg, "op"));
  const out: string[] = [];
  switch (c.type) {
    case "checklist_answer": {
      if (trigger.type !== "checklist_submitted") out.push(`${p}: a resposta de checklist só vale com o gatilho Checklist finalizado.`);
      if (!str(cfg, "template_id")) out.push(`${p}: escolha o formulário.`);
      else {
        const allowed = strs(trigger.config, "template_ids");
        if (trigger.type === "checklist_submitted" && allowed.length > 0 && !allowed.includes(str(cfg, "template_id"))) {
          out.push(`${p}: o formulário precisa ser um dos escolhidos no gatilho.`);
        }
      }
      if (!str(cfg, "question_code")) out.push(`${p}: escolha a questão.`);
      if (!str(cfg, "op")) out.push(`${p}: escolha como comparar.`);
      if (needsValue && !str(cfg, "value").trim()) out.push(`${p}: informe o valor a comparar.`);
      break;
    }
    case "asset_field":
      if (!str(cfg, "field_code")) out.push(`${p}: escolha o campo personalizado.`);
      if (!str(cfg, "op")) out.push(`${p}: escolha como comparar.`);
      if (needsValue && !str(cfg, "value").trim()) out.push(`${p}: informe o valor a comparar.`);
      break;
    case "os_field":
      if (!str(cfg, "field")) out.push(`${p}: escolha se é categoria, criticidade ou tipo.`);
      if (strs(cfg, "values").filter((v) => v.trim()).length === 0) out.push(`${p}: marque ao menos um valor.`);
      break;
    case "unit":
      if (strs(cfg, "unit_ids").length === 0) out.push(`${p}: escolha ao menos uma filial.`);
      break;
    case "overdue_os":
      if (trigger.type !== "schedule") out.push(`${p}: O.S. fora do prazo só vale com o gatilho Repetição.`);
      if (!Number.isInteger(num(cfg, "min_count")) || num(cfg, "min_count") < 1) out.push(`${p}: informe a quantidade mínima (1 ou mais).`);
      break;
    default: out.push(`${p}: escolha o tipo da condição.`);
  }
  return out;
}

function actionErrors(a: DraftNode, n: number): string[] {
  const p = `Ação ${n}`;
  const c = a.config;
  const out: string[] = [];
  switch (a.type) {
    case "add_card":
      if (!str(c, "step")) out.push(`${p}: escolha a etapa do card.`);
      if (!str(c, "title").trim()) out.push(`${p}: informe o título do card.`);
      break;
    case "move_card":
      if (!str(c, "step")) out.push(`${p}: escolha a etapa de destino.`);
      break;
    case "assign_member":
      if (!str(c, "responsible_id") && !str(c, "executor_id")) out.push(`${p}: escolha o responsável ou o executor.`);
      break;
    case "set_criticality":
      if (!str(c, "criticality")) out.push(`${p}: escolha a criticidade.`);
      break;
    case "update_field": {
      if (!str(c, "field_code")) out.push(`${p}: escolha o campo.`);
      const source = str(c, "source");
      if (!source) out.push(`${p}: escolha de onde vem o valor.`);
      if (source === "fixed" && !str(c, "value").trim()) out.push(`${p}: informe o valor.`);
      if (source === "checklist_answer" && !str(c, "question_code")) out.push(`${p}: escolha a questão do checklist.`);
      break;
    }
    case "send_email":
    case "send_push":
    case "send_notification": {
      if (strs(c, "user_ids").length + strs(c, "roles").length === 0) out.push(`${p}: escolha ao menos um usuário ou papel para receber.`);
      const head = a.type === "send_email" ? "subject" : "title";
      if (!str(c, head).trim()) out.push(`${p}: informe o ${a.type === "send_email" ? "assunto" : "título"}.`);
      if (!str(c, "body").trim()) out.push(`${p}: escreva a mensagem.`);
      break;
    }
    case "stock_replenishment": break;
    case "add_task": {
      const title = str(c, "title").trim();
      if (!title) out.push(`${p}: escreva a tarefa.`);
      else if ([...title].length > 200) out.push(`${p}: a tarefa pode ter no máximo 200 caracteres.`);
      if (c.due_days !== undefined && !(Number.isInteger(c.due_days) && num(c, "due_days") >= 0 && num(c, "due_days") <= 365)) {
        out.push(`${p}: o prazo da tarefa deve ficar entre 0 e 365 dias.`);
      }
      break;
    }
    case "set_label":
      if (!str(c, "label_id")) out.push(`${p}: escolha a etiqueta.`);
      break;
    case "set_delivery":
      if (c.days === undefined) out.push(`${p}: informe em quantos dias o card deve ser entregue.`);
      else if (!(Number.isInteger(c.days) && num(c, "days") >= 0 && num(c, "days") <= 365)) out.push(`${p}: a entrega deve ficar entre 0 e 365 dias a partir de agora.`);
      break;
    default: out.push(`${p}: escolha o tipo da ação.`);
  }
  return out;
}

/** Erros que impedem salvar, em português. Lista vazia = pode salvar (o servidor valida de novo). */
export function validateDraft(draft: RobotDraft, catalog?: RobotCatalog): string[] {
  const maxConditions = catalog?.limits.max_conditions ?? 10;
  const maxActions = catalog?.limits.max_actions ?? 10;
  const out: string[] = [];
  if (!draft.name.trim()) out.push("Nome: informe o nome do robô.");
  out.push(...triggerErrors(draft.trigger));
  if (draft.conditions.length > maxConditions) out.push(`Condições: use no máximo ${maxConditions}.`);
  draft.conditions.forEach((c, i) => out.push(...conditionErrors(c, i + 1, draft.trigger)));
  if (draft.actions.length === 0) out.push("Ações: acrescente ao menos uma ação.");
  if (draft.actions.length > maxActions) out.push(`Ações: use no máximo ${maxActions}.`);
  draft.actions.forEach((a, i) => {
    out.push(...actionErrors(a, i + 1));
    if (a.branch === "no" && draft.conditions.length === 0) out.push(`Ação ${i + 1}: o caminho Não só existe quando há condição.`);
  });
  return out;
}

/** Erros de cada etapa do editor (1 nome e gatilho, 2 condições, 3 ações), para liberar o Próximo. */
export function stepErrors(draft: RobotDraft, step: 1 | 2 | 3, catalog?: RobotCatalog): string[] {
  const all = validateDraft(draft, catalog);
  const prefix = step === 1 ? ["Nome", "Gatilho"] : step === 2 ? ["Condiç"] : ["Ação", "Ações"];
  return all.filter((e) => prefix.some((p) => e.startsWith(p)));
}

/* ---------- resumo "Quando... se... então..." ---------- */
const nameOf = <T extends { id: string; name: string }>(list: T[], id: string, fallback: string) =>
  list.find((x) => x.id === id)?.name ?? fallback;
const labelOf = (list: { value: string; label: string }[], value: string) => list.find((x) => x.value === value)?.label ?? value;
const orList = (items: string[]) => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} ou ${items[items.length - 1]}`);
const andList = (items: string[]) => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} e ${items[items.length - 1]}`);

export function describeTrigger(t: RobotDraft["trigger"], cat: RobotCatalog): string {
  const c = t.config;
  switch (t.type) {
    case "checklist_submitted": {
      const names = strs(c, "template_ids").map((id) => nameOf(cat.forms, id, "formulário"));
      return names.length === 0 ? "um checklist de qualquer formulário for finalizado" : `um checklist de ${orList(names)} for finalizado`;
    }
    case "service_order": {
      const event = str(c, "event");
      if (event === "created") return "uma O.S. for criada";
      if (event === "cancelled") return "uma O.S. for cancelada";
      if (event === "completed") return "uma O.S. for concluída";
      const stageId = str(c, "stage_id");
      if (stageId) return `uma O.S. mudar para a etapa ${nameOf(cat.stages ?? [], stageId, "escolhida")} do quadro`;
      const step = str(c, "step");
      return step ? `uma O.S. mudar para a situação ${labelOf(cat.steps, step)}` : "uma O.S. mudar de etapa";
    }
    case "schedule": {
      const days = nums(c, "weekdays");
      const when = days.length === 0 || days.length === 7 ? "todos os dias" : andList([...days].sort().map((d) => WEEKDAY_NAMES[d] ?? ""));
      return `chegar o horário ${str(c, "time")} (${when})`;
    }
    case "preventive_plan": {
      const options = preventiveStatusOptions(cat);
      const st = normalizePreventiveStatuses(strs(c, "statuses")).map((s) => labelOf(options, s).toLowerCase());
      const plans = strs(c, "plan_ids").map((id) => nameOf(cat.preventive_plans, id, "plano"));
      return `um plano de preventiva ficar ${orList(st)}${plans.length ? ` (${orList(plans)})` : ""}`;
    }
    case "stock_movement":
      return str(c, "level") === "reorder_point" ? "um item chegar ao ponto de reposição" : "um item chegar ao estoque mínimo";
    case "nonconformity":
      return str(c, "severity") === "any" ? "uma não conformidade for aberta" : "uma não conformidade crítica for aberta";
    default: return "(gatilho não escolhido)";
  }
}

/**
 * Respostas possíveis de uma questão de conformidade, com o texto que a pessoa vê e o valor que
 * o checklist guarda. Sem isto a condição pedia um texto livre e "Não OK" nunca casava com o
 * valor guardado ("nok"): o robô ficava mudo. Outros tipos de questão seguem com texto livre.
 */
export function answerChoices(questionType: string | undefined): { value: string; label: string }[] | undefined {
  if (questionType === "ok_nok") return [{ value: "nok", label: "Não OK" }, { value: "ok", label: "OK" }];
  if (questionType === "ok_nok_na") return [{ value: "nok", label: "Não OK" }, { value: "ok", label: "OK" }, { value: "na", label: "N/A" }];
  return undefined;
}

export function describeCondition(c: DraftNode, cat: RobotCatalog): string {
  const cfg = c.config;
  const op = (OPERATOR_LABELS[str(cfg, "op")] ?? str(cfg, "op")).toLowerCase();
  const withValue = OPERATORS_WITHOUT_VALUE.includes(str(cfg, "op")) ? op : `${op} "${str(cfg, "value")}"`;
  switch (c.type) {
    case "checklist_answer": {
      const form = cat.forms.find((f) => f.id === str(cfg, "template_id"));
      const q = form?.questions.find((x) => x.code === str(cfg, "question_code"));
      const shown = answerChoices(q?.type)?.find((choice) => choice.value === str(cfg, "value"))?.label;
      const answer = shown && !OPERATORS_WITHOUT_VALUE.includes(str(cfg, "op")) ? `${op} "${shown}"` : withValue;
      return `a resposta de "${q?.label ?? "questão"}"${form ? ` (${form.name})` : ""} for ${answer}`;
    }
    case "asset_field": {
      const f = cat.custom_fields.find((x) => x.code === str(cfg, "field_code"));
      return `o campo "${f?.label ?? "campo"}" do ativo for ${withValue}`;
    }
    case "os_field": {
      const field = str(cfg, "field");
      const values = strs(cfg, "values").map((v) => {
        if (field === "kind") return labelOf(cat.os_kinds, v);
        if (field === "criticality") return labelOf(cat.criticalities, v);
        return v;
      });
      return `${(OS_FIELDS[field] ?? "valor").toLowerCase()} da O.S. for ${orList(values)}`;
    }
    case "unit":
      return `a filial for ${orList(strs(cfg, "unit_ids").map((id) => nameOf(cat.units, id, "filial")))}`;
    case "overdue_os":
      return `houver ${num(cfg, "min_count")} ou mais O.S. fora do prazo`;
    default: return "(condição não escolhida)";
  }
}

export function describeAction(a: DraftNode, cat: RobotCatalog): string {
  const c = a.config;
  const recipients = () => andList([
    ...strs(c, "user_ids").map((id) => nameOf(cat.users, id, "usuário")),
    ...strs(c, "roles").map((r) => `todos com papel ${labelOf(cat.roles, r)}`),
  ]);
  switch (a.type) {
    case "add_card": return `adicionar card "${str(c, "title")}" na etapa ${labelOf(cat.steps, str(c, "step"))}`;
    case "move_card": return `mover o card para ${labelOf(cat.steps, str(c, "step"))}`;
    case "assign_member": {
      const parts = [
        str(c, "responsible_id") ? `responsável ${nameOf(cat.users, str(c, "responsible_id"), "usuário")}` : "",
        str(c, "executor_id") ? `executor ${nameOf(cat.users, str(c, "executor_id"), "usuário")}` : "",
      ].filter(Boolean);
      return `marcar ${andList(parts)}`;
    }
    case "set_criticality": return `mudar a criticidade para ${labelOf(cat.criticalities, str(c, "criticality"))}`;
    case "update_field": {
      const f = cat.custom_fields.find((x) => x.code === str(c, "field_code"));
      return `atualizar o campo "${f?.label ?? "campo"}" (${(UPDATE_SOURCES[str(c, "source")] ?? "").toLowerCase()})`;
    }
    case "send_email": return `enviar e-mail "${str(c, "subject")}" para ${recipients()}`;
    case "send_push": return `enviar push "${str(c, "title")}" para ${recipients()}`;
    case "send_notification": return `enviar notificação "${str(c, "title")}" para ${recipients()}`;
    case "stock_replenishment": return "gerar pedido de reposição";
    case "add_task": {
      const days = c.due_days === undefined ? "" : ` (prazo de ${num(c, "due_days")} ${num(c, "due_days") === 1 ? "dia" : "dias"})`;
      return `adicionar a tarefa "${str(c, "title")}" ao card${days}`;
    }
    case "set_label": return `marcar a etiqueta ${nameOf(cat.labels ?? [], str(c, "label_id"), "escolhida")} no card`;
    case "set_delivery": return `definir a entrega do card para daqui a ${num(c, "days")} ${num(c, "days") === 1 ? "dia" : "dias"}`;
    default: return "(ação não escolhida)";
  }
}

export interface DraftSummary { when: string; conditions: string[]; yes: string[]; no: string[] }

export function summarizeDraft(draft: RobotDraft, cat: RobotCatalog): DraftSummary {
  const hasConditions = draft.conditions.length > 0;
  return {
    when: describeTrigger(draft.trigger, cat),
    conditions: draft.conditions.map((c) => describeCondition(c, cat)),
    yes: draft.actions.filter((a) => !(a.branch === "no" && hasConditions)).map((a) => describeAction(a, cat)),
    no: hasConditions ? draft.actions.filter((a) => a.branch === "no").map((a) => describeAction(a, cat)) : [],
  };
}

/** Frases do resumo, uma por linha. */
export function summaryLines(s: DraftSummary): string[] {
  const lines = [`Quando ${s.when}`];
  if (s.conditions.length > 0) lines.push(`se ${s.conditions.join(" e ")} (todas precisam valer)`);
  lines.push(`então ${s.yes.length ? s.yes.join("; depois ") : "(nenhuma ação)"}`);
  if (s.no.length > 0) lines.push(`senão ${s.no.join("; depois ")}`);
  return lines;
}

/* ---------- lista e histórico ---------- */
export type SituationFilter = "all" | "on" | "off";
export interface RobotFilters { situation: SituationFilter; trigger: string }

export function filterRobots(robots: Robot[], f: RobotFilters): Robot[] {
  return robots.filter((r) =>
    (f.situation === "all" || (f.situation === "on" ? r.enabled : !r.enabled)) && (!f.trigger || r.trigger_type === f.trigger));
}

export function lastRunText(robot: Pick<Robot, "runs_count" | "last_run_at" | "last_status">, fmt: (iso: string) => string): string {
  if (robot.runs_count === 0 && !robot.last_run_at) return "ainda não executou";
  const parts = [`${robot.runs_count} ${robot.runs_count === 1 ? "execução" : "execuções"}`];
  if (robot.last_run_at) parts.push(`última em ${fmt(robot.last_run_at)}`);
  if (robot.last_status) parts.push(statusLabel(robot.last_status));
  return parts.join(" · ");
}

export const HISTORY_PAGE_SIZE = 20;

export function historyQuery(f: { robotId: string; status: string; page: number }, pageSize = HISTORY_PAGE_SIZE): ActivityQuery {
  return { robotId: f.robotId || undefined, status: f.status || undefined, limit: pageSize, offset: Math.max(0, f.page) * pageSize };
}

export function pageInfo(total: number, page: number, pageSize = HISTORY_PAGE_SIZE) {
  const from = total === 0 ? 0 : page * pageSize + 1;
  const to = Math.min(total, (page + 1) * pageSize);
  return { from, to, hasPrev: page > 0, hasNext: to < total };
}

export function stepStatusLabel(status: string): string {
  return status === "ok" ? "Ok" : status === "failed" ? "Falhou" : status === "skipped" ? "Não executado" : status;
}
export function branchLabel(branch: string): string { return branch === "yes" ? "Sim" : branch === "no" ? "Não" : ""; }
