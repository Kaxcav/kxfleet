/** Cliente da Preventiva (rotas /ops/preventive/**). Formatos conforme o contrato do servidor. */
import { requestOpsStrict } from "../ops-api";

export type PreventiveStatus = "em_dia" | "prevista" | "perto_de_vencer" | "vencida" | "sem_historico";
/** Mesmos tipos do cadastro de ativos; "light" (leve) só existe em planos antigos. */
export type VehicleKind = "tractor" | "trailer" | "truck" | "van" | "utility" | "other" | "light";
export type IntervalUnit = "km" | "days" | "months";
export type AnalysisType = "km" | "time";
export type FilterField = "family" | "model" | "brand" | "category";
export type FilterOp = "eq" | "neq" | "contains" | "not_contains";
export type RunStatus = "running" | "success" | "error";
export type RuleText =
  | "REGRA 1 - PREVENTIVA EM DIA"
  | "REGRA 2 - PREVENTIVA A VENCER"
  | "REGRA 3 - PREVENTIVA PROGRAMADA"
  | "REGRA 4 - PREVENTIVA VENCIDA"
  | "";

export interface RulerLimits { planned_until: number; near_until: number }
export interface RulerSettingsBody { km: RulerLimits; days: RulerLimits }
export interface RulerSettings extends RulerSettingsBody {
  is_default: boolean;
  defaults: RulerSettingsBody;
  updated_at: string | null;
  updated_by_name: string;
}

export interface PreventiveRow {
  vehicle_id: string;
  vehicle_plate: string;
  fleet_number: string;
  unit_name: string;
  plan_id: string;
  plan_name: string;
  current_km: number;
  last_done_date: string | null;
  last_done_km: number | null;
  next_km: number | null;
  remaining_km: number | null;
  next_date: string | null;
  remaining_days: number | null;
  status: PreventiveStatus;
  decided_by: "km" | "tempo" | "km_e_tempo" | "";
  open_order_id: string | null;
  open_order_code: string | null;
}
export type PreventiveCounts = Record<PreventiveStatus, number>;
export interface PreventiveOpenOrder { id: string; code: string }
export interface PreventiveOverview {
  ruler: PreventiveRow[];
  counts: PreventiveCounts;
  settings: RulerSettings;
  vehicle_open_orders?: Record<string, PreventiveOpenOrder>;
}

export interface PlanPart { part_id: string; name?: string; sku?: string }
export interface PlanItem {
  id?: string;
  code: string;
  name: string;
  description: string;
  critical: boolean;
  mandatory: boolean;
  parts: PlanPart[];
}
export interface PlanCategory { id?: string; name: string; items: PlanItem[] }
export interface PlanInterval { unit: IntervalUnit; value: number }
export interface PlanBody {
  name: string;
  description: string;
  vehicle_kind: VehicleKind;
  brand_model: string;
  intervals: PlanInterval[];
  recurrent: boolean;
  interval_color: string;
  enabled: boolean;
  categories: PlanCategory[];
}
export interface Plan extends PlanBody {
  id: string;
  items_count: number;
  parts_count: number;
  active_vehicles: number;
  in_use: boolean;
  created_at: string;
  updated_at: string;
}

export interface CalculatorFilter { field: FilterField; op: FilterOp; value: string }
export interface Run {
  id: string;
  calculator_id: string;
  calculator_name: string;
  trigger: "schedule" | "manual";
  triggered_by_name: string;
  started_at: string;
  finished_at: string | null;
  status: RunStatus;
  evaluated: number;
  opened_orders: number;
  error: string;
}
export interface CalculatorBody {
  name: string;
  enabled: boolean;
  run_time: string | null;
  analysis_type: AnalysisType;
  filters: CalculatorFilter[];
  plan_ids: string[];
  auto_open_orders: boolean;
}
export interface Calculator extends CalculatorBody {
  id: string;
  plans: { id: string; name: string }[];
  updated_at: string;
  last_run: Run | null;
}
export interface CalculatorLog {
  id: string;
  run_id: string;
  run_at: string;
  run_status: RunStatus;
  filter_text: string;
  vehicle_id: string;
  vehicle_plate: string;
  fleet_number: string;
  plan_id: string;
  plan_name: string;
  analysis_type: AnalysisType;
  last_done_date: string | null;
  last_done_km: number | null;
  interval_text: string;
  next_km: number | null;
  next_date: string | null;
  current_km: number | null;
  remaining_km: number | null;
  remaining_days: number | null;
  status: PreventiveStatus;
  rule: RuleText;
  note: string;
  order_code: string | null;
  /** Origem da execução: pelo horário agendado ou "Executar agora". */
  run_trigger?: "schedule" | "manual";
  triggered_by_name?: string;
}
export interface LastRecordBody { vehicle_id: string; plan_id: string; done_at: string; km: number | null }
export interface OrderBody { vehicle_id: string; plan_id: string; link_order_id?: string }
export interface OrderResult { order: { id: string; code: string }; linked: boolean; appointments_created: number }
export interface CatalogPart { id: string; sku: string; name: string }

