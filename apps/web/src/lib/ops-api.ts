import { API_URL, getActiveTenant, getCsrfToken, notifyIfSessionEnded, withActiveTenantHeaders } from "./api";
import { ignore } from "./ignore";
import { isModuleDisabledProblem, MODULE_DISABLED_MESSAGE } from "./module-disabled";

/** Erro de uma chamada de operação: `message` é o texto que o servidor mandou (em português). */
export class OpsHttpError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
    this.name = "OpsHttpError";
  }
}

/**
 * Motivo do erro de uma rota /ops. As rotas do pacote ops respondem `{ "error": "..." }`; as que passam
 * pelo middleware comum (função desligada na Central de controle, falta de permissão) respondem no
 * formato padrão `{ type, title, detail }`. Antes só o primeiro formato era lido e o segundo virava
 * "HTTP 403", escondendo o motivo.
 */
export function opsErrorMessage(status: number, body: unknown): string {
  if (isModuleDisabledProblem(body)) return MODULE_DISABLED_MESSAGE;
  if (typeof body === "object" && body !== null) {
    const record = body as { error?: unknown; detail?: unknown; title?: unknown };
    for (const candidate of [record.error, record.detail, record.title]) {
      if (typeof candidate === "string" && candidate.trim() !== "") return candidate;
    }
  }
  return `HTTP ${status}`;
}

export type Criticality = "low" | "medium" | "high" | "urgent";
export type Complexity = "low" | "medium" | "high";
export type ServiceOrderOrigin = "internal" | "app" | "external";
export type ServiceOrderStep = "open" | "in_progress" | "waiting_parts" | "waiting_approval" | "completed" | "cancelled";
export type AppointmentStatus = "unresolved" | "in_resolution" | "awaiting_validation" | "resolved" | "no_action_needed" | "archived";
export type AppointmentCounts = Record<AppointmentStatus, number>;

export interface KanbanColumn {
  id: string;
  title: string;
  position: number;
  /** Etapa da O.S. que a coluna representa. */
  step: ServiceOrderStep;
  /** Meta de tempo na coluna, em minutos. Nulo = o administrador ainda não configurou. */
  sla_minutes: number | null;
  /** Limite de cartões da coluna. Nulo = sem limite configurado. */
  wip_limit: number | null;
}

export interface KanbanComment {
  id: string;
  author_name: string;
  body: string;
  mentions: string[];
  created_at: string;
}

export interface KanbanCard {
  /** "os:<id da O.S.>" ou "nc:<id da não conformidade>" (cartão de não conformidade ainda sem O.S.). */
  id: string;
  board_id: string;
  column_id: string;
  vehicle_id: string;
  vehicle_plate: string;
  unit_id: string;
  unit_name: string;
  title: string;
  description: string;
  criticality: Criticality | null;
  /** Só existe quando há O.S. */
  sla_due_at?: string;
  sla_breached: boolean;
  /** Categorias dos apontamentos. */
  tags: string[];
  /** Responsável real da O.S. (vazio quando ninguém foi indicado). */
  assignee_name: string;
  executor_name?: string;
  kind?: "corrective" | "preventive";
  workshop_name?: string;
  sos: boolean;
  cancelled: boolean;
  origin?: ServiceOrderOrigin;
  appointments_open: number;
  appointments_total: number;
  /** Código da O.S. (ex.: OS-2026-0001). */
  work_order_id?: string;
  nc_id?: string;
  comments: KanbanComment[];
  entered_stage_at: string;
  created_at: string;
}

export interface KanbanBoard {
  id: string;
  tenant_id: string;
  name: string;
  description: string;
  kind: "maintenance" | "preventive" | "inspection" | "logistics" | "stock";
  columns: KanbanColumn[];
  cards: KanbanCard[];
}

export interface OffenderMetric {
  subject_id: string;
  subject_label: string;
  unit_name: string;
  category: string;
  nonconformity_count: number;
  avg_delay_hours: number;
  mttr_hours: number;
  recurrent_count: number;
}

export interface StepSetting {
  step: ServiceOrderStep;
  column_id: string;
  title: string;
  sla_minutes: number | null;
  wip_limit: number | null;
}

export interface StepSettingInput {
  step: ServiceOrderStep;
  sla_minutes: number | null;
  wip_limit: number | null;
}

export interface ServiceOrderItem {
  id: string;
  code: string;
  parent_id?: string;
  vehicle_id: string;
  vehicle_plate: string;
  unit_id: string;
  unit_name: string;
  kind: "corrective" | "preventive";
  category: string;
  step: ServiceOrderStep;
  title: string;
  workshop_id: string;
  workshop_name: string;
  odometer_km: number;
  estimated_cost: number;
  actual_cost: number;
  sla_hours: number;
  started_at: string;
  completed_at?: string;
  checklist_id?: string;
  nc_id?: string;
  external_token?: string;
  children_count: number;
  chat_messages: { id: string; sender: string; role: string; text: string; created_at: string }[];
  criticality: Criticality | null;
  complexity: Complexity | null;
  origin: ServiceOrderOrigin;
  responsible_id?: string;
  responsible_name?: string;
  executor_id?: string;
  executor_name?: string;
  sos: boolean;
  note?: string;
  created_by?: string;
  created_at?: string;
  cancelled_at?: string;
  cancelled_by?: string;
  cancel_reason?: string;
  pending_link_to?: string;
  merged_into_id?: string;
  categories: string[];
  appointment_counts: AppointmentCounts;
  /** Não resolvidos + em progresso + aguardando validação. */
  appointments_open: number;
  /** Todos menos os arquivados. */
  appointments_total: number;
}

