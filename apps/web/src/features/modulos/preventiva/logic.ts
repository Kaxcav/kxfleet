/** Regras puras da Preventiva: rótulos, filtros, validação e montagem do corpo das requisições. */
import { OpsHttpError } from "../../../lib/ops-api";
import type {
  AnalysisType, Calculator, CalculatorBody, CalculatorFilter, CalculatorLog, FilterField, FilterOp, IntervalUnit,
  LastRecordBody, PlanCategory, PlanPart, PreventiveRow, PreventiveStatus, RulerSettings,
  Plan, PlanBody, RulerSettingsBody, Run, RunStatus, VehicleKind,
} from "../../../lib/ops/preventive-api";
import { humanizeCode, VEHICLE_KIND_LABELS as ASSET_VEHICLE_KIND_LABELS } from "../../shared/labels";

/* ---------- situação ---------- */

export const STATUS_LABELS: Record<PreventiveStatus, string> = {
  em_dia: "Em dia",
  prevista: "Prevista",
  perto_de_vencer: "Perto de vencer",
  vencida: "Vencida",
  sem_historico: "Sem histórico de preventiva",
};
export const STATUS_COLORS: Record<PreventiveStatus, string> = {
  em_dia: "var(--status-ok)",
  prevista: "var(--status-warn)",
  perto_de_vencer: "var(--status-attention)",
  vencida: "var(--status-fail)",
  sem_historico: "var(--muted-foreground)",
};
/** Ordem da régua (do melhor ao pior), depois o que fica fora dela. */
export const STATUS_ORDER: PreventiveStatus[] = ["em_dia", "prevista", "perto_de_vencer", "vencida", "sem_historico"];
export type StatusFilter = "todos" | PreventiveStatus;

export const statusLabel = (status: PreventiveStatus): string => STATUS_LABELS[status] ?? status;
export const statusColor = (status: PreventiveStatus): string => STATUS_COLORS[status] ?? STATUS_COLORS.sem_historico;

export function filterRows(rows: readonly PreventiveRow[], filter: StatusFilter, search = ""): PreventiveRow[] {
  const term = normalize(search);
  return rows.filter((row) => {
    if (filter !== "todos" && row.status !== filter) return false;
    if (!term) return true;
    return [row.vehicle_plate, row.fleet_number, row.unit_name, row.plan_name].some((value) => normalize(value).includes(term));
  });
}

export interface RowOrderActions {
  ownOrderCode: string | null;
  canCreateNewOrder: boolean;
  linkableOrder: { id: string; code: string } | null;
}

/**
 * Define o que cada linha da régua mostra de O.S.:
 * - Se este próprio plano já tem O.S. preventiva aberta (`open_order_id`), exibe o código dela e não oferece criar nem vincular de novo.
 * - Nos demais planos do mesmo ativo (com histórico), mantém "Criar nova O.S" e, se o ativo tiver O.S. preventiva aberta,
 *   também oferece "Vincular a O.S existente".
 */
export function resolveRowOrderActions(
  row: PreventiveRow,
  allRows: readonly PreventiveRow[],
  vehicleOpenOrders?: Readonly<Record<string, { id: string; code: string }>>,
): RowOrderActions {
  if (row.open_order_id) {
    return {
      ownOrderCode: row.open_order_code,
      canCreateNewOrder: false,
      linkableOrder: null,
    };
  }
  if (row.status === "sem_historico") {
    return { ownOrderCode: null, canCreateNewOrder: false, linkableOrder: null };
  }
  const fromVehicleMap = vehicleOpenOrders?.[row.vehicle_id];
  if (fromVehicleMap?.id && fromVehicleMap.code) {
    return {
      ownOrderCode: null,
      canCreateNewOrder: true,
      linkableOrder: { id: fromVehicleMap.id, code: fromVehicleMap.code },
    };
  }
  const sibling = allRows.find(
    (candidate) => candidate.vehicle_id === row.vehicle_id && Boolean(candidate.open_order_id && candidate.open_order_code),
  );
  return {
    ownOrderCode: null,
    canCreateNewOrder: true,
    linkableOrder:
      sibling?.open_order_id && sibling.open_order_code
        ? { id: sibling.open_order_id, code: sibling.open_order_code }
        : null,
  };
}

