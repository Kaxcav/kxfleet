/**
 * Regras puras da O.S. (rótulos, agrupamento por situação, tempo decorrido, permissões, filtros).
 * Sem React e sem rede, para ficar testável. Rótulos "literais" seguem a spec da onda
 * "O.S. de verdade" (docs/frentes/SPEC-os-de-verdade.md): são os nomes que o colaborador já conhece.
 */
import type {
  AppointmentStatus, Complexity, Criticality, KanbanCard, ServiceOrderAppointment, ServiceOrderFilters,
  ServiceOrderItem, ServiceOrderOrigin, ServiceOrderSort, ServiceOrderStep, StepSetting, StepSettingInput,
} from "../../../lib/ops-api";
import { OpsHttpError } from "../../../lib/ops-api";
import { ApiError } from "../../../lib/api";
import type { Nonconformity } from "../../shared/api";
import { friendlyError } from "../../shared/errors";
import { humanizeCode, plural } from "../../shared/labels";
import { formatCurrency } from "../module-utils";
import { WORKSHOP_HISTORY_LABELS } from "./os-workshop-logic";

export const NO_CRITICALITY_LABEL = "Sem criticidade";
export const CRITICALITY_LABELS: Record<Criticality, string> = { low: "Baixa", medium: "Média", high: "Alta", urgent: "Urgente" };
export const CRITICALITY_OPTIONS = (Object.keys(CRITICALITY_LABELS) as Criticality[]).map((value) => ({ value, label: CRITICALITY_LABELS[value] }));
export const COMPLEXITY_LABELS: Record<Complexity, string> = { low: "Baixo Esforço", medium: "Médio Esforço", high: "Alto Esforço" };
export const COMPLEXITY_OPTIONS = (Object.keys(COMPLEXITY_LABELS) as Complexity[]).map((value) => ({ value, label: COMPLEXITY_LABELS[value] }));
export const NO_COMPLEXITY_LABEL = "Sem complexidade";

export const KIND_LABELS = { corrective: "Corretiva", preventive: "Preventiva" } as const;
export const KIND_OPTIONS = [{ value: "corrective", label: "Corretiva" }, { value: "preventive", label: "Preventiva" }];

export const ORIGIN_LABELS: Record<ServiceOrderOrigin, string> = { internal: "Interna", app: "APP", external: "Externa" };
/** Só as origens que existem hoje: "Externa" está reservada e nada a emite. */
export const ORIGIN_OPTIONS = [{ value: "internal", label: "Interna" }, { value: "app", label: "APP" }];

export const STEP_LABELS: Record<ServiceOrderStep, string> = {
  open: "Aberta", in_progress: "Em Progresso", waiting_parts: "Aguardando peças",
  waiting_approval: "Aguardando aprovação", completed: "Concluída", cancelled: "Cancelada",
};

export const SORT_OPTIONS: { value: ServiceOrderSort; label: string }[] = [
  { value: "created_desc", label: "Data de criação (mais recentes)" },
  { value: "created_asc", label: "Data de criação (mais antigas)" },
  { value: "code", label: "Número da O.S." },
  { value: "criticality", label: "Criticidade" },
];

export const SOS_HELP = "Indica urgência máxima — motorista parado na estrada aguardando atendimento.";
export const LINK_QUESTION = "Existe uma O.S em aberto para este veículo. Vincule os apontamentos a ela ou crie uma nova.";

export function criticalityLabel(value: Criticality | null | undefined): string {
  return value ? CRITICALITY_LABELS[value] : NO_CRITICALITY_LABEL;
}

// ---------- Apontamentos ----------

/** Rótulo do selo de cada situação (cores em os-status-colors.ts). */
export const APPOINTMENT_BADGE_LABELS: Record<AppointmentStatus, string> = {
  unresolved: "Não resolvido", in_resolution: "Em progresso", awaiting_validation: "Aguardando validação",
  resolved: "Resolvido", no_action_needed: "Conforme", archived: "Arquivado",
};

