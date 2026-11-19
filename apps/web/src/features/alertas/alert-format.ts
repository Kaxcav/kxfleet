/** Formatação em português das métricas e janelas dos alertas (Alertas e Início). */
import type { AlertItem } from "../shared/api";
import { MISSING_VALUE } from "../shared/labels";

export type AlertMetricKind = "per_day" | "days" | "percent" | "event" | "number";

const numberPtBr = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

/** Identifica a unidade real da métrica gerada pelo motor de alertas (`apps/api/internal/metrics/alerts.go`). */
export function detectAlertMetricKind(
  alert: Pick<AlertItem, "explanation"> & { rule_type?: string },
): AlertMetricKind {
  const raw = alert.explanation as (AlertItem["explanation"] & { unit?: unknown }) | undefined;
  const unit = typeof raw?.unit === "string" ? raw.unit.trim().toLowerCase() : "";
  if (unit === "%" || unit === "percent" || alert.rule_type === "rejection_rate") {
    return "percent";
  }
  const win = alert.explanation?.window ?? "";
  if (win === "event" || alert.rule_type === "critical_nc" || alert.rule_type === "vehicle_blocked") {
    return "event";
  }
  if (win.startsWith("day:") || alert.rule_type === "no_checklist_days") {
    return "days";
  }
  if (/^\d+d$/.test(win) || alert.rule_type === "nc_rate_above_baseline" || alert.rule_type === "category_spike") {
    return "per_day";
  }
  return "number";
}

/** Formata um número de alerta em português com no máximo 2 casas decimais e sua unidade. */
export function formatAlertMetricValue(
  value: number | null | undefined,
  kind: AlertMetricKind,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return MISSING_VALUE;
  }
  if (kind === "percent") {
    const pct = Math.abs(value) <= 1 ? value * 100 : value;
    return `${numberPtBr.format(pct)}%`;
  }
  if (kind === "per_day") {
    return `${numberPtBr.format(value)}/dia`;
  }
  if (kind === "days") {
    const rounded = Math.round(value * 100) / 100;
    return `${numberPtBr.format(value)} ${rounded === 1 ? "dia" : "dias"}`;
  }
  if (kind === "event") {
    const rounded = Math.round(value * 100) / 100;
    return `${numberPtBr.format(value)} ${rounded === 1 ? "ocorrência" : "ocorrências"}`;
  }
  return numberPtBr.format(value);
}

/** Traduz o identificador de janela (`7d`, `event`, `day:2026-11-18`) para português legível. */
export function formatAlertWindow(window: string | null | undefined): string {
  if (!window) return MISSING_VALUE;
  if (window === "event") return "No momento do registro";
  const dayMatch = /^day:(\d{4})-(\d{2})-(\d{2})$/.exec(window);
  if (dayMatch) {
    return `${dayMatch[3]}/${dayMatch[2]}/${dayMatch[1]}`;
  }
  const daysMatch = /^(\d+)d$/.exec(window);
  if (daysMatch) {
    const days = Number(daysMatch[1]);
    return days === 1 ? "Últimas 24 horas" : `Últimos ${days} dias`;
  }
  return window;
}

/** Linha resumida de um alerta aberto exibida na tela Início. */
export function formatAlertInlineSummary(
  alert: Pick<AlertItem, "subject_label" | "explanation"> & { rule_type?: string },
): string {
  const subject = alert.subject_label?.trim() || MISSING_VALUE;
  const kind = detectAlertMetricKind(alert);
  if (kind === "event") {
    return `${subject} · ${formatAlertWindow(alert.explanation?.window)}`;
  }
  const parts = [subject];
  const { observed, baseline, threshold } = alert.explanation ?? {};
  if (observed !== undefined && observed !== null && Number.isFinite(observed)) {
    parts.push(`Hoje: ${formatAlertMetricValue(observed, kind)}`);
  }
  if (baseline !== undefined && baseline !== null && Number.isFinite(baseline)) {
    parts.push(`Média normal: ${formatAlertMetricValue(baseline, kind)}`);
  }
  if (threshold !== undefined && threshold !== null && Number.isFinite(threshold)) {
    parts.push(`Limite: ${formatAlertMetricValue(threshold, kind)}`);
  }
  return parts.join(" · ");
}
