import type { DashboardRow, DashboardWidgetData, DashboardWidgetType } from "ui";
import type { Schema, WidgetId } from "../shared/api";

export type DashboardTab = "vistorias" | "nao-conformidades" | "veiculos" | "operadores";
export interface WidgetDefinition { id: WidgetId; title: string }
export const widgetsByTab: Record<DashboardTab, WidgetDefinition[]> = {
  vistorias: [
    { id: "kpi_total", title: "Checklists no período" }, { id: "kpi_approved", title: "Aprovadas" },
    { id: "kpi_rejected", title: "Reprovadas" }, { id: "kpi_days_between", title: "Dias entre checklists" },
    { id: "by_unit", title: "Checklists por filial" }, { id: "result_breakdown", title: "Distribuição por resultado" },
    { id: "by_inspector", title: "Checklists por operador" },
  ],
  "nao-conformidades": [
    { id: "kpi_nc", title: "Não conformidades no período" }, { id: "kpi_nc_month", title: "Não conformidades no mês" },
    { id: "kpi_nc_index", title: "Índice de não conformidades" }, { id: "nc_by_type", title: "Não conformidades por categoria" },
    { id: "nc_by_period", title: "Não conformidades por período" }, { id: "nc_index_by_vehicle", title: "Índice de não conformidades por ativo" },
  ],
  veiculos: [
    { id: "kpi_total", title: "Checklists da frota" }, { id: "kpi_nc_index", title: "Índice de não conformidades da frota" },
    { id: "nc_index_by_vehicle", title: "Ranking de ativos" }, { id: "by_unit", title: "Frota por filial" },
  ],
  operadores: [
    { id: "kpi_total", title: "Checklists dos operadores" }, { id: "kpi_approved", title: "Aprovações" },
    { id: "kpi_rejected", title: "Reprovações" }, { id: "kpi_days_between", title: "Intervalo médio" },
    { id: "by_inspector", title: "Produção por operador" },
  ],
};
export const allWidgetIds: WidgetId[] = ["kpi_total", "kpi_approved", "kpi_rejected", "kpi_nc", "kpi_nc_month", "kpi_days_between", "kpi_nc_index", "by_unit", "nc_by_type", "nc_by_period", "result_breakdown", "nc_index_by_vehicle", "by_inspector"];

interface NormalizedWidget { type: DashboardWidgetType; data: DashboardWidgetData; error?: string }
const labels: Record<string, string> = { approved: "Aprovadas", approved_with_restrictions: "Com restrições", rejected: "Reprovadas" };
function object(value: unknown): Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function number(value: unknown): number { return typeof value === "number" && Number.isFinite(value) ? value : 0; }
function text(value: unknown, fallback: string): string { return typeof value === "string" && value ? value : fallback; }
function rows(value: unknown): Record<string, unknown>[] { const data = object(value); return Array.isArray(data.rows) ? data.rows.filter((row): row is Record<string, unknown> => typeof row === "object" && row !== null && !Array.isArray(row)) : []; }
function row(row: Record<string, unknown>, label: string, value: number, secondary?: number): DashboardRow {
  const clean = Object.fromEntries(Object.entries(row).filter(([, item]) => item === undefined || typeof item === "string" || typeof item === "number"));
  return { ...clean, label, value, secondary };
}

export function normalizeWidget(id: WidgetId, result: Schema["WidgetResult"] | undefined): NormalizedWidget {
  if (!result) return { type: id.startsWith("kpi_") ? "kpi" : "bar", data: { rows: [] }, error: "Este indicador não veio na resposta. Tente atualizar a tela." };
  if (result.error) return { type: id.startsWith("kpi_") ? "kpi" : "bar", data: { rows: [] }, error: result.error.detail ?? result.error.title };
  const data = object(result.data);
  if (id.startsWith("kpi_")) return { type: "kpi", data: { value: number(data.value), rows: [], valueLabel: id === "kpi_days_between" ? "dias" : id === "kpi_nc_index" ? "por checklist" : undefined } };
  const source = rows(result.data);
  switch (id) {
    case "by_unit": return { type: "bar", data: { rows: source.map((item) => row(item, text(item.unit_name, "Filial não identificada"), number(item.total))) } };
    case "result_breakdown": return { type: "bar", data: { rows: source.map((item) => row(item, labels[text(item.result, "")] ?? "Outro", number(item.n))) } };
    case "nc_by_type": return { type: "hbar", data: { rows: source.map((item) => row(item, text(item.label, "Sem categoria"), number(item.opened), number(item.resolved))) } };
    case "nc_by_period": return { type: "line", data: { rows: source.map((item) => row(item, text(item.day, "--"), number(item.opened), number(item.resolved))) } };
    case "nc_index_by_vehicle": return { type: "table", data: { rows: source.map((item) => row(item, text(item.plate, "Ativo não identificado"), number(item.index), number(item.nc_opened))) } };
    case "by_inspector": return { type: "bar", data: { rows: source.map((item) => row(item, text(item.inspector_name, "Operador não identificado"), number(item.total))) } };
    default: return { type: "bar", data: { rows: [] } };
  }
}

export function drillTarget(id: WidgetId, item?: DashboardRow): { path: "/checklists" | "/nao-conformidades"; filters: Record<string, string | undefined> } {
  const nc = ["kpi_nc", "kpi_nc_month", "kpi_nc_index", "nc_by_type", "nc_by_period", "nc_index_by_vehicle"].includes(id);
  const filters: Record<string, string | undefined> = {};
  if (id === "kpi_approved") filters.result = "approved";
  if (id === "kpi_rejected") filters.result = "rejected";
  if (id === "kpi_nc_month") {
    filters.period = "month";
    filters.from = undefined;
    filters.to = undefined;
  }
  if (id === "nc_by_period" && typeof item?.day === "string") {
    filters.period = undefined;
    filters.from = item.day;
    filters.to = item.day;
  }
  if (id === "result_breakdown" && typeof item?.result === "string") filters.result = item.result;
  if (id === "by_unit" && typeof item?.unit_id === "string") filters.unit_id = item.unit_id;
  if (id === "by_inspector" && typeof item?.inspector_user_id === "string") filters.inspector_user_id = item.inspector_user_id;
  if (id === "nc_by_type" && typeof item?.nc_category_id === "string") filters.nc_category_id = item.nc_category_id;
  if (id === "nc_index_by_vehicle" && typeof item?.vehicle_id === "string") filters.vehicle_id = item.vehicle_id;
  return { path: nc ? "/nao-conformidades" : "/checklists", filters };
}