/** Situações que a pessoa pode escolher (arquivar é ação à parte). */
export const APPOINTMENT_ACTIVE_STATUSES: AppointmentStatus[] = ["unresolved", "in_resolution", "awaiting_validation", "resolved", "no_action_needed"];

export interface AppointmentGroup {
  id: "open" | "in_progress" | "awaiting_validation" | "done" | "archived";
  label: string;
  statuses: AppointmentStatus[];
  items: ServiceOrderAppointment[];
  count: number;
}

const GROUP_DEFS: Omit<AppointmentGroup, "items" | "count">[] = [
  { id: "open", label: "Aberto", statuses: ["unresolved"] },
  { id: "in_progress", label: "Em andamento", statuses: ["in_resolution"] },
  { id: "awaiting_validation", label: "Aguardando validação", statuses: ["awaiting_validation"] },
  { id: "done", label: "Concluído", statuses: ["resolved", "no_action_needed"] },
  { id: "archived", label: "Arquivado", statuses: ["archived"] },
];

/** Agrupa os apontamentos por situação (cinco grupos, sempre na mesma ordem), com contagem. */
export function groupAppointments(items: readonly ServiceOrderAppointment[]): AppointmentGroup[] {
  return GROUP_DEFS.map((def) => {
    const own = items
      .filter((item) => def.statuses.includes(item.status))
      .sort((a, b) => a.opened_at.localeCompare(b.opened_at) || a.id.localeCompare(b.id));
    return { ...def, items: own, count: own.length };
  });
}

/** O.S. concluída ou cancelada não aceita mudança em apontamento. */
export function orderIsClosed(order: Pick<ServiceOrderItem, "step">): boolean {
  return order.step === "completed" || order.step === "cancelled";
}

/** O botão do novo apontamento: em O.S. em andamento o apontamento nasce "complementar". */
export function newAppointmentLabel(order: Pick<ServiceOrderItem, "step">): string {
  return order.step === "open" ? "Adicionar" : "+ Apontamento complementar";
}

export function validateAppointmentDraft(draft: { name: string; category: string }): string | undefined {
  const hasName = draft.name.trim().length > 0;
  const hasCategory = draft.category.trim().length > 0;
  if (!hasName && !hasCategory) return "Informe o nome e escolha a categoria do apontamento.";
  if (!hasName) return "Informe o nome do apontamento.";
  if (!hasCategory) return "Escolha a categoria do apontamento.";
  return undefined;
}

/** Motivo do primeiro apontamento incompleto na Nova O.S., para desligar o botão Criar O.S. com explicação. */
export function firstAppointmentDraftProblem(drafts: readonly { name: string; category: string }[]): string | undefined {
  for (let index = 0; index < drafts.length; index += 1) {
    const draft = drafts[index];
    if (!draft) continue;
    const problem = validateAppointmentDraft(draft);
    if (problem) return drafts.length > 1 ? `Apontamento ${index + 1}: ${problem}` : problem;
  }
  return undefined;
}

// ---------- Números, detalhe, não conformidades e trava da Nova O.S. ----------

const MAX_SQL_INT = 2_147_483_647;

export interface OrderNumberDraft {
  odometer: string;
  slaHours: string;
  estimatedCost: string;
  badOdometer?: boolean;
  badSlaHours?: boolean;
  badEstimatedCost?: boolean;
}

export interface OrderNumberErrors {
  odometer?: string;
  slaHours?: string;
  estimatedCost?: string;
}

export interface ParsedOrderNumbers {
  odometerKm: number;
  slaHours: number | undefined;
  estimatedCost: number;
}

export type OrderNumbersResult =
  | { ok: true; value: ParsedOrderNumbers; errors: OrderNumberErrors }
  | { ok: false; errors: OrderNumberErrors };