export function normalize(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

/* ---------- formatação ---------- */

const numberFormat = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
export const formatKm = (value: number | null | undefined): string => (value === null || value === undefined ? "—" : `${numberFormat.format(value)} km`);

export function formatDay(value: string | null | undefined): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "");
  return match ? `${match[3]}/${match[2]}/${match[1]}` : "—";
}

/** "10/01/2026 · 40.000 km" (o que existir). */
export function formatLast(date: string | null | undefined, km: number | null | undefined): string {
  const parts = [date ? formatDay(date) : "", km === null || km === undefined ? "" : formatKm(km)].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : "—";
}

export function formatNext(km: number | null | undefined, date: string | null | undefined): string {
  const parts = [km === null || km === undefined ? "" : formatKm(km), date ? formatDay(date) : ""].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : "—";
}

export function formatRemainingKm(value: number | null | undefined): string {
  if (value === null || value === undefined) return "";
  return value < 0 ? `Vencida há ${numberFormat.format(-value)} km` : `${numberFormat.format(value)} km`;
}
export function formatRemainingDays(value: number | null | undefined): string {
  if (value === null || value === undefined) return "";
  if (value < 0) return `Vencida há ${numberFormat.format(-value)} ${value === -1 ? "dia" : "dias"}`;
  return `${numberFormat.format(value)} ${value === 1 ? "dia" : "dias"}`;
}
/** Restante em KM e/ou dias; "—" quando não há como calcular. */
export function formatRemaining(row: Pick<PreventiveRow, "remaining_km" | "remaining_days">): string {
  const parts = [formatRemainingKm(row.remaining_km), formatRemainingDays(row.remaining_days)].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : "—";
}

export function formatRunDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("pt-BR", { dateStyle: "short" }).format(date);
}
export function formatRunTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("pt-BR", { timeStyle: "short" }).format(date);
}

export const RUN_STATUS_LABELS: Record<RunStatus, string> = { success: "Sucesso", error: "Erro", running: "Executando" };
export const RUN_TRIGGER_LABELS: Record<Run["trigger"], string> = { schedule: "Agendada", manual: "Manual" };

export function runOriginLabel(run: Pick<Run, "trigger"> & { triggered_by_name?: string }): string {
  if (run.trigger === "manual") {
    const actor = run.triggered_by_name?.trim();
    return actor ? `Manual (executada agora por ${actor})` : "Manual";
  }
  return "Agendada";
}

export const runLabel = (run: Run): string =>
  `${formatRunDate(run.started_at)} ${formatRunTime(run.started_at)} · ${runOriginLabel(run)} · ${RUN_STATUS_LABELS[run.status]}`;

export function logOriginLabel(
  log: Pick<CalculatorLog, "run_trigger" | "triggered_by_name">,
  fallbackRun?: (Pick<Run, "trigger"> & { triggered_by_name?: string }) | null,
): string {
  if (log.run_trigger) {
    return runOriginLabel({ trigger: log.run_trigger, triggered_by_name: log.triggered_by_name });
  }
  if (fallbackRun) return runOriginLabel(fallbackRun);
  return "—";
}

export const logRuleText = (log: Pick<CalculatorLog, "rule" | "note">): string => log.rule || log.note || "—";

/** Mensagem do servidor (já em português) ou frase padrão. */
export function errorText(error: unknown, fallback: string): string {
  if (error instanceof OpsHttpError && error.status < 500 && !/^HTTP \d+$/.test(error.message)) return error.message;
  if (error instanceof OpsHttpError && error.status === 403) return "Você não tem permissão para fazer isto.";
  return fallback;
}

/* ---------- régua ---------- */

export interface RulerForm { kmPlanned: string; kmNear: string; daysPlanned: string; daysNear: string }
export const rulerToForm = (settings: RulerSettingsBody): RulerForm => ({
  kmPlanned: String(settings.km.planned_until),
  kmNear: String(settings.km.near_until),
  daysPlanned: String(settings.days.planned_until),
  daysNear: String(settings.days.near_until),
});

