import { currencyFieldText, maskCurrency, parseCurrency, parseDecimalInput, parseIntegerInput } from "./masks";
import type { DraftAnswer, FormItem } from "./types";

// Como o que a pessoa digita vira resposta (e como a resposta volta para o campo). Sem React.

/** Atalhos de domínio do campo de e-mail (aparecem depois que há texto). */
export const EMAIL_DOMAINS = ["@gmail.com", "@hotmail.com", "@outlook.com.br", "@outlook.com"] as const;

/** Troca o domínio digitado pelo atalho escolhido: `joao@gm` + `@gmail.com` = `joao@gmail.com`. */
export function applyEmailDomain(value: string, domain: string): string {
  const at = value.indexOf("@");
  const local = (at < 0 ? value : value.slice(0, at)).trim();
  return local ? `${local}${domain}` : value;
}

/** Os atalhos só aparecem quando já há texto e ainda não há um e-mail completo. */
export function showEmailDomains(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith("@")) return false;
  const at = trimmed.indexOf("@");
  return at < 0 || !trimmed.slice(at + 1).includes(".");
}

export function textAnswer(value: string): DraftAnswer {
  return { answer: "ok", valueNumber: null, valueText: value };
}

/** Placa, chassi e etiqueta: sempre em maiúsculas e sem espaços nas pontas. */
export function plateText(input: string): string {
  return input.toUpperCase().replace(/\s+/g, "");
}

const CURRENCY_TYPES = new Set(["currency"]);

/** Resposta numérica a partir do texto digitado (inteiro em `number`, decimal com vírgula ou moeda mascarada). */
export function numberAnswer(item: Pick<FormItem, "type">, raw: string): DraftAnswer {
  if (CURRENCY_TYPES.has(item.type)) {
    const masked = maskCurrency(raw);
    return { answer: "ok", valueNumber: parseCurrency(masked), valueText: null, numberInput: masked };
  }
  const parsed = item.type === "number" ? parseIntegerInput(raw) : parseDecimalInput(raw);
  return { answer: "ok", valueNumber: parsed.value, valueText: null, numberInput: raw, numberInvalid: !parsed.valid };
}

export function ratingAnswer(value: number): DraftAnswer {
  return { answer: "ok", valueNumber: value, valueText: null, numberInput: String(value) };
}

/** Texto do campo numérico para a resposta guardada. */
export function numberFieldText(item: Pick<FormItem, "type">, answer: DraftAnswer | undefined): string {
  if (!answer) return "";
  if (CURRENCY_TYPES.has(item.type)) return currencyFieldText(answer.numberInput, answer.valueNumber);
  if (answer.numberInput !== undefined) return answer.numberInput;
  return answer.valueNumber === null ? "" : String(answer.valueNumber).replace(".", ",");
}