/** Valida odômetro (>= 0 inteiro), prazo (vazio ou >= 1 inteiro) e custo estimado (>= 0) sem trocar valores em silêncio. */
export function parseOrderNumbers(draft: OrderNumberDraft): OrderNumbersResult {
  const errors: OrderNumberErrors = {};
  let odometerKm = 0;
  let slaHours: number | undefined;
  let estimatedCost = 0;

  const odometerText = draft.odometer.trim();
  if (draft.badOdometer) {
    errors.odometer = "Informe um número inteiro de quilômetros.";
  } else if (odometerText !== "") {
    const num = Number(odometerText.replace(",", "."));
    if (!Number.isFinite(num)) errors.odometer = "Informe um número inteiro de quilômetros.";
    else if (num < 0 || odometerText.startsWith("-")) errors.odometer = "O odômetro não pode ser negativo.";
    else if (!Number.isInteger(num)) errors.odometer = "Informe um número inteiro de quilômetros.";
    else if (num > MAX_SQL_INT) errors.odometer = "Informe um odômetro válido.";
    else odometerKm = num === 0 ? 0 : num;
  }

  const slaText = draft.slaHours.trim();
  if (draft.badSlaHours) {
    errors.slaHours = "Informe o prazo em horas inteiras (mínimo de 1 hora).";
  } else if (slaText !== "") {
    const num = Number(slaText.replace(",", "."));
    if (!Number.isFinite(num)) errors.slaHours = "Informe o prazo em horas inteiras (mínimo de 1 hora).";
    else if (num < 1) errors.slaHours = "O prazo deve ser de pelo menos 1 hora.";
    else if (!Number.isInteger(num)) errors.slaHours = "Informe o prazo em horas inteiras (mínimo de 1 hora).";
    else if (num > MAX_SQL_INT) errors.slaHours = "Informe um prazo válido.";
    else slaHours = num;
  }

  const costText = draft.estimatedCost.trim();
  if (draft.badEstimatedCost) {
    errors.estimatedCost = "Informe um valor válido para o custo estimado.";
  } else if (costText !== "") {
    const num = Number(costText.replace(",", "."));
    if (!Number.isFinite(num)) errors.estimatedCost = "Informe um valor válido para o custo estimado.";
    else if (num < 0 || costText.startsWith("-")) errors.estimatedCost = "O custo estimado não pode ser negativo.";
    else estimatedCost = num === 0 ? 0 : num;
  }

  if (errors.odometer || errors.slaHours || errors.estimatedCost) return { ok: false, errors };
  return { ok: true, value: { odometerKm, slaHours, estimatedCost }, errors };
}

export interface OrderDetailMetric {
  key: "odometer" | "sla" | "estimated_cost";
  label: string;
  value: string;
}

/** Odômetro, prazo e custo estimado no cabeçalho do detalhe: só entram quando existem (> 0). */
export function orderDetailMetrics(order: Pick<ServiceOrderItem, "odometer_km" | "sla_hours" | "estimated_cost">): OrderDetailMetric[] {
  const metrics: OrderDetailMetric[] = [];
  if (order.odometer_km > 0) {
    metrics.push({ key: "odometer", label: "ODÔMETRO", value: `${new Intl.NumberFormat("pt-BR").format(order.odometer_km)} km` });
  }
  if (order.sla_hours > 0) {
    metrics.push({ key: "sla", label: "PRAZO", value: plural(order.sla_hours, "hora") });
  }
  if (order.estimated_cost > 0) {
    metrics.push({ key: "estimated_cost", label: "CUSTO ESTIMADO", value: formatCurrency(order.estimated_cost) });
  }
  return metrics;
}

/** Nome da não conformidade na tela: usa o enunciado da questão quando vier; senão humaniza o código. */
export function ncDisplayLabel(nc: Pick<Nonconformity, "item_code" | "item_label">): string {
  const label = nc.item_label?.trim();
  return label ? label : humanizeCode(nc.item_code);
}

