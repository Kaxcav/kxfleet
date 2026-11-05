import type { Schema } from "../shared/api";

export function formatCurrency(value: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
}

export function formatDecimal(value: number, digits = 1): string {
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(value);
}

export function formatPercent(value: number, digits = 1): string {
  return `${formatDecimal(value, digits)}%`;
}

export function formatHours(value: number): string {
  return `${formatDecimal(value, 1)} h`;
}

export function availability(total: number, rejected: number): number {
  return total > 0 ? Math.max(0, ((total - rejected) / total) * 100) : 0;
}

export function relativeChange(current: number, previous: number): number | undefined {
  return previous > 0 ? ((current - previous) / previous) * 100 : undefined;
}

function object(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function widgetNumber(result: Schema["WidgetResult"] | undefined): number {
  const value = object(result?.data).value;
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export function widgetRows(result: Schema["WidgetResult"] | undefined): Record<string, unknown>[] {
  const value = object(result?.data).rows;
  return Array.isArray(value) ? value.filter((row): row is Record<string, unknown> => typeof row === "object" && row !== null && !Array.isArray(row)) : [];
}

export function rowNumber(row: Record<string, unknown>, key: string): number {
  const value = row[key];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export function rowText(row: Record<string, unknown>, key: string, fallback = "—"): string {
  const value = row[key];
  return typeof value === "string" && value.length > 0 ? value : fallback;
}