export interface ServiceOrderAppointment {
  id: string;
  service_order_id: string;
  name: string;
  description?: string;
  category: string;
  status: AppointmentStatus;
  critical: boolean;
  complementary: boolean;
  resolution?: string;
  previous_status?: AppointmentStatus;
  checklist_id?: string;
  checklist_item_code?: string;
  nc_id?: string;
  opened_at: string;
  resolved_at?: string;
  archived_at?: string;
  archived_by?: string;
  created_by?: string;
  created_at: string;
  updated_at: string;
}

export interface ServiceOrderHistoryEntry {
  id: string;
  kind: string;
  from?: string;
  to?: string;
  detail?: string;
  appointment_id?: string;
  actor_id?: string;
  actor_name?: string;
  created_at: string;
}

export interface ServiceOrderDetail {
  order: ServiceOrderItem;
  appointments: ServiceOrderAppointment[];
  checklist: { id: string; template_name: string; completed_at: string } | null;
  children: ServiceOrderItem[];
  /** Preenchido quando há a pergunta "vincular a O.S. existente ou criar nova" pendente. */
  open_order: ServiceOrderItem | null;
  history: ServiceOrderHistoryEntry[];
}

export interface AppointmentInput {
  name: string;
  description?: string;
  category: string;
  critical?: boolean;
}

export type ServiceOrderSort = "created_desc" | "created_asc" | "code" | "criticality";

export interface ServiceOrderFilters {
  kind?: "corrective" | "preventive";
  step?: ServiceOrderStep;
  criticality?: Criticality;
  origin?: ServiceOrderOrigin;
  responsible_id?: string;
  executor_id?: string;
  unit_id?: string;
  vehicle_id?: string;
  sos?: boolean;
  overdue?: boolean;
  q?: string;
  sort?: ServiceOrderSort;
}

export interface ServiceOrderPatch {
  criticality?: Criticality | null;
  complexity?: Complexity | null;
  responsible_id?: string | null;
  executor_id?: string | null;
  sos?: boolean;
  title?: string;
  note?: string | null;
  sla_hours?: number;
}

export interface AppointmentPatch {
  status?: AppointmentStatus;
  resolution?: string;
  name?: string;
  description?: string;
  category?: string;
  critical?: boolean;
}

export type ServiceOrderCreateInput = Partial<Omit<ServiceOrderItem, "appointment_counts" | "categories">> & { appointments?: AppointmentInput[] };

