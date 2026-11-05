import type { QueryClient } from "@tanstack/react-query";
import type { components } from "contracts/gen/ts/types";
import { errorFrom } from "../../lib/api";

export type Schema = components["schemas"];
export type Today = Schema["TodayResponse"];
export type Checklist = Schema["ChecklistSummary"];
export type ChecklistDetail = Schema["ChecklistDetail"];
export type Vehicle = Schema["Vehicle"];
export type Nonconformity = Schema["Nonconformity"];
export type AlertItem = Schema["Alert"];
export type AlertRule = Schema["AlertRule"];
export type Dashboard = Schema["DashboardQueryResponse"];
export type WidgetId = Schema["WidgetId"];
export type VehicleHealth = Schema["VehicleHealth"];
export type TimelineEvent = Schema["TimelineEvent"];

interface ApiResult<T> { data?: T; error?: unknown; response: Response }
export async function unwrap<T>(result: ApiResult<T> | Promise<ApiResult<T>>): Promise<T> {
  const resolved = await result;
  if (resolved.error !== undefined) throw errorFrom(resolved.response.status, resolved.error);
  if (resolved.data === undefined) throw errorFrom(resolved.response.status, undefined);
  return resolved.data;
}

export function invalidateBusiness(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ predicate: (query) => !["bootstrap", "invite"].includes(String(query.queryKey[0])) });
}

export function periodDates(period: "today" | "7d" | "30d" | "month" | undefined, from?: string, to?: string): { from: string; to: string } {
  if (from && to) return { from, to };
  const now = new Date();
  const end = now.toISOString().slice(0, 10);
  const start = new Date(now);
  if (period === "month") start.setDate(1);
  else if (period === "7d") start.setDate(start.getDate() - 6);
  else if (period === "30d") start.setDate(start.getDate() - 29);
  return { from: start.toISOString().slice(0, 10), to: end };
}

export function dateTimeStart(date: string): string { return `${date}T00:00:00.000Z`; }
export function dateTimeEnd(date: string): string { return `${date}T23:59:59.999Z`; }