/** Título da nota da não conformidade conforme a situação. */
export function ncNoteHeading(status: Nonconformity["status"]): string {
  if (status === "resolved") return "Como foi resolvida";
  if (status === "dismissed") return "Motivo do descarte";
  return "Observação";
}

/** Exige texto descrevendo como a não conformidade foi resolvida antes de enviar ao servidor. */
export function validateNcResolutionNote(note: string): string | undefined {
  return note.trim().length > 0 ? undefined : "Informe como a não conformidade foi resolvida.";
}

export const NC_EMPTY_DRIVER_REPORT = "O motorista não descreveu o problema.";

export interface NcChecklistItemLike {
  item_code: string;
  value_text?: string | null;
  value_json?: Record<string, unknown> | null;
  masked?: boolean;
  confidential?: boolean;
}

export interface NcTemplateSchemaLike {
  sections?: readonly {
    items?: readonly {
      code: string;
      config?: {
        appointments?: readonly { code: string; label: string }[];
      } | null;
    }[];
  }[];
}

export interface NcOriginSummary {
  driverReport?: string;
  resolutionNote?: string;
}

/**
 * Extrai da resposta da questão do checklist o relato que o motorista escreveu em "Descreva o problema"
 * (tanto em `value_text` quanto nos apontamentos não conformes de `os_appointment`). Respostas sigilosas ficam de fora.
 */
export function extractNcDriverReport(
  items: readonly NcChecklistItemLike[],
  itemCode: string,
  templateSchema?: NcTemplateSchemaLike,
): string | undefined {
  const item = items.find((entry) => entry.item_code === itemCode);
  if (!item || item.masked || item.confidential) return undefined;

  let configured: readonly { code: string; label: string }[] | undefined;
  for (const section of templateSchema?.sections ?? []) {
    const def = section.items?.find((candidate) => candidate.code === itemCode);
    if (def?.config?.appointments) {
      configured = def.config.appointments;
      break;
    }
  }

  const lines: string[] = [];
  if (typeof item.value_text === "string" && item.value_text.trim() !== "") {
    lines.push(item.value_text.trim());
  }
  if (item.value_json && typeof item.value_json === "object") {
    const json = item.value_json;
    if (typeof json.text === "string" && Object.keys(json).length === 1) {
      if (json.text.trim() !== "") lines.push(json.text.trim());
    } else {
      if (Array.isArray(json.appointments)) {
        for (const entry of json.appointments as unknown[]) {
          if (typeof entry !== "object" || entry === null) continue;
          const rec = entry as Record<string, unknown>;
          if (rec.ok !== false) continue;
          const note = typeof rec.note === "string" ? rec.note.trim() : "";
          if (!note) continue;
          const code = typeof rec.code === "string" ? rec.code : "";
          const ownLabel = typeof rec.label === "string" ? rec.label.trim() : "";
          const cfgLabel = configured?.find((ap) => ap.code === code)?.label.trim() ?? "";
          const label = ownLabel || cfgLabel;
          lines.push(label ? `${label}: ${note}` : note);
        }
      }
      if (typeof json.description === "string" && json.description.trim() !== "") {
        lines.push(json.description.trim());
      }
    }
  }

  return lines.length > 0 ? lines.join("\n") : undefined;
}

/** Monta o que a seção "NÃO CONFORMIDADE DE ORIGEM" exibe: relato do motorista e, só quando resolvida, "Como foi resolvida". */
export function buildNcOriginSummary(
  nc: Pick<Nonconformity, "item_code" | "status" | "note">,
  items?: readonly NcChecklistItemLike[],
  templateSchema?: NcTemplateSchemaLike,
): NcOriginSummary {
  const driverReport = items ? extractNcDriverReport(items, nc.item_code, templateSchema) : undefined;
  const savedNote = nc.note?.trim();
  const resolutionNote = nc.status === "resolved" && savedNote ? savedNote : undefined;
  return { driverReport, resolutionNote };
}

