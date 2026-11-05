import { useQuery, type QueryClient } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import type { components } from "contracts/gen/ts/types";
import { errorFrom } from "../../lib/api";
import { bootstrapQueryOptions } from "../../lib/auth";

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

export async function unwrapEmpty(result: ApiResult<unknown> | Promise<ApiResult<unknown>>): Promise<void> {
  const resolved = await result;
  if (resolved.error !== undefined) throw errorFrom(resolved.response.status, resolved.error);
  if (!resolved.response.ok) throw errorFrom(resolved.response.status, undefined);
}

export function invalidateBusiness(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ predicate: (query) => !["bootstrap", "invite"].includes(String(query.queryKey[0])) });
}

export function useBusinessContext(): { tenantId: string; timeZone: string } {
  const search = useSearch({ strict: false });
  const { data: bootstrap } = useQuery(bootstrapQueryOptions(search.tenant));
  const unitId = search.unit_id ?? search.unit;
  const unit = bootstrap?.units.find((item) => item.id === unitId);
  return {
    tenantId: bootstrap?.active_tenant.id ?? "",
    timeZone: unit?.timezone ?? bootstrap?.active_tenant.settings?.timezone ?? "America/Sao_Paulo",
  };
}

function parts(date: Date, timeZone: string, withTime = false): Record<string, number> {
  const options: Intl.DateTimeFormatOptions = {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    ...(withTime ? { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" } : {}),
  };
  const values: Record<string, number> = {};
  for (const part of new Intl.DateTimeFormat("en-US", options).formatToParts(date)) {
    if (part.type !== "literal") values[part.type] = Number(part.value);
  }
  return values;
}

function requiredPart(value: Record<string, number>, key: string): number {
  const result = value[key];
  if (result === undefined) throw new Error(`Componente de data ausente: ${key}`);
  return result;
}

export function calendarDate(date: Date, timeZone: string): string {
  const value = parts(date, timeZone);
  return `${requiredPart(value, "year")}-${String(requiredPart(value, "month")).padStart(2, "0")}-${String(requiredPart(value, "day")).padStart(2, "0")}`;
}

export function addCalendarDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function zonedTimeToUtc(date: string, time: string, timeZone: string): number {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  const hour = Number(time.slice(0, 2));
  const minute = Number(time.slice(3, 5));
  const second = Number(time.slice(6, 8));
  const desired = Date.UTC(year, month - 1, day, hour, minute, second);
  let candidate = desired;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const local = parts(new Date(candidate), timeZone, true);
    const observed = Date.UTC(
      requiredPart(local, "year"), requiredPart(local, "month") - 1, requiredPart(local, "day"),
      requiredPart(local, "hour"), requiredPart(local, "minute"), requiredPart(local, "second"),
    );
    candidate += desired - observed;
  }
  return candidate;
}

export function periodDates(
  period: "today" | "7d" | "30d" | "month" | undefined,
  from?: string,
  to?: string,
  timeZone = "America/Sao_Paulo",
  now = new Date(),
): { from: string; to: string } {
  if (from && to) return { from, to };
  const end = calendarDate(now, timeZone);
  if (period === "month") return { from: `${end.slice(0, 8)}01`, to: end };
  if (period === "7d") return { from: addCalendarDays(end, -6), to: end };
  if (period === "30d") return { from: addCalendarDays(end, -29), to: end };
  return { from: end, to: end };
}

export function dateTimeStart(date: string, timeZone = "America/Sao_Paulo"): string {
  return new Date(zonedTimeToUtc(date, "00:00:00", timeZone)).toISOString();
}

/** Limite exclusivo: meia-noite do dia civil seguinte na timezone da unidade. */
export function dateTimeEnd(date: string, timeZone = "America/Sao_Paulo"): string {
  return dateTimeStart(addCalendarDays(date, 1), timeZone);
}
