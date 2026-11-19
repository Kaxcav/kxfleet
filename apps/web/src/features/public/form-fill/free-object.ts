import type { DraftAnswer, FormItem } from "./types";

// Respostas estruturadas de part_items ("Itens") e change_operation ("Mudar operação").

export interface PartRow {
  description: string;
  quantity: number;
}

export interface OperationValue {
  operation: string;
  checklist: string;
}

export const MIN_PART_QUANTITY = 1;
export const PART_ZERO_MESSAGE = "Quantidade 0 não são aceitos.\nInforme a quantidade ou remova os itens não desejados.";
export const PART_MIN_QUANTITY_MESSAGE = "A quantidade mínima de cada item é 1. Informe um valor a partir de 1 ou toque em “Remover” para retirar a peça.";
export const MAX_QUANTITY_DECIMALS = 3;
export const MAX_FREE_TEXT = 2000;

function finiteQuantity(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
}

/** Linhas para o editor (inclui linhas ainda sem descrição). Sem nada, lista vazia. */
export function readPartRows(answer: DraftAnswer | undefined): PartRow[] {
  const raw = answer?.valueJson?.items;
  if (!Array.isArray(raw)) return [];
  const rows: PartRow[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const candidate = entry as Record<string, unknown>;
    rows.push({ description: typeof candidate.description === "string" ? candidate.description : "", quantity: finiteQuantity(candidate.quantity) });
  }
  return rows;
}

/** Só as linhas com descrição entram na resposta. */
export function describedRows(rows: readonly PartRow[]): PartRow[] {
  return rows.filter((row) => row.description.trim() !== "").map((row) => ({ description: row.description.trim(), quantity: row.quantity }));
}

export function partItemsError(rows: readonly PartRow[]): string | undefined {
  const filled = describedRows(rows);
  if (filled.some((row) => !(row.quantity > 0))) return PART_ZERO_MESSAGE;
  if (filled.some((row) => row.quantity < MIN_PART_QUANTITY)) return PART_MIN_QUANTITY_MESSAGE;
  return undefined;
}

export function readOperation(answer: DraftAnswer | undefined): OperationValue {
  const raw = answer?.valueJson;
  return {
    operation: typeof raw?.operation === "string" ? raw.operation : "",
    checklist: typeof raw?.checklist === "string" ? raw.checklist : "",
  };
}

/** Resposta de part_items/change_operation sem conteúdo. */
export function freeObjectBlank(item: Pick<FormItem, "type">, answer: DraftAnswer | undefined): boolean {
  if (item.type === "part_items") return describedRows(readPartRows(answer)).length === 0;
  const value = readOperation(answer);
  return !value.operation.trim() && !value.checklist.trim();
}

/** value_json enviado: só linhas com descrição; operação/checklist sem espaços nas pontas. */
export function freeObjectPayload(item: Pick<FormItem, "type">, answer: DraftAnswer): Record<string, unknown> {
  if (item.type === "part_items") return { items: describedRows(readPartRows(answer)) };
  const value = readOperation(answer);
  return { operation: value.operation.trim(), checklist: value.checklist.trim() };
}

export function freeObjectError(item: Pick<FormItem, "type" | "label">, answer: DraftAnswer): string | undefined {
  if (item.type === "part_items") {
    const rows = readPartRows(answer);
    if (rows.some((row) => row.description.length > MAX_FREE_TEXT)) return `O texto de “${item.label}” é longo demais.`;
    return partItemsError(rows);
  }
  const value = readOperation(answer);
  return value.operation.length > MAX_FREE_TEXT || value.checklist.length > MAX_FREE_TEXT ? `O texto de “${item.label}” é longo demais.` : undefined;
}

// --- Quantidade (decimal pt-BR, até 3 casas) ---

/** 1 -> "1"; 1.5 -> "1,5"; 0.125 -> "0,125". */
export function formatQuantity(value: number): string {
  if (!Number.isFinite(value)) return "0";
  const rounded = Math.round(value * 10 ** MAX_QUANTITY_DECIMALS) / 10 ** MAX_QUANTITY_DECIMALS;
  return String(rounded).replace(".", ",");
}

/** Limpa o que foi digitado: só dígitos e uma vírgula (o ponto vira vírgula), no máximo 3 casas. */
export function sanitizeQuantityInput(input: string): string {
  const normalized = input.replace(/\./g, ",").replace(/[^\d,]/g, "");
  const comma = normalized.indexOf(",");
  if (comma < 0) return normalized;
  const integer = normalized.slice(0, comma);
  const decimals = normalized.slice(comma + 1).replace(/,/g, "").slice(0, MAX_QUANTITY_DECIMALS);
  return `${integer},${decimals}`;
}

/** Texto digitado -> número (vazio ou só "," = 0). */
export function parseQuantity(input: string): number {
  const clean = sanitizeQuantityInput(input);
  if (clean === "" || clean === ",") return 0;
  const value = Number(clean.replace(",", "."));
  return Number.isFinite(value) ? value : 0;
}

/** Botões `+` / `-`: soma ou tira 1, mantendo o mínimo 1 (para tirar a peça há o botão `Remover`). */
export function stepQuantity(value: number, delta: 1 | -1): number {
  const next = Math.round((value + delta) * 10 ** MAX_QUANTITY_DECIMALS) / 10 ** MAX_QUANTITY_DECIMALS;
  return next < MIN_PART_QUANTITY ? MIN_PART_QUANTITY : next;
}