/** Monta a query string das O.S.: só entram os filtros preenchidos. */
export function serviceOrderQueryString(filters: ServiceOrderFilters = {}): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || value === null || value === "" || value === false) continue;
    params.set(key, value === true ? "true" : String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

export interface ServiceCenter {
  id: string;
  name: string;
  cnpj: string;
  city: string;
  state: string;
  lat: number;
  lng: number;
  distance_km: number;
  rating: number;
  segments: string[];
  active_orders: number;
  capacity_boxes: number;
  phone: string;
  homologated: boolean;
}

export interface Distributor {
  id: string;
  name: string;
  cnpj: string;
  city: string;
  state: string;
  lat: number;
  lng: number;
  distance_km: number;
  rating: number;
  categories: string[];
  lead_days: number;
  on_time_pct: number;
  warranty_open: number;
  homologated_since: string;
}

export interface PreventivePlan {
  id: string;
  name: string;
  vehicle_kind: "tractor" | "trailer" | "light";
  brand_model: string;
  interval_km: number;
  interval_hours: number;
  interval_days: number;
  warning_km: number;
  sequence_steps: { order: number; label: string; multiplier: number; checklist_template_name: string; items_count: number }[];
  active_vehicles: number;
  enabled: boolean;
}

export interface PreventiveCalculator {
  id: string;
  name: string;
  plan_id: string;
  plan_name: string;
  trigger_mode: "odometer" | "hour_meter" | "calendar" | "hybrid";
  auto_open_os: boolean;
  enabled: boolean;
  last_run_at: string;
  evaluated_vehicles: number;
  triggered_count: number;
}

export interface PreventiveStatusRow {
  vehicle_id: string;
  vehicle_plate: string;
  fleet_number: string;
  unit_name: string;
  plan_name: string;
  current_km: number;
  /** Nulos quando o ativo não tem preventiva concluída registrada (ou o plano não usa KM). */
  last_service_km: number | null;
  next_service_km: number | null;
  remaining_km: number | null;
  /** Datas no formato AAAA-MM-DD; nulas quando não há base para calcular. */
  last_service_date: string | null;
  next_service_date: string | null;
  remaining_days: number | null;
  status: "em_dia" | "proxima" | "vencida" | "sem_historico";
  /** Qual intervalo decidiu a situação: o de KM, o de tempo ou os dois (empate). Vazio sem histórico. */
  decided_by: "km" | "tempo" | "km_e_tempo" | "";
  next_step_label: string;
}

export interface PartCatalogItem {
  id: string;
  sku: string;
  name: string;
  category: string;
  brand: string;
  unit_cost: number;
  sla_hours: number;
  supplier_name: string;
  abc_curve: "A" | "B" | "C";
  nc_category_code: string;
}

export interface PartRequestItem {
  id: string;
  code: string;
  part_id: string;
  part_name: string;
  part_sku: string;
  vehicle_id: string;
  vehicle_plate: string;
  unit_id: string;
  unit_name: string;
  quantity: number;
  unit_cost: number;
  total_cost: number;
  status: "pending" | "approved" | "received" | "rejected";
  work_order_code?: string;
  created_at: string;
}

export interface StockInventoryItem {
  id: string;
  part_id: string;
  sku: string;
  name: string;
  unit_id: string;
  unit_name: string;
  aisle: string;
  shelf: string;
  bin: string;
  abc_curve: "A" | "B" | "C";
  balance: number;
  reserved: number;
  minimum: number;
  reorder_point: number;
  unit_cost: number;
  qr_code: string;
  label_printed_at?: string;
}

export interface StockMovement {
  id: string;
  stock_item_id: string;
  part_name: string;
  sku: string;
  unit_name: string;
  kind: "in" | "out" | "reserve" | "transfer" | "adjust";
  stage: "requested" | "separated" | "dispatched" | "applied";
  quantity: number;
  vehicle_plate?: string;
  work_order_code?: string;
  actor_name: string;
  occurred_at: string;
}

export interface AcquisitionQuoteCell {
  supplier_id: string;
  supplier_name: string;
  item_id: string;
  unit_price: number;
  lead_days: number;
  brand_offered: string;
  in_stock: boolean;
  selected?: boolean;
}

export interface AcquisitionOrder {
  id: string;
  code: string;
  title: string;
  unit_id: string;
  unit_name: string;
  vehicle_id?: string;
  vehicle_plate?: string;
  work_order_code?: string;
  phase: "1_regulation" | "2_quoting" | "3_technical_approval" | "4_purchase_orders" | "5_completed";
  priority: "normal" | "urgent" | "critical_aog";
  created_at: string;
  items: { id: string; part_id: string; sku: string; name: string; quantity: number; reference_price: number }[];
  quotes: AcquisitionQuoteCell[];
  chats: { id: string; channel: "supplier" | "internal" | "approver"; author: string; message: string; created_at: string }[];
  purchase_order_code?: string;
  nf_number?: string;
  nf_key?: string;
}

export interface BestMixAllocation {
  item_id: string;
  item_name: string;
  quantity: number;
  supplier_id: string;
  supplier_name: string;
  unit_price: number;
  total_price: number;
  lead_days: number;
}

export interface Company { id: string; name: string; trade_name: string; cnpj: string }
export interface Department {
  id: string; company_id?: string; company_name: string; code: string; name: string;
  manager_name: string; entra_group_name: string; can_reveal_confidential: boolean;
}
export interface Sector {
  id: string; department_id?: string; department_name: string; unit_id?: string; unit_name: string;
  code: string; name: string; supervisor_name: string; sla_minutes: number;
}

export interface AcquisitionInvite {
  id: string;
  acquisition_id: string;
  supplier_name: string;
  distributor_id?: string;
  token: string;
  revoked: boolean;
  created_at: string;
}

export interface BestMixResult {
  acquisition_id: string;
  reference_total: number;
  quoted_reference_total: number;
  /** Itens com proposta E com preço de referência informado: só eles entram na economia. */
  savings_item_count: number;
  item_count: number;
  quoted_item_count: number;
  lowest_price_mix: { total: number; max_lead_days: number; savings: number; savings_pct: number; allocations: BestMixAllocation[] };
  fastest_delivery_mix: { total: number; max_lead_days: number; savings: number; allocations: BestMixAllocation[] };
  single_supplier_best: { supplier_id: string; supplier_name: string; total: number; max_lead_days: number };
}

export interface BudgetApproval {
  id: string;
  code: string;
  work_order_code: string;
  vehicle_plate: string;
  workshop_name: string;
  total_parts: number;
  total_labor: number;
  total_amount: number;
  status: "pending_approval" | "approved" | "contested" | "rejected";
  requires_2fa: boolean;
  external_token: string;
  created_at: string;
}

export interface RobotNode {
  node_key: string;
  node_kind: "trigger" | "condition" | "action";
  type: string;
  label: string;
  config: Record<string, unknown>;
  parent_keys: string[];
  children_keys: string[];
}

export type RobotTriggerType = "nc_critical_to_os" | "stock_replenishment" | "overdue_os_alert";

export interface AutomationRobot {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  trigger_type: RobotTriggerType;
  trigger_summary: string;
  runs_count: number;
  last_run_at: string;
  last_status: "" | "success" | "skipped" | "failed";
  nodes: RobotNode[];
}

export interface RobotRunResult {
  robot: AutomationRobot;
  executed: boolean;
  affected: number;
  detail: string;
}

export interface FinancialInvoice {
  id: string;
  nf_number: string;
  nf_series: string;
  access_key: string;
  supplier_name: string;
  unit_name: string;
  work_order_code: string;
  budget_code: string;
  acquisition_code?: string;
  os_amount: number;
  budget_amount: number;
  nf_amount: number;
  divergence_amount: number;
  match_status: "matched" | "divergent" | "pending_nf" | "reconciled";
  issued_at: string;
  due_at: string;
  unit_id?: string;
  service_order_id?: string;
}

export interface DriverRecord {
  id: string;
  name: string;
  cpf_masked: string;
  cnh_number: string;
  cnh_category: string;
  cnh_expires_at: string;
  unit_name: string;
  phone: string;
  status: "active" | "blocked" | "inactive";
  score: number;
  inspections_count: number;
  /** Ficha do condutor (o RG só volta mascarado). Condutor antigo pode vir sem e-mail. */
  email?: string;
  whatsapp?: string;
  rg_masked?: string;
  address?: string;
  address_complement?: string;
}

export interface CustomFieldDef {
  id: string;
  code: string;
  label: string;
  entity: "vehicle" | "checklist" | "service_order" | "driver";
  group_name: string;
  field_type: "TEXT" | "NUMERIC" | "DECIMAL" | "CURRENCY" | "DATETIME" | "SINGLE_CHOICE" | "MULTIPLE_CHOICE" | "BOOLEAN";
  required: boolean;
  options: string[];
  auto_updated_by_question?: string;
}

export interface CommTemplate {
  id: string;
  name: string;
  channel: "email" | "sms" | "push" | "whatsapp" | "webhook";
  event_trigger: string;
  subject: string;
  body_template: string;
  variables: string[];
  updated_at: string;
}

export interface BulkUploadJob {
  id: string;
  entity: "vehicles" | "drivers" | "parts" | "stock" | "preventive_plans";
  filename: string;
  total_rows: number;
  processed_rows: number;
  error_rows: number;
  status: "completed" | "processing" | "failed";
  created_at: string;
}

export type ImportEntity = "vehicles" | "drivers";

export interface ImportRowError {
  line: number;
  message: string;
}

export interface ImportResult {
  job: BulkUploadJob;
  errors: ImportRowError[];
}

export interface VisualAiModel {
  id: string;
  name: string;
  category: string;
  version: string;
  precision_pct: number;
  recall_pct: number;
  inspections_analyzed: number;
  anomalies_detected: number;
  auto_block_on_critical: boolean;
  status: "active" | "training" | "disabled";
  provider: string;
  nc_category_id?: string;
  nc_category_label?: string;
  last_run_at?: string;
}

export interface NCCategoryOption {
  id: string;
  code: string;
  label: string;
}

export interface ModelAnalysisReport {
  model_id: string;
  model_name: string;
  category_label: string;
  total_open: number;
  critical: number;
  high: number;
  medium: number;
  low: number;
  affected_vehicles: number;
  top_vehicles: { plate: string; count: number }[];
  criticals: { plate: string; item_code: string }[];
  auto_block: boolean;
  evaluated_at: string;
}

export interface OperationAnswerFilter {
  field: string;
  operator: "eq" | "neq" | "contains" | "gt" | "gte" | "lt" | "lte" | "between" | "in" | "is_nok";
  value: string;
}

export interface ExternalPortalPayload {
  token: string;
  scope: "checklist_open" | "os_external" | "quote_supplier" | "budget_approval_2fa" | "timeline_preview";
  tenant_name: string;
  title: string;
  subtitle: string;
  status: string;
  expires_at: string;
  requires_2fa: boolean;
  data: Record<string, unknown>;
}

export type BiMetric = "rejection_rate" | "avg_numeric_value" | "nok_count" | "total_count";
export type BiDimension = "unit" | "result" | "severity";

export interface BiDataPoint {
  label: string;
  value: number;
  count: number;
  zscore: number;
  anomaly: boolean;
}

export interface BiAggregateRequest {
  templateVersionId?: string;
  templateId?: string;
  itemCode?: string;
  metric: BiMetric;
  dimension: BiDimension;
  from?: string;
  to?: string;
}

export interface BiAggregateResponse {
  dataPoints: BiDataPoint[];
}

export function computeBestMix(acq: AcquisitionOrder): BestMixResult {
  const referenceTotal = acq.items.reduce((sum, item) => sum + item.reference_price * item.quantity, 0);
  let quotedReferenceTotal = 0;
  let quotedItemCount = 0;
  // Economia só existe contra um preço de referência informado: item sem referência não entra.
  let savingsBase = 0;
  let savingsLowest = 0;
  let savingsFastest = 0;
  let savingsItemCount = 0;
  const lowestAllocations: BestMixAllocation[] = [];
  const fastestAllocations: BestMixAllocation[] = [];

  for (const item of acq.items) {
    const candidates = acq.quotes.filter((q) => q.item_id === item.id);
    const cheapest = [...candidates].sort((a, b) => a.unit_price - b.unit_price || a.lead_days - b.lead_days)[0];
    const fastest = [...candidates].sort((a, b) => a.lead_days - b.lead_days || a.unit_price - b.unit_price)[0];
    if (cheapest) {
      quotedReferenceTotal += item.reference_price * item.quantity;
      quotedItemCount += 1;
      if (item.reference_price > 0) {
        savingsBase += item.reference_price * item.quantity;
        savingsLowest += cheapest.unit_price * item.quantity;
        savingsFastest += (fastest ?? cheapest).unit_price * item.quantity;
        savingsItemCount += 1;
      }
      lowestAllocations.push({
        item_id: item.id,
        item_name: item.name,
        quantity: item.quantity,
        supplier_id: cheapest.supplier_id,
        supplier_name: cheapest.supplier_name,
        unit_price: cheapest.unit_price,
        total_price: cheapest.unit_price * item.quantity,
        lead_days: cheapest.lead_days,
      });
    }
    if (fastest) {
      fastestAllocations.push({
        item_id: item.id,
        item_name: item.name,
        quantity: item.quantity,
        supplier_id: fastest.supplier_id,
        supplier_name: fastest.supplier_name,
        unit_price: fastest.unit_price,
        total_price: fastest.unit_price * item.quantity,
        lead_days: fastest.lead_days,
      });
    }
  }

  const lowestTotal = lowestAllocations.reduce((sum, a) => sum + a.total_price, 0);
  const lowestMaxLead = lowestAllocations.reduce((max, a) => Math.max(max, a.lead_days), 0);
  const fastestTotal = fastestAllocations.reduce((sum, a) => sum + a.total_price, 0);
  const fastestMaxLead = fastestAllocations.reduce((max, a) => Math.max(max, a.lead_days), 0);

  const supplierIds = Array.from(new Set(acq.quotes.map((q) => q.supplier_id)));
  let singleBest = { supplier_id: "", supplier_name: "", total: 0, max_lead_days: 0 };
  let bestSingleTotal = Number.POSITIVE_INFINITY;
  for (const sid of supplierIds) {
    const quotes = acq.quotes.filter((q) => q.supplier_id === sid);
    if (quotes.length === acq.items.length) {
      const total = acq.items.reduce((sum, it) => {
        const q = quotes.find((c) => c.item_id === it.id);
        return sum + (q ? q.unit_price * it.quantity : it.reference_price * it.quantity);
      }, 0);
      const maxLead = quotes.reduce((m, q) => Math.max(m, q.lead_days), 0);
      if (total < bestSingleTotal) {
        bestSingleTotal = total;
        singleBest = { supplier_id: sid, supplier_name: quotes[0]?.supplier_name ?? sid, total, max_lead_days: maxLead };
      }
    }
  }

  // Economia só faz sentido contra o que recebeu proposta e tem preço de referência:
  // item sem cotação ou sem referência não é economia.
  const savings = savingsItemCount > 0 ? Math.max(0, savingsBase - savingsLowest) : 0;
  return {
    acquisition_id: acq.id,
    reference_total: referenceTotal,
    quoted_reference_total: quotedReferenceTotal,
    savings_item_count: savingsItemCount,
    item_count: acq.items.length,
    quoted_item_count: quotedItemCount,
    lowest_price_mix: {
      total: lowestTotal,
      max_lead_days: lowestMaxLead,
      savings,
      savings_pct: savingsBase > 0 ? (savings / savingsBase) * 100 : 0,
      allocations: lowestAllocations,
    },
    fastest_delivery_mix: {
      total: fastestTotal,
      max_lead_days: fastestMaxLead,
      savings: savingsItemCount > 0 ? Math.max(0, savingsBase - savingsFastest) : 0,
      allocations: fastestAllocations,
    },
    single_supplier_best: singleBest,
  };
}

// Módulos com backend relacional real (Serviços/OS e Peças, migration 0015): sem
// fallback fictício. Um erro da API sobe para o ErrorState da página em vez de
// mascarar com dados falsos.
/** Pedido às rotas /ops: use este em clientes de área novos (apps/web/src/lib/ops/<área>-api.ts). */
export async function requestOpsStrict<T>(path: string, init?: RequestInit): Promise<T> {
  const url = `${API_URL}${path}`;
  const headers = withActiveTenantHeaders(init?.headers, url);
  headers.set("Content-Type", "application/json");
  const csrf = getCsrfToken();
  if (csrf && !path.startsWith("/public/") && init?.method && init.method !== "GET" && init.method !== "HEAD") {
    headers.set("X-CSRF-Token", csrf);
  }
  const response = await fetch(url, { ...init, headers, credentials: "include" });
  await notifyIfSessionEnded(response);
  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      detail = opsErrorMessage(response.status, await response.json());
    } catch (error) {
      ignore(error); // resposta sem corpo JSON: mantém detail = HTTP status
    }
    throw new OpsHttpError(detail, response.status);
  }
  return (await response.json()) as T;
}

