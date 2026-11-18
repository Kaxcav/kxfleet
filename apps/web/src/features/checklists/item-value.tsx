import type { Schema } from "../shared/api";
import type { ItemDef } from "../cadastros/template-editor/types";

type ChecklistItem = Schema["ChecklistItem"];
type TemplateItemDef = ItemDef;

interface AppointmentAnswer {
  code?: unknown;
  label?: unknown;
  ok?: unknown;
  note?: unknown;
}

const TIME_ZONE = "America/Sao_Paulo";
const numberFormat = new Intl.NumberFormat("pt-BR");
const decimalFormat = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 4 });
const currencyFormat = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const dateTimeFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: TIME_ZONE, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function formatNumber(value: number, type: TemplateItemDef["type"] | undefined): string {
  if (type === "currency") return currencyFormat.format(value);
  if (type === "decimal") return decimalFormat.format(value);
  if (type === "hour_meter") return `${decimalFormat.format(value)} h`;
  return numberFormat.format(value);
}

function formatDateOnly(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const parts = Object.fromEntries(dateTimeFormat.formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
}

function formatText(value: string, type: TemplateItemDef["type"] | undefined): string {
  if (type === "date_only") return formatDateOnly(value);
  if (type === "date_time") return formatDateTime(value);
  return value;
}

function describeAppointments(json: Record<string, unknown>, def: TemplateItemDef | undefined): string | undefined {
  const raw = json.appointments;
  const known = def?.config?.appointments ?? [];
  const lines: string[] = [];
  if (Array.isArray(raw)) {
    for (const entry of raw as AppointmentAnswer[]) {
      const code = typeof entry.code === "string" ? entry.code : "";
      const label = (typeof entry.label === "string" && entry.label) || known.find((appointment) => appointment.code === code)?.label || code;
      const note = typeof entry.note === "string" && entry.note.trim() ? ` (${entry.note.trim()})` : "";
      lines.push(`${label}: ${entry.ok === true ? "OK" : "Não OK"}${note}`);
    }
  }
  if (typeof json.description === "string" && json.description.trim()) lines.push(`Descrição: ${json.description.trim()}`);
  return lines.length > 0 ? lines.join("; ") : undefined;
}

/**
 * Texto legível da resposta de um item de checklist. `def` (quando a versão do template está
 * disponível) traduz códigos de opção em rótulos e escolhe o formato; sem ele, os códigos aparecem
 * como vieram e o valor cai para value_text / value_number.
 */
export function describeItemValue(item: ChecklistItem, def?: TemplateItemDef): string | undefined {
  if (item.masked) return undefined;
  const parts: string[] = [];
  if (item.value_options && item.value_options.length > 0) {
    parts.push(item.value_options.map((code) => def?.options?.find((option) => option.code === code)?.label ?? code).join(", "));
  }
  if (item.value_json) {
    const text = Array.isArray(item.value_json.appointments) || typeof item.value_json.description === "string"
      ? describeAppointments(item.value_json, def)
      : JSON.stringify(item.value_json);
    if (text) parts.push(text);
  }
  if (item.value_number !== undefined && item.value_number !== null) parts.push(formatNumber(item.value_number, def?.type));
  if (item.value_text) parts.push(formatText(item.value_text, def?.type));
  return parts.length > 0 ? parts.join(" · ") : undefined;
}