/** Não conformidades abertas e sem O.S. do ativo escolhido. */
export function filterAvailableNcs<T extends Pick<Nonconformity, "id" | "vehicle_id" | "status" | "work_order_id">>(
  ncs: readonly T[],
  vehicleId: string,
  orders: readonly Pick<ServiceOrderItem, "nc_id">[] = [],
): T[] {
  if (!vehicleId) return [];
  const linkedIds = new Set<string>();
  for (const order of orders) {
    if (order.nc_id) linkedIds.add(order.nc_id);
  }
  const seen = new Set<string>();
  return ncs.filter((nc) => {
    if (seen.has(nc.id)) return false;
    if (nc.vehicle_id !== vehicleId || nc.status !== "open" || nc.work_order_id || linkedIds.has(nc.id)) return false;
    seen.add(nc.id);
    return true;
  });
}

export interface SubmitLock {
  readonly locked: boolean;
  run<T>(fn: () => Promise<T>): Promise<T | undefined>;
}

/** Trava síncrona contra segundo clique ou Enter no mesmo quadro, antes de o estado de envio atualizar. */
export function createSubmitLock(): SubmitLock {
  let active = false;
  return {
    get locked() {
      return active;
    },
    async run<T>(fn: () => Promise<T>): Promise<T | undefined> {
      if (active) return undefined;
      active = true;
      try {
        return await fn();
      } finally {
        active = false;
      }
    },
  };
}

/** Soma o que o texto de "Aberto em / Concluído em" precisa mostrar. */
export function appointmentDates(item: Pick<ServiceOrderAppointment, "opened_at" | "resolved_at">): { label: string; iso: string }[] {
  const out = [{ label: "Aberto em:", iso: item.opened_at }];
  if (item.resolved_at) out.push({ label: "Concluído em:", iso: item.resolved_at });
  return out;
}

// ---------- Cartão do quadro ----------

export interface CardMark { key: "app" | "sos" | "cancelled"; label: string; title: string }

/** Marcas do cartão que o servidor entrega: APP, SOS e Cancelada, com o texto literal da dica. */
export function cardMarks(card: Pick<KanbanCard, "origin" | "sos" | "cancelled">): CardMark[] {
  const marks: CardMark[] = [];
  if (card.origin === "app") marks.push({ key: "app", label: "APP", title: "Ordem de Serviço aberta pelo aplicativo" });
  if (card.sos) marks.push({ key: "sos", label: "SOS", title: "Atendimento SOS" });
  if (card.cancelled) marks.push({ key: "cancelled", label: "Cancelada", title: "Ordem de Serviço Cancelada" });
  return marks;
}

/** As mesmas marcas, a partir da O.S. (o detalhe e a lista usam a O.S., não o cartão). */
export function orderMarks(order: Pick<ServiceOrderItem, "origin" | "sos" | "step">): CardMark[] {
  return cardMarks({ origin: order.origin, sos: order.sos, cancelled: order.step === "cancelled" });
}

/** "2 de 5 abertos" ou "Sem apontamentos". */
export function appointmentCountLabel(open: number, total: number): string {
  if (total <= 0) return "Sem apontamentos";
  return `${open} de ${total} ${open === 1 ? "aberto" : "abertos"}`;
}

/** Id da O.S. a partir do id do cartão ("os:<id>"); cartão de não conformidade sem O.S. devolve undefined. */
export function cardOrderId(card: Pick<KanbanCard, "id">): string | undefined {
  return card.id.startsWith("os:") && card.id.length > 3 ? card.id.slice(3) : undefined;
}

/** Cartão de O.S. cancelada ou concluída não é movido pelo quadro. */
export function cardCanMove(card: Pick<KanbanCard, "cancelled" | "id">, canOperate: boolean): boolean {
  return canOperate && !card.cancelled;
}