function wholeNumber(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  return Number(trimmed);
}

export function validateRuler(form: RulerForm): string[] {
  const errors: string[] = [];
  for (const [label, planned, near] of [["KM", form.kmPlanned, form.kmNear], ["Tempo", form.daysPlanned, form.daysNear]] as const) {
    const p = wholeNumber(planned);
    const n = wholeNumber(near);
    if (p === null || n === null) errors.push(`Régua de ${label}: informe números inteiros, sem negativos.`);
    else if (p <= n) errors.push(`Régua de ${label}: o limite de Prevista deve ser maior que o de Perto de vencer.`);
  }
  return errors;
}
export function buildRulerBody(form: RulerForm): RulerSettingsBody {
  return {
    km: { planned_until: Number(form.kmPlanned), near_until: Number(form.kmNear) },
    days: { planned_until: Number(form.daysPlanned), near_until: Number(form.daysNear) },
  };
}
export function rulerChanged(form: RulerForm, settings: RulerSettings): boolean {
  const current = rulerToForm(settings);
  return (Object.keys(current) as (keyof RulerForm)[]).some((key) => current[key] !== form[key].trim());
}
export function rulerStatusNote(settings: RulerSettings): string {
  return settings.is_default
    ? "Estes são os valores padrão. Você pode editá-los."
    : `Valores definidos pela sua empresa${settings.updated_by_name ? ` (por ${settings.updated_by_name})` : ""}.`;
}

/* ---------- registrar última preventiva ---------- */

export interface RecordForm { doneAt: string; km: string }

/** Indica se a linha já possui última preventiva registrada (data ou KM). */
export function hasLastRecord(row: Pick<PreventiveRow, "last_done_date" | "last_done_km">): boolean {
  return row.last_done_date !== null || row.last_done_km !== null;
}

/** Preenche o formulário do diálogo com os valores atuais da última preventiva. */
export function recordToForm(row: Pick<PreventiveRow, "last_done_date" | "last_done_km">): RecordForm {
  return {
    doneAt: row.last_done_date ?? "",
    km: row.last_done_km !== null && row.last_done_km !== undefined ? String(row.last_done_km) : "",
  };
}

/** Avisos imediatos para valores fora do limite enquanto a pessoa preenche. */
export function liveRecordErrors(form: RecordForm, today: string, currentKm?: number): string[] {
  const errors: string[] = [];
  if (/^\d{4}-\d{2}-\d{2}$/.test(form.doneAt) && form.doneAt > today) {
    errors.push("A data não pode ser no futuro.");
  }
  const km = form.km.trim();
  if (km !== "") {
    const value = wholeNumber(km);
    if (value === null) errors.push("O KM deve ser um número inteiro, sem negativos.");
    else if (currentKm !== undefined && value > currentKm) {
      errors.push(`O KM da última preventiva não pode passar do odômetro atual do ativo (${formatKm(currentKm)}).`);
    }
  }
  return errors;
}

