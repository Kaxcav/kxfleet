// Máscaras e formatos de entrada: moeda (`R$ 1.234,56`), data (`dd/MM/aaaa`), hora (`HH:mm`) e número com
// vírgula decimal. Formatos gravados do contrato: date_only = YYYY-MM-DD, date_time = RFC 3339 com fuso,
// time_only = HH:MM.

const pad = (value: number, size = 2) => String(value).padStart(size, "0");

function onlyDigits(input: string, max: number): string {
  return input.replace(/\D/g, "").slice(0, max);
}

// --- Moeda ---

export const CURRENCY_PLACEHOLDER = "R$ 0,00";
/** Dígitos máximos (centavos incluídos): mantém o valor dentro de inteiros seguros. */
const MAX_CURRENCY_DIGITS = 13;

function centsToDisplay(cents: number): string {
  const text = String(cents).padStart(3, "0");
  const integer = text.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `R$ ${integer},${text.slice(-2)}`;
}

/** Valor em reais -> `R$ 1.234,56`. */
export function formatCurrency(value: number): string {
  if (!Number.isFinite(value)) return "";
  const negative = value < 0;
  const cents = Math.round(Math.abs(value) * 100);
  return `${negative ? "-" : ""}${centsToDisplay(cents)}`;
}

/**
 * Entrada do campo -> texto mascarado. Vale só o que for dígito, como no caixa eletrônico: cada dígito
 * entra pelos centavos ("5" -> `R$ 0,05`, `R$ 0,05` + "7" -> `R$ 0,57`). Sem dígito, o campo fica vazio.
 */
export function maskCurrency(input: string): string {
  const digits = input.replace(/\D/g, "").replace(/^0+/, "").slice(0, MAX_CURRENCY_DIGITS);
  if (digits === "") return "";
  return centsToDisplay(Number(digits));
}

/** Texto mascarado -> número em reais, ou null se vazio. */
export function parseCurrency(display: string): number | null {
  const digits = display.replace(/\D/g, "").slice(0, MAX_CURRENCY_DIGITS);
  if (digits === "") return null;
  return Number(digits) / 100;
}

// --- Número com vírgula decimal ---

export interface DecimalInputResult {
  value: number | null;
  valid: boolean;
}

/** Limpa entrada de número inteiro ("Numérico"): remove vírgula, ponto e letras, mantendo eventual sinal negativo. */
export function sanitizeIntegerInput(input: string): string {
  const trimmed = input.trim();
  const negative = trimmed.startsWith("-");
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return negative ? "-" : "";
  return `${negative ? "-" : ""}${digits}`;
}

/** Número inteiro sem casas decimais (recusa vírgula e ponto). */
export function parseIntegerInput(input: string): DecimalInputResult {
  const trimmed = input.trim();
  if (!trimmed) return { value: null, valid: true };
  if (!/^-?\d+$/.test(trimmed)) return { value: null, valid: false };
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value)) return { value: null, valid: false };
  return { value, valid: true };
}

/** Aceita vírgula ou ponto, mas não os dois juntos. Expoente e infinito não entram no contrato. */
export function parseDecimalInput(input: string): DecimalInputResult {
  const trimmed = input.trim();
  if (!trimmed) return { value: null, valid: true };
  if (trimmed.includes(",") && trimmed.includes(".")) return { value: null, valid: false };
  if (!/^-?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(trimmed)) return { value: null, valid: false };
  const value = Number(trimmed.replace(",", "."));
  if (!Number.isFinite(value)) return { value: null, valid: false };
  return { value, valid: true };
}

export function validContractNumber(value: number | null, invalid = false): value is number {
  return !invalid && value !== null && Number.isFinite(value);
}

// --- Data e hora ---

export function maskDate(input: string): string {
  const d = onlyDigits(input, 8);
  if (d.length <= 2) return d;
  if (d.length <= 4) return `${d.slice(0, 2)}/${d.slice(2)}`;
  return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
}

export function maskTime(input: string): string {
  const d = onlyDigits(input, 4);
  return d.length <= 2 ? d : `${d.slice(0, 2)}:${d.slice(2)}`;
}

export function maskDateTime(input: string): string {
  const d = onlyDigits(input, 12);
  const date = maskDate(d.slice(0, 8));
  return d.length <= 8 ? date : `${date} ${maskTime(d.slice(8))}`;
}

