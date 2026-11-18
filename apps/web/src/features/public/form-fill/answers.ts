import { freeObjectBlank, freeObjectPayload } from "./free-object";
import { itemClass } from "./item-types";
import type { AnswerCode, DraftAnswer, FormItem } from "./types";

export interface AppointmentEntry {
  code: string;
  label?: string;
  ok: boolean;
  note?: string;
}

export interface AppointmentsValue {
  appointments: AppointmentEntry[];
  description?: string;
}

/** Lê o value_json de os_appointment de forma defensiva (a digitação pode estar incompleta). */
export function readAppointments(answer: DraftAnswer | undefined): AppointmentsValue {
  const raw = answer?.valueJson;
  const list = Array.isArray(raw?.appointments) ? (raw?.appointments as unknown[]) : [];
  const appointments: AppointmentEntry[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const candidate = entry as Record<string, unknown>;
    if (typeof candidate.code !== "string" || typeof candidate.ok !== "boolean") continue;
    appointments.push({
      code: candidate.code,
      ...(typeof candidate.label === "string" ? { label: candidate.label } : {}),
      ok: candidate.ok,
      ...(typeof candidate.note === "string" ? { note: candidate.note } : {}),
    });
  }
  return { appointments, ...(typeof raw?.description === "string" ? { description: raw.description } : {}) };
}

/** Resposta derivada (SPEC §2): é o que o cliente envia em `answer`; o servidor confere. */
export function deriveAnswer(item: FormItem, answer: DraftAnswer): AnswerCode {
  switch (itemClass(item)) {
    case "conformity":
      return answer.answer;
    case "single_choice":
    case "multiple_choice": {
      const chosen = new Set(answer.valueOptions ?? []);
      return (item.options ?? []).some((option) => option.attention && chosen.has(option.code)) ? "nok" : "ok";
    }
    case "appointments":
      return readAppointments(answer).appointments.some((entry) => !entry.ok) ? "nok" : "ok";
    default:
      return "ok";
  }
}

/** Resposta sem conteúdo (ainda não respondida). */
export function isBlankAnswer(item: FormItem, answer: DraftAnswer | undefined): boolean {
  if (!answer) return true;
  switch (itemClass(item)) {
    case "conformity":
      return false;
    case "numeric":
      return answer.valueNumber === null && !answer.numberInput?.trim();
    case "text":
      return !answer.valueText?.trim();
    case "single_choice":
    case "multiple_choice":
      return !answer.valueOptions || answer.valueOptions.length === 0;
    case "appointments":
      return readAppointments(answer).appointments.length === 0;
    case "free_object":
      return freeObjectBlank(item, answer);
    default:
      return true;
  }
}

/** Representação decimal sem expoente, para min/max_length de number. */
export function decimalLength(value: number): number {
  const plain = String(value);
  if (!/e/i.test(plain)) return plain.length;
  return value.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 20 }).length;
}

export function runeLength(text: string): number {
  return [...text].length;
}

/** value_json normalizado antes de enviar: remove notas e descrição vazias. */
export function payloadJson(item: FormItem, answer: DraftAnswer): Record<string, unknown> | undefined {
  const cls = itemClass(item);
  if (cls === "appointments") {
    const value = readAppointments(answer);
    return {
      appointments: value.appointments.map((entry) => ({
        code: entry.code,
        ...(entry.label?.trim() ? { label: entry.label.trim() } : {}),
        ok: entry.ok,
        ...(!entry.ok && entry.note?.trim() ? { note: entry.note.trim() } : {}),
      })),
      ...(value.description?.trim() ? { description: value.description.trim() } : {}),
    };
  }
  if (cls === "free_object") return freeObjectPayload(item, answer);
  return undefined;
}