async function postMultipart<T>(path: string, form: FormData): Promise<T> {
  const url = `${API_URL}${path}`;
  const headers = withActiveTenantHeaders(undefined, url);
  const csrf = getCsrfToken();
  if (csrf) headers.set("X-CSRF-Token", csrf);
  const response = await fetch(url, { method: "POST", headers, body: form, credentials: "include" });
  await notifyIfSessionEnded(response);
  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      detail = opsErrorMessage(response.status, await response.json());
    } catch (error) {
      ignore(error); // resposta sem corpo JSON: mantém detail = HTTP status
    }
    throw new OpsHttpError(detail, response.status);
  }
  return (await response.json()) as T;
}

export interface NlqInterpretation {
  metric: string;
  metricLabel: string;
  dimension: string;
  dimensionLabel: string;
  windowDays: number;
  windowLabel: string;
  from?: string;
  to?: string;
}

export interface NlqDataPoint {
  label: string;
  value: number;
  count: number;
  zscore: number;
  anomaly: boolean;
}

export interface NlqResponse {
  question: string;
  interpretation: NlqInterpretation;
  dataPoints: NlqDataPoint[];
  answer: string;
}

export interface VisionBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface VisionDetection {
  id: string;
  checklistId: string;
  photoId: string;
  itemCode: string;
  modelId?: string;
  provider: string;
  label: string;
  score: number;
  severity: "low" | "medium" | "high" | "critical";
  bbox?: VisionBox;
  status: "pending" | "confirmed" | "rejected";
  ncId?: string;
  createdAt: string;
}

