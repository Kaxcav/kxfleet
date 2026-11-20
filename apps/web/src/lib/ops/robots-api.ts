/** Cliente dos robôs de automação (/v1/ops/robots). Formato exato em docs/frentes/relatorios/robos.md. */
import { OpsHttpError, requestOpsStrict } from "../ops-api";
import { friendlyError } from "../../features/shared/errors";

export type RobotTriggerType =
  | "checklist_submitted" | "service_order" | "schedule" | "preventive_plan" | "stock_movement" | "nonconformity";
export type RobotConditionType = "checklist_answer" | "asset_field" | "os_field" | "unit" | "overdue_os";
export type RobotActionType =
  | "add_card" | "move_card" | "assign_member" | "set_criticality" | "update_field"
  | "send_email" | "send_push" | "send_notification" | "stock_replenishment"
  | "add_task" | "set_label" | "set_delivery";
export type RobotNodeKind = "trigger" | "condition" | "action";
export type RobotStatus = "executed" | "done" | "waiting" | "attention" | "filtered";
export type RobotBranch = "yes" | "no";
export type RobotConfig = Record<string, unknown>;

export interface RobotNode {
  node_key: string;
  node_kind: RobotNodeKind;
  type: string;
  label: string;
  config: RobotConfig;
  parent_keys: string[];
  children_keys: string[];
}

export interface Robot {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  trigger_type: RobotTriggerType;
  trigger_summary: string;
  runs_count: number;
  last_run_at: string;
  last_status: RobotStatus | "";
  nodes: RobotNode[];
}

export interface RobotInput { name: string; description: string; enabled: boolean; nodes: RobotNode[] }

export interface RobotExecuteResult { robot: Robot; executed: boolean; affected: number; detail: string; activity_id: string }

export interface CatalogOption { value: string; label: string }
export interface CatalogForm { id: string; name: string; questions: { code: string; label: string; type: string }[] }
export interface RobotCatalog {
  forms: CatalogForm[];
  steps: CatalogOption[];
  users: { id: string; name: string; role: string }[];
  roles: CatalogOption[];
  custom_fields: { code: string; label: string; field_type: string; options: string[] }[];
  units: { id: string; name: string }[];
  os_categories: string[];
  os_kinds: CatalogOption[];
  criticalities: CatalogOption[];
  preventive_plans: { id: string; name: string }[];
  /** Etapas do quadro da empresa (gatilho "mudou de etapa"). */
  stages: { id: string; name: string; step: string; color: string }[];
  /** Etiquetas do quadro (ação "Marcar etiqueta"). */
  labels: { id: string; name: string; color: string }[];
  /** Situações da régua da preventiva (gatilho "Plano de preventiva"). */
  preventive_statuses: CatalogOption[];
  operators: CatalogOption[];
  placeholders: { token: string; label: string }[];
  limits: { max_actions: number; max_conditions: number; runs_per_minute: number };
}

export interface RobotTemplate { id: string; name: string; description: string; nodes: RobotNode[] }

export interface ActivityStep {
  index: number; node_key: string; kind: RobotNodeKind; type: string; label: string;
  branch: RobotBranch | ""; status: "ok" | "failed" | "skipped"; started_at: string; finished_at: string; response: string;
}

export interface RobotActivity {
  id: string; seq: number; robot_id: string; title: string; trigger_type: string; trigger_label: string;
  steps_total: number; status: RobotStatus; status_label: string; executed_at: string;
  started_at: string; finished_at: string; response: string; depth: number; steps?: ActivityStep[];
}

export interface ActivityQuery { robotId?: string; status?: string; triggerType?: string; limit?: number; offset?: number }

/** Monta a query do histórico, sem parâmetros vazios. */
export function activitiesQueryString(query: ActivityQuery): string {
  const params = new URLSearchParams();
  if (query.robotId) params.set("robot_id", query.robotId);
  if (query.status) params.set("status", query.status);
  if (query.triggerType) params.set("trigger_type", query.triggerType);
  params.set("limit", String(query.limit ?? 50));
  params.set("offset", String(query.offset ?? 0));
  return `?${params.toString()}`;
}

const base = "/ops/robots";
const json = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });

export const robotsApi = {
  list: () => requestOpsStrict<{ items: Robot[] }>(base),
  get: (id: string) => requestOpsStrict<Robot>(`${base}/${id}`),
  create: (input: RobotInput) => requestOpsStrict<Robot>(base, json("POST", input)),
  update: (id: string, patch: Partial<RobotInput>) => requestOpsStrict<Robot>(`${base}/${id}`, json("PATCH", patch)),
  remove: (id: string) => requestOpsStrict<{ ok: boolean }>(`${base}/${id}`, json("DELETE")),
  duplicate: (id: string) => requestOpsStrict<Robot>(`${base}/${id}/duplicate`, json("POST")),
  toggle: (id: string) => requestOpsStrict<Robot>(`${base}/${id}/toggle`, json("POST")),
  execute: (id: string) => requestOpsStrict<RobotExecuteResult>(`${base}/${id}/execute`, json("POST")),
  catalog: () => requestOpsStrict<RobotCatalog>(`${base}/catalog`),
  templates: () => requestOpsStrict<{ items: RobotTemplate[] }>(`${base}/templates`),
  activities: (query: ActivityQuery) => requestOpsStrict<{ items: RobotActivity[]; total: number }>(`${base}/activities${activitiesQueryString(query)}`),
  activity: (id: string) => requestOpsStrict<RobotActivity>(`${base}/activities/${id}`),
};

/** Texto do erro para mostrar: a mensagem do servidor (já em português) para recusas de regra; frase padrão nos demais casos. */
export function robotErrorText(error: unknown, fallback: string): string {
  if (error instanceof OpsHttpError && [400, 409, 422].includes(error.status) && error.message) return error.message;
  return friendlyError(error, { fallback });
}