export function validateRecord(form: RecordForm, today: string, kmRequired: boolean, currentKm?: number): string[] {
  const errors: string[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.doneAt)) errors.push("Informe a data da última preventiva.");
  else if (form.doneAt > today) errors.push("A data não pode ser no futuro.");
  const km = form.km.trim();
  if (km === "") {
    if (kmRequired) errors.push("Informe o KM da última preventiva.");
  } else {
    const value = wholeNumber(km);
    if (value === null) errors.push("O KM deve ser um número inteiro, sem negativos.");
    else if (kmRequired && value <= 0) errors.push("Informe o KM da última preventiva.");
    else if (currentKm !== undefined && value > currentKm) {
      errors.push(`O KM da última preventiva não pode passar do odômetro atual do ativo (${formatKm(currentKm)}).`);
    }
  }
  return errors;
}
export function buildRecordBody(vehicleId: string, planId: string, form: RecordForm): LastRecordBody {
  const km = form.km.trim();
  return { vehicle_id: vehicleId, plan_id: planId, done_at: form.doneAt, km: km === "" ? null : Number(km) };
}
export function localToday(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/* ---------- planos ---------- */

export const VEHICLE_KIND_LABELS: Readonly<Record<string, string>> = {
  ...ASSET_VEHICLE_KIND_LABELS,
  light: "Leve",
};

/** Rótulo legível do tipo de ativo do plano (reaproveita o cadastro de ativos e mantém tipos antigos como "Leve"). */
export function planVehicleKindLabel(kind: string): string {
  return VEHICLE_KIND_LABELS[kind] ?? humanizeCode(kind);
}

/** Opções de tipo de ativo no formulário do plano: a mesma lista do cadastro de ativos; se o plano editado tiver tipo antigo, mantém-no visível. */
export function planVehicleKindOptions(currentKind: string): { value: VehicleKind; label: string }[] {
  const base = (Object.entries(ASSET_VEHICLE_KIND_LABELS) as [VehicleKind, string][]).map(([value, label]) => ({ value, label }));
  if (currentKind && !(currentKind in ASSET_VEHICLE_KIND_LABELS)) {
    return [{ value: currentKind as VehicleKind, label: planVehicleKindLabel(currentKind) }, ...base];
  }
  return base;
}

export const UNIT_LABELS: Record<IntervalUnit, string> = { km: "KM", days: "Dias", months: "Meses" };
export const INTERVAL_COLORS = ["#3b82f6", "#22c55e", "#8b5cf6", "#f59e0b"] as const; // color-literal-ok: cor que a pessoa escolhe para o intervalo e fica gravada no plano
export const ALL_MODELS_LABEL = "Todos os modelos";

export function formatInterval(interval: { unit: IntervalUnit; value: number }): string {
  const value = numberFormat.format(interval.value);
  if (interval.unit === "km") return `${value} km`;
  if (interval.unit === "days") return `${value} ${interval.value === 1 ? "dia" : "dias"}`;
  return `${value} ${interval.value === 1 ? "mês" : "meses"}`;
}
export const formatIntervals = (plan: Pick<Plan, "intervals">): string =>
  plan.intervals.length > 0 ? plan.intervals.map(formatInterval).join(" ou ") : "Sem intervalo configurado";

export function filterPlans(plans: readonly Plan[], search: string): Plan[] {
  const term = normalize(search);
  if (!term) return [...plans];
  return plans.filter((plan) => [plan.name, plan.brand_model, plan.description].some((value) => normalize(value).includes(term)));
}

export interface ModelGroup { key: string; label: string; kinds: string[]; plans: Plan[] }
/** Agrupa por modelo; modelo vazio vira "Todos os modelos" (primeiro). */
export function groupByModel(plans: readonly Plan[]): ModelGroup[] {
  const map = new Map<string, Plan[]>();
  for (const plan of plans) {
    const key = plan.brand_model.trim();
    map.set(key, [...(map.get(key) ?? []), plan]);
  }
  return [...map.entries()]
    .sort(([a], [b]) => (a === "" ? -1 : b === "" ? 1 : a.localeCompare(b, "pt-BR")))
    .map(([key, list]) => ({
      key,
      label: key === "" ? ALL_MODELS_LABEL : key,
      kinds: [...new Set(list.map((plan) => planVehicleKindLabel(plan.vehicle_kind)))],
      plans: list,
    }));
}

export interface ItemForm { id?: string; code: string; name: string; description: string; critical: boolean; mandatory: boolean; parts: PlanPart[] }
export interface CategoryForm { id?: string; name: string; items: ItemForm[] }
export interface IntervalForm { unit: IntervalUnit; value: string }
export interface PlanForm {
  name: string;
  description: string;
  vehicle_kind: VehicleKind;
  brand_model: string;
  intervals: IntervalForm[];
  recurrent: boolean;
  interval_color: string;
  enabled: boolean;
  categories: CategoryForm[];
}

export const emptyItem = (): ItemForm => ({ code: "", name: "", description: "", critical: false, mandatory: false, parts: [] });
export const emptyCategory = (): CategoryForm => ({ name: "", items: [emptyItem()] });
export const emptyPlanForm = (): PlanForm => ({
  name: "", description: "", vehicle_kind: "tractor", brand_model: "", intervals: [{ unit: "km", value: "" }],
  recurrent: true, interval_color: "", enabled: true, categories: [emptyCategory()],
});

export function planToForm(plan: Plan): PlanForm {
  return {
    name: plan.name,
    description: plan.description,
    vehicle_kind: plan.vehicle_kind,
    brand_model: plan.brand_model,
    intervals: plan.intervals.map((interval) => ({ unit: interval.unit, value: String(interval.value) })),
    recurrent: plan.recurrent,
    interval_color: plan.interval_color,
    enabled: plan.enabled,
    categories: plan.categories.length > 0
      ? plan.categories.map((category) => ({
        id: category.id,
        name: category.name,
        items: category.items.map((item) => ({ ...item, parts: item.parts.map((part) => ({ ...part })) })),
      }))
      : [emptyCategory()],
  };
}

/** Unidades ainda não usadas nas linhas de intervalo (não repetir). */
export function freeUnits(intervals: readonly IntervalForm[], except?: number): IntervalUnit[] {
  const used = new Set(intervals.filter((_, index) => index !== except).map((interval) => interval.unit));
  return (["km", "days", "months"] as IntervalUnit[]).filter((unit) => !used.has(unit));
}

/** Opções do campo Unidade de um intervalo: a unidade atual primeiro e depois as que nenhum outro intervalo usa, sem repetir. */
export function unitOptions(intervals: readonly IntervalForm[], index: number): IntervalUnit[] {
  const current = intervals[index]?.unit;
  const free = freeUnits(intervals, index).filter((unit) => unit !== current);
  return current ? [current, ...free] : free;
}

export const PLAN_NEEDS_ITEM_MESSAGE = "Adicione pelo menos um apontamento com nome em alguma categoria";

function positiveNumber(text: string): number | null {
  const value = Number(text.trim().replace(",", "."));
  return text.trim() !== "" && Number.isFinite(value) && value > 0 ? value : null;
}

export function validatePlanForm(form: PlanForm): string[] {
  const errors: string[] = [];
  if (form.name.trim() === "") errors.push("Informe o nome do plano.");
  if (form.intervals.length === 0) errors.push("Informe pelo menos um intervalo.");
  const seen = new Set<IntervalUnit>();
  for (const interval of form.intervals) {
    if (positiveNumber(interval.value) === null) errors.push("Cada intervalo precisa de um valor maior que zero.");
    if (seen.has(interval.unit)) errors.push("Não repita a unidade do intervalo.");
    seen.add(interval.unit);
  }
  const named = form.categories.flatMap((category) => category.items).filter((item) => item.name.trim() !== "");
  if (named.length === 0) errors.push(PLAN_NEEDS_ITEM_MESSAGE);
  for (const category of form.categories) {
    if (category.name.trim() === "" && category.items.some((item) => item.name.trim() !== "")) {
      errors.push("Dê um nome a cada categoria que tem apontamentos.");
      break;
    }
  }
  return [...new Set(errors)];
}

export function buildPlanBody(form: PlanForm): PlanBody {
  const categories: PlanCategory[] = form.categories
    .map((category) => ({
      ...(category.id ? { id: category.id } : {}),
      name: category.name.trim(),
      items: category.items
        .filter((item) => item.name.trim() !== "")
        .map((item) => ({
          ...(item.id ? { id: item.id } : {}),
          code: item.code.trim(),
          name: item.name.trim(),
          description: item.description.trim(),
          critical: item.critical,
          mandatory: item.mandatory,
          parts: item.parts.map((part) => ({ part_id: part.part_id })),
        })),
    }))
    .filter((category) => category.items.length > 0);
  return {
    name: form.name.trim(),
    description: form.description.trim(),
    vehicle_kind: form.vehicle_kind,
    brand_model: form.brand_model.trim(),
    intervals: form.intervals.map((interval) => ({ unit: interval.unit, value: positiveNumber(interval.value) ?? 0 })),
    recurrent: form.recurrent,
    interval_color: form.interval_color,
    enabled: form.enabled,
    categories,
  };
}

export const DELETE_PLAN_TEXT =
  "Se o plano já tem histórico de preventivas, ele é arquivado: some das listas e o histórico fica guardado. Sem histórico, ele é removido de vez.";

export function deleteResultText(name: string, archived: boolean): string {
  return archived ? `Plano ${name} arquivado. O histórico foi mantido.` : `Plano ${name} excluído.`;
}

/* ---------- calculadores ---------- */

export const FILTER_FIELD_LABELS: Record<FilterField, string> = { family: "Família", model: "Modelo", brand: "Marca", category: "Categoria" };
export const FILTER_OP_LABELS: Record<FilterOp, string> = { eq: "igual a", neq: "diferente de", contains: "contém", not_contains: "não contém" };
export const ANALYSIS_LABELS: Record<AnalysisType, string> = { km: "KM", time: "Tempo" };
export const ANALYSIS_FORMULAS: Record<AnalysisType, string[]> = {
  km: ["Última KM + Intervalo de KM = Próxima KM", "Próxima KM − KM Atual = KM Faltante"],
  time: ["Última data da preventiva + Intervalo em dias = Data da próxima preventiva"],
};

export const formatFilter = (filter: CalculatorFilter): string =>
  `${FILTER_FIELD_LABELS[filter.field]} ${FILTER_OP_LABELS[filter.op]} ${filter.value}`;

export interface CalculatorForm {
  name: string;
  enabled: boolean;
  run_time: string;
  analysis_type: AnalysisType;
  filters: CalculatorFilter[];
  plan_ids: string[];
  auto_open_orders: boolean;
}
export const emptyCalculatorForm = (): CalculatorForm => ({
  name: "", enabled: true, run_time: "", analysis_type: "km", filters: [], plan_ids: [], auto_open_orders: false,
});
export const calculatorToForm = (calculator: Calculator): CalculatorForm => ({
  name: calculator.name,
  enabled: calculator.enabled,
  run_time: calculator.run_time ?? "",
  analysis_type: calculator.analysis_type,
  filters: calculator.filters.map((filter) => ({ ...filter })),
  plan_ids: [...calculator.plan_ids],
  auto_open_orders: calculator.auto_open_orders,
});

export function validateCalculatorForm(form: CalculatorForm): string[] {
  const errors: string[] = [];
  if (form.name.trim() === "") errors.push("Informe o nome do calculador.");
  if (form.run_time !== "" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(form.run_time)) errors.push("Horário inválido. Use o formato HH:MM.");
  if (form.filters.some((filter) => filter.value.trim() === "")) errors.push("Preencha o valor de cada filtro ou remova o filtro.");
  if (form.plan_ids.length === 0) errors.push("Escolha pelo menos um plano.");
  return errors;
}
export function buildCalculatorBody(form: CalculatorForm): CalculatorBody {
  return {
    name: form.name.trim(),
    enabled: form.enabled,
    run_time: form.run_time === "" ? null : form.run_time,
    analysis_type: form.analysis_type,
    filters: form.filters.map((filter) => ({ field: filter.field, op: filter.op, value: filter.value.trim() })),
    plan_ids: [...form.plan_ids],
    auto_open_orders: form.auto_open_orders,
  };
}

export function movePlan(ids: readonly string[], index: number, direction: -1 | 1): string[] {
  const target = index + direction;
  if (index < 0 || index >= ids.length || target < 0 || target >= ids.length) return [...ids];
  const next = [...ids];
  const a = next[index];
  const b = next[target];
  if (a === undefined || b === undefined) return next;
  next[index] = b;
  next[target] = a;
  return next;
}

export function filterCalculators(items: readonly Calculator[], search: string): Calculator[] {
  const term = normalize(search);
  return term ? items.filter((calculator) => normalize(calculator.name).includes(term)) : [...items];
}

export function rulesText(calculator: Pick<Calculator, "analysis_type" | "plans">): string {
  const plans = calculator.plans.map((plan) => plan.name).join(", ");
  return `${ANALYSIS_LABELS[calculator.analysis_type]}${plans ? `: ${plans}` : ""}`;
}