// ---------- Endereço do detalhe ----------

const OS_TAB_PREFIX = "os:";

/** O detalhe usa o parâmetro `tab` do endereço (o roteador só conhece os parâmetros do AppSearch). */
export function osTabValue(id: string): string {
  return `${OS_TAB_PREFIX}${id}`;
}

export function osIdFromTab(tab: string | undefined): string | undefined {
  if (!tab || !tab.startsWith(OS_TAB_PREFIX)) return undefined;
  const id = tab.slice(OS_TAB_PREFIX.length).trim();
  return id.length > 0 ? id : undefined;
}

// ---------- Papéis ----------

/** Papéis que operam O.S. (o servidor recusa o resto): administrador e gestor. */
export function canOperateOrders(memberships: readonly { role: string }[] | undefined): boolean {
  return (memberships ?? []).some((membership) => membership.role === "tenant_admin" || membership.role === "partner_admin" || membership.role === "manager");
}

// ---------- Tempo ----------

/** "12 min", "5 h 20 min", "2 d 3 h". Datas inválidas ou no futuro viram "0 min". */
export function formatElapsed(fromIso: string, now: Date): string {
  const from = new Date(fromIso).getTime();
  const totalMinutes = Number.isFinite(from) ? Math.max(0, Math.floor((now.getTime() - from) / 60_000)) : 0;
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return hours > 0 ? `${days} d ${hours} h` : `${days} d`;
  if (hours > 0) return minutes > 0 ? `${hours} h ${minutes} min` : `${hours} h`;
  return `${minutes} min`;
}

/** Horas decorridas desde a abertura da O.S. (0 se a data for inválida). */
export function elapsedHours(fromIso: string, now: Date): number {
  const from = new Date(fromIso).getTime();
  return Number.isFinite(from) ? Math.max(0, (now.getTime() - from) / 3_600_000) : 0;
}

/**
 * Média, em horas, do tempo que as O.S. corretivas abertas estão na fila, contado da abertura de cada uma.
 * Não é tempo de reparo concluído: é a idade média do que ainda está aberto. `undefined` sem O.S. abertas.
 */
export function averageOpenAgeHours(orders: readonly Pick<ServiceOrderItem, "kind" | "step" | "started_at">[], now: Date): number | undefined {
  const open = orders.filter((order) => order.kind === "corrective" && !orderIsClosed(order));
  if (open.length === 0) return undefined;
  return open.reduce((sum, order) => sum + elapsedHours(order.started_at, now), 0) / open.length;
}

// ---------- Metas das etapas ----------

export type DurationUnit = "days" | "hours" | "minutes";
export const DURATION_UNIT_LABELS: Record<DurationUnit, string> = { days: "Dias", hours: "Horas", minutes: "Minutos" };
const UNIT_MINUTES: Record<DurationUnit, number> = { days: 1440, hours: 60, minutes: 1 };

/** Escolhe a maior unidade que divide os minutos sem sobra (120 min -> 2 Horas). */
export function minutesToField(minutes: number | null): { value: string; unit: DurationUnit } {
  if (minutes === null || !Number.isFinite(minutes) || minutes <= 0) return { value: "", unit: "hours" };
  for (const unit of ["days", "hours", "minutes"] as const) {
    if (minutes % UNIT_MINUTES[unit] === 0) return { value: String(minutes / UNIT_MINUTES[unit]), unit };
  }
  return { value: String(minutes), unit: "minutes" };
}

/** Converte o campo digitado em minutos. Vazio = sem meta (null); inválido = undefined. */
export function fieldToMinutes(value: string, unit: DurationUnit): number | null | undefined {
  const text = value.trim();
  if (text === "") return null;
  const number = Number(text.replace(",", "."));
  if (!Number.isFinite(number) || number <= 0) return undefined;
  const minutes = Math.round(number * UNIT_MINUTES[unit]);
  return minutes > 0 ? minutes : undefined;
}

