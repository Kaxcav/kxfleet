import { dateWindowError, todayDate, validCalendarDate } from "./datetime";

// Lógica do calendário próprio (SPEC onda 4 C1): grade do mês e dias habilitados. Sem React.

/** Semana começa na segunda: S T Q Q S S D. */
export const WEEKDAY_INITIALS = ["S", "T", "Q", "Q", "S", "S", "D"] as const;

const MONTHS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"] as const;

export interface CalendarCell {
  /** YYYY-MM-DD */
  iso: string;
  day: number;
  inMonth: boolean;
}

const pad = (value: number, size = 2) => String(value).padStart(size, "0");

function isoOf(year: number, monthIndex: number, day: number): string {
  const date = new Date(Date.UTC(year, monthIndex, day));
  return `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** "Novembro 2026" (month de 1 a 12). */
export function monthTitle(year: number, month: number): string {
  return `${MONTHS[month - 1] ?? ""} ${year}`;
}

/** Mês anterior/seguinte (month de 1 a 12), virando o ano quando preciso. */
export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12 + 12) % 12 + 1 };
}

/**
 * Grade do mês (month de 1 a 12): semanas de 7 células a partir da segunda-feira, completando com dias
 * do mês anterior e do seguinte (`inMonth: false`). Tem 4 a 6 semanas.
 */
export function monthGrid(year: number, month: number): CalendarCell[][] {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const lead = (first.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const total = Math.ceil((lead + daysInMonth) / 7) * 7;
  const cells: CalendarCell[] = [];
  for (let index = 0; index < total; index += 1) {
    const day = index - lead + 1;
    const iso = isoOf(year, month - 1, day);
    cells.push({ iso, day: Number(iso.slice(8, 10)), inMonth: day >= 1 && day <= daysInMonth });
  }
  const weeks: CalendarCell[][] = [];
  for (let index = 0; index < cells.length; index += 7) weeks.push(cells.slice(index, index + 7));
  return weeks;
}

type DateWindow = { block_past_date?: boolean; limit_days?: number } | undefined;

/** Dia selecionável: respeita block_past_date (hoje passa, ontem não) e limit_days (até hoje + N). */
export function isDayEnabled(iso: string, config: DateWindow, now: Date): boolean {
  return dateWindowError(iso, config, now) === undefined;
}

/** Mês/ano que o calendário mostra ao abrir: o da data já escolhida, senão o de hoje. */
export function initialMonth(selectedIso: string | undefined, now: Date): { year: number; month: number } {
  const match = selectedIso ? /^(\d{4})-(\d{2})-(\d{2})/.exec(selectedIso) : null;
  if (match && validCalendarDate(Number(match[1]), Number(match[2]), Number(match[3]))) return { year: Number(match[1]), month: Number(match[2]) };
  const today = todayDate(now);
  return { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) };
}