export function validCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** DD/MM/AAAA -> YYYY-MM-DD, ou undefined se incompleto/inválido. */
export function parseDateInput(display: string): string | undefined {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(display.trim());
  if (!match) return undefined;
  const [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  return validCalendarDate(year, month, day) ? `${pad(year, 4)}-${pad(month)}-${pad(day)}` : undefined;
}

/** HH:MM -> HH:MM validado, ou undefined. */
export function parseTimeInput(display: string): string | undefined {
  const match = /^(\d{2}):(\d{2})$/.exec(display.trim());
  if (!match) return undefined;
  const [hour, minute] = [Number(match[1]), Number(match[2])];
  return hour <= 23 && minute <= 59 ? `${pad(hour)}:${pad(minute)}` : undefined;
}

function offsetString(date: Date): string {
  const total = -date.getTimezoneOffset();
  const sign = total >= 0 ? "+" : "-";
  const abs = Math.abs(total);
  return `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** DD/MM/AAAA HH:MM (hora local) -> RFC 3339 com o fuso do aparelho, ou undefined. */
export function parseDateTimeInput(display: string): string | undefined {
  const match = /^(\d{2}\/\d{2}\/\d{4}) (\d{2}:\d{2})$/.exec(display.trim());
  if (!match) return undefined;
  const date = parseDateInput(match[1] ?? "");
  const time = parseTimeInput(match[2] ?? "");
  if (!date || !time) return undefined;
  const local = new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)), Number(time.slice(0, 2)), Number(time.slice(3, 5)));
  return `${date}T${time}:00${offsetString(local)}`;
}

export function todayDate(now: Date): string {
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const RFC3339 = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

export function validRfc3339(value: string): boolean {
  const match = RFC3339.exec(value);
  if (!match) return false;
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map(Number) as [number, number, number, number, number, number];
  if (!validCalendarDate(year, month, day) || hour > 23 || minute > 59 || second > 59) return false;
  const zone = match[7];
  if (zone && zone !== "Z") {
    const [zh, zm] = [Number(zone.slice(1, 3)), Number(zone.slice(4, 6))];
    if (zh > 23 || zm > 59) return false;
  }
  return true;
}

export function validIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return Boolean(match) && validCalendarDate(Number(match?.[1]), Number(match?.[2]), Number(match?.[3]));
}

export function validTimeOnly(value: string): boolean {
  return parseTimeInput(value) === value;
}

/** Valor gravado -> texto exibido no campo (se não for um valor válido, é a entrada crua). */
export function toDisplay(type: string, value: string): string {
  if (type === "date_only") {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
  }
  if (type === "date_time") {
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
    return match && validRfc3339(value) ? `${match[3]}/${match[2]}/${match[1]} ${match[4]}:${match[5]}` : value;
  }
  return value;
}

/** Entrada mascarada -> valor gravado (válido) ou a própria entrada mascarada (inválida/incompleta). */
export function fromInput(type: string, input: string): string {
  if (type === "date_only") {
    const masked = maskDate(input);
    return parseDateInput(masked) ?? masked;
  }
  if (type === "date_time") {
    const masked = maskDateTime(input);
    return parseDateTimeInput(masked) ?? masked;
  }
  const masked = maskTime(input);
  return parseTimeInput(masked) ?? masked;
}

/** Data e hora (campos separados) -> valor gravado, ou entrada parcial alinhada para separar de novo. */
export function composeDateTime(dateInput: string, timeInput: string): string {
  const date = maskDate(dateInput);
  const time = maskTime(timeInput);
  if (date.length === 10 && time.length === 5) return fromInput("date_time", `${date} ${time}`);
  if (!time) return date;
  return `${date.padEnd(10, " ")} ${time}`;
}

/** Valor gravado de date_time -> texto dos campos de data (dd/MM/aaaa) e de hora (HH:mm). */
export function splitDateTime(value: string): { date: string; time: string } {
  const display = toDisplay("date_time", value);
  return { date: display.slice(0, 10).trim(), time: display.slice(11).trim() };
}

function addDays(isoDate: string, days: number): string {
  const date = new Date(Date.UTC(Number(isoDate.slice(0, 4)), Number(isoDate.slice(5, 7)) - 1, Number(isoDate.slice(8, 10)) + days));
  return `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** block_past_date / limit_days (só no cliente): "past" (antes de hoje) ou "limit" (além de hoje + N dias). */
export function dateWindowError(
  value: string,
  config: { block_past_date?: boolean; limit_days?: number } | undefined,
  now: Date,
): "past" | "limit" | undefined {
  const day = value.slice(0, 10);
  const today = todayDate(now);
  if (config?.block_past_date && day < today) return "past";
  if (config?.limit_days !== undefined && config.limit_days > 0 && day > addDays(today, config.limit_days)) return "limit";
  return undefined;
}

/** Texto exibido no campo de moeda para o que está guardado: a máscara digitada ou o número formatado. */
export function currencyFieldText(numberInput: string | undefined, value: number | null): string {
  if (numberInput !== undefined && numberInput !== "") return numberInput.startsWith("R$") ? numberInput : value === null ? numberInput : formatCurrency(value);
  return value === null ? "" : formatCurrency(value);
}