/** "2 h", "1 d", "45 min", "1 d 4 h". */
export function formatMinutes(minutes: number): string {
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days} d`);
  if (hours > 0) parts.push(`${hours} h`);
  if (rest > 0 && days === 0) parts.push(`${rest} min`);
  return parts.length > 0 ? parts.join(" ") : "0 min";
}

export interface StepDraft { step: ServiceOrderStep; title: string; slaValue: string; slaUnit: DurationUnit; wip: string }

export function draftsFromSettings(settings: readonly StepSetting[]): StepDraft[] {
  return settings.map((setting) => {
    const field = minutesToField(setting.sla_minutes);
    return { step: setting.step, title: setting.title, slaValue: field.value, slaUnit: field.unit, wip: setting.wip_limit === null ? "" : String(setting.wip_limit) };
  });
}

/** Valida e converte o formulário nas linhas do PUT. Devolve a mensagem do primeiro erro, se houver. */
export function settingsFromDrafts(drafts: readonly StepDraft[]): { ok: true; settings: StepSettingInput[] } | { ok: false; message: string } {
  const settings: StepSettingInput[] = [];
  for (const draft of drafts) {
    const sla = fieldToMinutes(draft.slaValue, draft.slaUnit);
    if (sla === undefined) return { ok: false, message: `Meta da etapa ${draft.title}: informe um número maior que zero ou deixe vazio.` };
    const wipText = draft.wip.trim();
    let wip: number | null = null;
    if (wipText !== "") {
      const number = Number(wipText);
      if (!Number.isInteger(number) || number <= 0) return { ok: false, message: `Vagas da etapa ${draft.title}: informe um número inteiro maior que zero ou deixe vazio.` };
      wip = number;
    }
    settings.push({ step: draft.step, sla_minutes: sla, wip_limit: wip });
  }
  return { ok: true, settings };
}

// ---------- Filtros de Serviços ----------

export interface ServiceFilterState {
  sort: ServiceOrderSort;
  overdue: boolean;
  sos: boolean;
  criticality?: Criticality;
  kind?: "corrective" | "preventive";
  origin?: ServiceOrderOrigin;
  responsibleId?: string;
  executorId?: string;
  unitId?: string;
  q: string;
}

export const DEFAULT_SERVICE_FILTERS: ServiceFilterState = { sort: "created_desc", overdue: false, sos: false, q: "" };

/** Converte o estado da tela nos parâmetros da API; a filial do topo vale quando não há filial própria. */
export function toServiceOrderFilters(state: ServiceFilterState, topUnitId?: string): ServiceOrderFilters {
  const q = state.q.trim();
  return {
    sort: state.sort, kind: state.kind, criticality: state.criticality, origin: state.origin,
    responsible_id: state.responsibleId, executor_id: state.executorId, unit_id: state.unitId ?? topUnitId,
    sos: state.sos || undefined, overdue: state.overdue || undefined, q: q || undefined,
  };
}

export function hasActiveServiceFilters(state: ServiceFilterState): boolean {
  return state.overdue || state.sos || state.q.trim() !== "" || [state.criticality, state.kind, state.origin, state.responsibleId, state.executorId, state.unitId].some((value) => value !== undefined)
    || state.sort !== DEFAULT_SERVICE_FILTERS.sort;
}

// ---------- Oficinas ----------

/** Distância só aparece se alguém a informou (0 quer dizer "não informada"). */
export function centerDistanceLabel(center: { distance_km: number }, format: (value: number, digits: number) => string): string | undefined {
  return center.distance_km > 0 ? `${format(center.distance_km, 1)} km` : undefined;
}

/** Nota só aparece se alguém a informou (0 quer dizer "sem nota"). */
export function centerHasRating(center: { rating: number }): boolean {
  return center.rating > 0;
}

// ---------- Vincular ou criar nova ----------

const CLOSED_STEPS: ServiceOrderStep[] = ["completed", "cancelled"];

/** A O.S. corretiva aberta mais antiga do ativo (a mesma regra do servidor para a pergunta de vínculo). */
export function findOpenCorrective(orders: readonly ServiceOrderItem[], vehicleId: string): ServiceOrderItem | undefined {
  return orders
    .filter((order) => order.vehicle_id === vehicleId && order.kind === "corrective" && !CLOSED_STEPS.includes(order.step))
    .sort((a, b) => (a.created_at ?? a.started_at).localeCompare(b.created_at ?? b.started_at) || a.code.localeCompare(b.code))[0];
}

// ---------- Mensagens de erro ----------

/** Texto do erro para o usuário: o servidor já manda a frase em português nos erros de regra (400, 403, 404, 409). */
export function osErrorMessage(error: unknown, fallback = "Não foi possível concluir a ação."): string {
  if (error instanceof OpsHttpError && [400, 403, 404, 409, 422].includes(error.status) && error.message.trim() !== "" && !/^HTTP \d+$/.test(error.message)) {
    return error.message;
  }
  if (error instanceof OpsHttpError) return friendlyError(new ApiError(error.status), { fallback });
  return friendlyError(error, { fallback });
}

/**
 * Recusa de categoria do servidor ("Categoria inválida. Escolha uma das categorias cadastradas..."): devolve a frase para
 * aparecer perto do campo Categoria; qualquer outro erro devolve undefined e segue o aviso geral.
 */
export function categoryErrorText(error: unknown): string | undefined {
  if (!(error instanceof OpsHttpError) || error.status !== 400) return undefined;
  return /categoria inv[aá]lida/i.test(error.message) ? error.message : undefined;
}

export interface AuctionView { open: boolean; candidates: { id: string; name: string }[]; accepted_by: string; can_accept: boolean }

/** O que mostrar do leilão da O.S.: só aparece enquanto está aberto; o botão Aceitar só quando o servidor diz que a pessoa pode. */
export function auctionPanel(auction: AuctionView | undefined): { visible: boolean; canAccept: boolean; candidateNames: string } {
  if (!auction?.open) return { visible: false, canAccept: false, candidateNames: "" };
  return { visible: true, canAccept: auction.can_accept, candidateNames: auction.candidates.map((candidate) => candidate.name).join(", ") };
}

/** "Criar O.S." pela não conformidade: o 409 quer dizer que ela já tem O.S. (ou já não está aberta). */
export function workOrderFromNcErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 409) {
    return "Esta não conformidade já tem uma O.S. (ou já não está aberta). Atualize a tela e procure a O.S. no quadro.";
  }
  return friendlyError(error, { fallback: "Não foi possível criar a O.S." });
}

// ---------- Histórico ----------

export const HISTORY_KIND_LABELS: Record<string, string> = {
  created: "O.S. aberta", step_changed: "Mudança de etapa", cancelled: "Cancelamento", linked: "Vinculada a outra O.S.",
  link_kept: "Mantida como nova O.S.", updated: "Dados alterados", appointment_added: "Apontamento adicionado",
  appointment_status: "Situação do apontamento", appointment_updated: "Apontamento alterado",
  ...WORKSHOP_HISTORY_LABELS,
};

export function historyKindLabel(kind: string): string {
  return HISTORY_KIND_LABELS[kind] ?? kind.replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase());
}

/** Traduz um valor de etapa ou de situação de apontamento que veio no histórico; desconhecido volta como veio. */
export function historyValueLabel(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (value in STEP_LABELS) return STEP_LABELS[value as ServiceOrderStep];
  if (value in APPOINTMENT_BADGE_LABELS) return APPOINTMENT_BADGE_LABELS[value as AppointmentStatus];
  return value;
}