const base = "/ops/preventive";
const send = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });

export interface PreventiveRecord {
  id: string;
  vehicle_id: string;
  vehicle_plate: string;
  plan_id: string;
  plan_name: string;
  done_at: string;
  km: number | null;
  source: "manual" | "service_order";
  service_order_id: string | null;
  service_order_code: string;
  recorded_by_name: string;
  created_at: string;
}

export const preventiveApi = {
  getRuler: () => requestOpsStrict<RulerSettings>(`${base}/ruler-settings`),
  saveRuler: (body: RulerSettingsBody) => requestOpsStrict<RulerSettings>(`${base}/ruler-settings`, send("PUT", body)),
  resetRuler: () => requestOpsStrict<RulerSettings>(`${base}/ruler-settings/reset`, send("POST")),
  overview: () => requestOpsStrict<PreventiveOverview>(`${base}/overview`),

  listPlans: () => requestOpsStrict<{ items: Plan[] }>(`${base}/plans`),
  getPlan: (id: string) => requestOpsStrict<Plan>(`${base}/plans/${id}`),
  createPlan: (body: PlanBody) => requestOpsStrict<Plan>(`${base}/plans`, send("POST", body)),
  updatePlan: (id: string, body: PlanBody) => requestOpsStrict<Plan>(`${base}/plans/${id}`, send("PUT", body)),
  setPlanEnabled: (id: string, enabled: boolean) => requestOpsStrict<Plan>(`${base}/plans/${id}`, send("PATCH", { enabled })),
  duplicatePlan: (id: string) => requestOpsStrict<Plan>(`${base}/plans/${id}/duplicate`, send("POST")),
  deletePlan: (id: string) => requestOpsStrict<{ deleted: boolean; archived: boolean }>(`${base}/plans/${id}`, send("DELETE")),

  listCalculators: () => requestOpsStrict<{ items: Calculator[] }>(`${base}/calculators`),
  getCalculator: (id: string) => requestOpsStrict<Calculator>(`${base}/calculators/${id}`),
  createCalculator: (body: CalculatorBody) => requestOpsStrict<Calculator>(`${base}/calculators`, send("POST", body)),
  updateCalculator: (id: string, body: CalculatorBody) => requestOpsStrict<Calculator>(`${base}/calculators/${id}`, send("PUT", body)),
  setCalculatorEnabled: (id: string, enabled: boolean) => requestOpsStrict<Calculator>(`${base}/calculators/${id}`, send("PATCH", { enabled })),
  duplicateCalculator: (id: string) => requestOpsStrict<Calculator>(`${base}/calculators/${id}/duplicate`, send("POST")),
  deleteCalculator: (id: string) => requestOpsStrict<{ deleted: boolean }>(`${base}/calculators/${id}`, send("DELETE")),
  executeCalculator: (id: string) =>
    requestOpsStrict<{ executed: boolean; run: Run; generated_orders: number }>(`${base}/calculators/${id}/execute`, send("POST")),
  listRuns: (id: string) => requestOpsStrict<{ items: Run[] }>(`${base}/calculators/${id}/runs`),
  listLogs: (id: string, filters: { runId?: string; status?: RunStatus | ""; limit?: number } = {}) => {
    const query = new URLSearchParams();
    if (filters.runId) query.set("run_id", filters.runId);
    if (filters.status) query.set("status", filters.status);
    if (filters.limit) query.set("limit", String(filters.limit));
    const text = query.toString();
    return requestOpsStrict<{ items: CalculatorLog[] }>(`${base}/calculators/${id}/logs${text ? `?${text}` : ""}`);
  },

  listRecords: (vehicleId?: string) =>
    requestOpsStrict<{ items: PreventiveRecord[] }>(`${base}/records${vehicleId ? `?vehicle_id=${encodeURIComponent(vehicleId)}` : ""}`),
  createRecord: (body: LastRecordBody) => requestOpsStrict<PreventiveRecord>(`${base}/records`, send("POST", body)),
  createOrder: (body: OrderBody) => requestOpsStrict<OrderResult>(`${base}/orders`, send("POST", body)),

  /** Catálogo de peças já existente: GET /ops/parts devolve `{catalog, requests}`; aqui só o catálogo. */
  listCatalogParts: async (): Promise<CatalogPart[]> => {
    const result = await requestOpsStrict<{ catalog: CatalogPart[] }>("/ops/parts");
    return result.catalog.map(({ id, sku, name }) => ({ id, sku, name }));
  },
};