export interface VisionAnalysisReport {
  checklistId: string;
  provider: string;
  photosAnalyzed: number;
  detections: VisionDetection[];
  blocked: boolean;
}

export const opsApi = {
  listBoards: () =>
    requestOpsStrict<{ items: KanbanBoard[]; offenders: OffenderMetric[] }>("/ops/boards"),
  moveCard: (boardId: string, cardId: string, columnId: string) =>
    requestOpsStrict<KanbanCard>(`/ops/boards/${boardId}/cards/${cardId}/move`, {
      method: "POST",
      body: JSON.stringify({ column_id: columnId }),
    }),
  addCardComment: (boardId: string, cardId: string, body: string) =>
    requestOpsStrict<KanbanComment>(`/ops/boards/${boardId}/cards/${cardId}/comments`, {
      method: "POST",
      body: JSON.stringify({ body }),
    }),
  getStepSettings: () =>
    requestOpsStrict<{ settings: StepSetting[] }>("/ops/boards/settings"),
  saveStepSettings: (settings: StepSettingInput[]) =>
    requestOpsStrict<{ settings: StepSetting[] }>("/ops/boards/settings", {
      method: "PUT",
      body: JSON.stringify({ settings }),
    }),
  listServiceOrders: (filters: ServiceOrderFilters = {}) =>
    requestOpsStrict<{ items: ServiceOrderItem[]; service_centers: ServiceCenter[] }>(`/ops/service-orders${serviceOrderQueryString(filters)}`),
  getServiceOrder: (id: string) =>
    requestOpsStrict<ServiceOrderDetail>(`/ops/service-orders/${id}`),
  updateServiceOrder: (id: string, patch: ServiceOrderPatch) =>
    requestOpsStrict<ServiceOrderItem>(`/ops/service-orders/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  cancelServiceOrder: (id: string, reason: string) =>
    requestOpsStrict<ServiceOrderItem>(`/ops/service-orders/${id}/cancel`, { method: "POST", body: JSON.stringify({ reason }) }),
  decideServiceOrderLink: (id: string, action: "link" | "keep") =>
    requestOpsStrict<ServiceOrderItem>(`/ops/service-orders/${id}/link-decision`, { method: "POST", body: JSON.stringify({ action }) }),
  addServiceOrderAppointment: (id: string, input: AppointmentInput) =>
    requestOpsStrict<ServiceOrderAppointment>(`/ops/service-orders/${id}/appointments`, { method: "POST", body: JSON.stringify(input) }),
  updateAppointment: (id: string, patch: AppointmentPatch) =>
    requestOpsStrict<ServiceOrderAppointment>(`/ops/service-order-appointments/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  createServiceCenter: (payload: Partial<ServiceCenter>) =>
    requestOpsStrict<ServiceCenter>("/ops/service-centers", { method: "POST", body: JSON.stringify(payload) }),
  createServiceOrder: (payload: ServiceOrderCreateInput) =>
    requestOpsStrict<ServiceOrderItem>("/ops/service-orders", { method: "POST", body: JSON.stringify(payload) }),
  advanceServiceOrder: (id: string, step: ServiceOrderItem["step"]) =>
    requestOpsStrict<ServiceOrderItem>(`/ops/service-orders/${id}/step`, { method: "POST", body: JSON.stringify({ step }) }),
  listPreventive: () =>
    requestOpsStrict<{
      plans: PreventivePlan[];
      calculators: PreventiveCalculator[];
      ruler: PreventiveStatusRow[];
    }>("/ops/preventive"),
  createPreventivePlan: (payload: Partial<PreventivePlan>) =>
    requestOpsStrict<PreventivePlan>("/ops/preventive/plans", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  executeCalculator: (id: string) =>
    requestOpsStrict<{
      executed: boolean;
      calculator: PreventiveCalculator;
      generated_orders: number;
    }>(`/ops/preventive/calculators/${id}/execute`, { method: "POST" }),
  listPartsAndRequests: () =>
    requestOpsStrict<{ catalog: PartCatalogItem[]; requests: PartRequestItem[] }>("/ops/parts"),
  createPartCatalogItem: (payload: Partial<PartCatalogItem>) =>
    requestOpsStrict<PartCatalogItem>("/ops/parts-catalog", { method: "POST", body: JSON.stringify(payload) }),
  createPartRequest: (payload: { part_id: string; vehicle_id: string; vehicle_plate: string; unit_id?: string; unit_name?: string; quantity: number }) =>
    requestOpsStrict<PartRequestItem>("/ops/parts/requests", { method: "POST", body: JSON.stringify(payload) }),
  listStock: () =>
    requestOpsStrict<{ items: StockInventoryItem[]; movements: StockMovement[] }>("/ops/stock"),
  createStockItem: (payload: Partial<StockInventoryItem>) =>
    requestOpsStrict<StockInventoryItem>("/ops/stock-items", { method: "POST", body: JSON.stringify(payload) }),
  printStockLabels: (itemIds: string[], format: "thermal_zebra" | "a4_sheet") =>
    requestOpsStrict<{ printed: number; format: string; generated_at: string }>("/ops/stock/print-labels", {
      method: "POST",
      body: JSON.stringify({ item_ids: itemIds, format }),
    }),
  generateReplenishmentAcquisition: (unitId?: string) =>
    requestOpsStrict<AcquisitionOrder>("/ops/stock/replenishment", { method: "POST", body: JSON.stringify({ unit_id: unitId ?? "" }) }),
  listAcquisitions: () =>
    requestOpsStrict<{ acquisitions: AcquisitionOrder[]; budgets: BudgetApproval[]; distributors: Distributor[] }>("/ops/acquisitions"),
  createAcquisition: (payload: Partial<AcquisitionOrder>) =>
    requestOpsStrict<AcquisitionOrder>("/ops/acquisitions", { method: "POST", body: JSON.stringify(payload) }),
  addAcquisitionItem: (acqId: string, payload: Partial<AcquisitionOrder["items"][number]>) =>
    requestOpsStrict<AcquisitionOrder>(`/ops/acquisitions/${acqId}/items`, { method: "POST", body: JSON.stringify(payload) }),
  addAcquisitionChat: (acqId: string, channel: AcquisitionOrder["chats"][number]["channel"], author: string, message: string) =>
    requestOpsStrict<AcquisitionOrder>(`/ops/acquisitions/${acqId}/chats`, { method: "POST", body: JSON.stringify({ channel, author, message }) }),
  advanceAcquisitionPhase: (id: string, phase: AcquisitionOrder["phase"]) =>
    requestOpsStrict<AcquisitionOrder>(`/ops/acquisitions/${id}/phase`, { method: "POST", body: JSON.stringify({ phase }) }),
  submitSupplierQuote: (acqId: string, cell: AcquisitionQuoteCell) =>
    requestOpsStrict<AcquisitionOrder>(`/ops/acquisitions/${acqId}/quotes`, { method: "POST", body: JSON.stringify(cell) }),
  listOrg: () =>
    requestOpsStrict<{ companies: Company[]; departments: Department[]; sectors: Sector[] }>("/ops/org"),
  createCompany: (payload: Partial<Company>) =>
    requestOpsStrict<Company>("/ops/org/companies", { method: "POST", body: JSON.stringify(payload) }),
  createDepartment: (payload: Partial<Department>) =>
    requestOpsStrict<Department>("/ops/org/departments", { method: "POST", body: JSON.stringify(payload) }),
  createSector: (payload: Partial<Sector>) =>
    requestOpsStrict<Sector>("/ops/org/sectors", { method: "POST", body: JSON.stringify(payload) }),
  listAcquisitionInvites: (acqId: string) =>
    requestOpsStrict<{ items: AcquisitionInvite[] }>(`/ops/acquisitions/${acqId}/invites`),
  createAcquisitionInvite: (acqId: string, payload: Partial<AcquisitionInvite>) =>
    requestOpsStrict<AcquisitionInvite>(`/ops/acquisitions/${acqId}/invites`, { method: "POST", body: JSON.stringify(payload) }),
  revokeAcquisitionInvite: (inviteId: string) =>
    requestOpsStrict<AcquisitionInvite>(`/ops/acquisition-invites/${inviteId}/revoke`, { method: "POST" }),
  createBudget: (payload: Partial<BudgetApproval> & { service_order_id?: string; vehicle_id?: string; workshop_id?: string }) =>
    requestOpsStrict<BudgetApproval>("/ops/budgets", { method: "POST", body: JSON.stringify(payload) }),
  setBudgetStatus: (id: string, status: BudgetApproval["status"]) =>
    requestOpsStrict<BudgetApproval>(`/ops/budgets/${id}/status`, { method: "POST", body: JSON.stringify({ status }) }),
  revokePortalToken: (kind: "os" | "budget", id: string) =>
    requestOpsStrict<{ ok: boolean }>("/ops/portals/revoke", { method: "POST", body: JSON.stringify({ kind, id }) }),
  listRobots: () => requestOpsStrict<{ items: AutomationRobot[] }>("/ops/robots"),
  createRobot: (payload: Partial<AutomationRobot>) =>
    requestOpsStrict<AutomationRobot>("/ops/robots", { method: "POST", body: JSON.stringify(payload) }),
  executeRobot: (id: string) =>
    requestOpsStrict<RobotRunResult>(`/ops/robots/${id}/execute`, { method: "POST" }),
  toggleRobot: (id: string) =>
    requestOpsStrict<AutomationRobot>(`/ops/robots/${id}/toggle`, { method: "POST" }),
  listFinancial: () => requestOpsStrict<{ items: FinancialInvoice[] }>("/ops/financial/invoices"),
  createFinancialInvoice: (payload: Partial<FinancialInvoice>) =>
    requestOpsStrict<FinancialInvoice>("/ops/financial/invoices", { method: "POST", body: JSON.stringify(payload) }),
  reconcileInvoice: (id: string, action: "approve_match" | "contest_divergence", note?: string) =>
    requestOpsStrict<FinancialInvoice>(`/ops/financial/invoices/${id}/reconcile`, { method: "POST", body: JSON.stringify({ action, note }) }),
  listRegistries: () =>
    requestOpsStrict<{
      drivers: DriverRecord[];
      service_centers: ServiceCenter[];
      distributors: Distributor[];
      custom_fields: CustomFieldDef[];
      comm_templates: CommTemplate[];
      uploads: BulkUploadJob[];
      ml_models: VisualAiModel[];
    }>("/ops/registries"),
  createCustomField: (payload: Partial<CustomFieldDef>) =>
    requestOpsStrict<CustomFieldDef>("/ops/custom-fields", { method: "POST", body: JSON.stringify(payload) }),
  createDriver: (payload: Partial<DriverRecord> & { unit_id?: string }) =>
    requestOpsStrict<DriverRecord>("/ops/drivers", { method: "POST", body: JSON.stringify(payload) }),
  createCommTemplate: (payload: Partial<CommTemplate>) =>
    requestOpsStrict<CommTemplate>("/ops/comm-templates", { method: "POST", body: JSON.stringify(payload) }),
  sendCommTemplate: (id: string, to: string, variables: Record<string, string>) =>
    requestOpsStrict<{ ok: boolean }>(`/ops/comm-templates/${id}/send`, {
      method: "POST",
      body: JSON.stringify({ to, variables }),
    }),
  importRegistry: (entity: ImportEntity, file: File) => {
    const form = new FormData();
    form.append("entity", entity);
    form.append("file", file);
    return postMultipart<ImportResult>("/ops/upload-jobs/import", form);
  },
  importTemplateUrl: (entity: ImportEntity) => {
    const params = new URLSearchParams({ entity });
    const tenant = getActiveTenant();
    if (tenant) params.set("tenant", tenant);
    return `${API_URL}/ops/upload-jobs/template?${params.toString()}`;
  },
  listMLModels: () => requestOpsStrict<{ items: VisualAiModel[]; categories: NCCategoryOption[] }>("/ops/ml-models"),
  createMLModel: (payload: Partial<VisualAiModel>) =>
    requestOpsStrict<VisualAiModel>("/ops/ml-models", { method: "POST", body: JSON.stringify(payload) }),
  runModelAnalysis: (modelId: string) =>
    requestOpsStrict<ModelAnalysisReport>(`/ops/ml-models/${modelId}/analyze`, { method: "POST" }),
  // Portais públicos NÃO têm fallback: um token inválido, revogado ou de outro
  // escopo precisa falhar à vista. Dados de exemplo aqui faziam a tela montar um
  // portal convincente para um link que o servidor recusou.
  getExternalPortal: (scope: ExternalPortalPayload["scope"], token: string) =>
    requestOpsStrict<ExternalPortalPayload>(`/public/ext/${scope}/${token}`),
  submitExternalPortal: (scope: ExternalPortalPayload["scope"], token: string, payload: Record<string, unknown>) =>
    requestOpsStrict<{ accepted: boolean; submitted_at: string } & Record<string, unknown>>(
      `/public/ext/${scope}/${token}`,
      { method: "POST", body: JSON.stringify(payload) },
    ),
  listDistributors: () => requestOpsStrict<{ items: Distributor[] }>("/ops/distributors"),
  createDistributor: (payload: Partial<Distributor>) =>
    requestOpsStrict<Distributor>("/ops/distributors", { method: "POST", body: JSON.stringify(payload) }),
  aggregateBi: (payload: BiAggregateRequest) =>
    requestOpsStrict<BiAggregateResponse>("/ops/bi/aggregate", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  budget2faStatus: () => requestOpsStrict<{ enabled: boolean; activated_at: string | null }>("/ops/budget-2fa"),
  enrollBudget2fa: () => requestOpsStrict<{ secret: string; otpauth_uri: string }>("/ops/budget-2fa/enroll", { method: "POST" }),
  activateBudget2fa: (code: string) => requestOpsStrict<{ ok: boolean }>("/ops/budget-2fa/activate", { method: "POST", body: JSON.stringify({ code }) }),
  disableBudget2fa: () => requestOpsStrict<{ ok: boolean }>("/ops/budget-2fa/disable", { method: "POST" }),
  answerNlq: (question: string) =>
    requestOpsStrict<NlqResponse>("/ops/bi/nlq", { method: "POST", body: JSON.stringify({ question }) }),
  analyzeChecklistVision: (checklistId: string, modelId?: string) =>
    requestOpsStrict<VisionAnalysisReport>(
      `/ops/vision/checklists/${checklistId}/analyze${modelId ? `?modelId=${encodeURIComponent(modelId)}` : ""}`,
      { method: "POST" },
    ),
  listVisionDetections: (checklistId: string) =>
    requestOpsStrict<{ detections: VisionDetection[] }>(`/ops/vision/checklists/${checklistId}`),
  reviewVisionDetection: (detectionId: string, decision: "confirm" | "reject") =>
    requestOpsStrict<VisionDetection>(`/ops/vision/detections/${detectionId}/review`, {
      method: "POST",
      body: JSON.stringify({ decision }),
    }),
};