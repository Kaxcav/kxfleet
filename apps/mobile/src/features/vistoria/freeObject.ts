import type { DraftAnswer, TemplateItem } from "../../types";

// Respostas estruturadas de part_items ("Itens") e change_operation ("Mudar Operação"), SPEC onda 4 B.
// Rascunhos antigos gravaram esses tipos como {"text": "..."}; a leitura converte sem perder o texto.

export interface PartRow {
  description: string;
  quantity: number;
}

export interface OperationValue {
  operation: string;
  checklist: string;
}

export const PART_ZERO_MESSAGE = "Quantidade 0 não são aceitos.\nInforme a quantidade ou remova os itens não desejados.";
export const MAX_QUANTITY_DECIMALS = 3;
export const MAX_FREE_TEXT = 2000;

function textOf(answer: DraftAnswer | undefined): string {
  const text = answer?.valueJson?.text;
  return typeof text === "string" ? text : "";
}

function finiteQuantity(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
}

/**
 * Linhas para o editor (inclui linhas ainda sem descrição). Sem `items` e com `{text}` antigo,
 * vira uma linha com essa descrição e quantidade 1. Sem nada, lista vazia.
 */
export function readPartRows(answer: DraftAnswer | undefined): PartRow[] {
  const raw = answer?.valueJson?.items;
  if (Array.isArray(raw)) {
    const rows: PartRow[] = [];
    for (const entry of raw) {
      if (!entry || typeof entry !== "object") continue;
      const candidate = entry as Record<string, unknown>;
      rows.push({ description: typeof candidate.description === "string" ? candidate.description : "", quantity: finiteQuantity(candidate.quantity) });
    }
    return rows;
  }
  const legacy = textOf(answer).trim();
  return legacy ? [{ description: legacy, quantity: 1 }] : [];
}

/** Só as linhas com descrição entram na resposta (SPEC B). */
export function describedRows(rows: readonly PartRow[]): PartRow[] {
  return rows.filter((row) => row.description.trim() !== "").map((row) => ({ description: row.description.trim(), quantity: row.quantity }));
}

/** Mensagem de erro das linhas de part_items, ou undefined. Quantidade 0 numa linha preenchida é recusada. */
export function partItemsError(rows: readonly PartRow[]): string | undefined {
  return describedRows(rows).some((row) => !(row.quantity > 0)) ? PART_ZERO_MESSAGE : undefined;
}

export function readOperation(answer: DraftAnswer | undefined): OperationValue {
  const raw = answer?.valueJson;
  const operation = typeof raw?.operation === "string" ? raw.operation : undefined;
  const checklist = typeof raw?.checklist === "string" ? raw.checklist : undefined;
  if (operation === undefined && checklist === undefined) return { operation: textOf(answer), checklist: "" };
  return { operation: operation ?? "", checklist: checklist ?? "" };
}

/** Resposta no formato antigo ({"text"}), sem as chaves novas. */
function isLegacyText(item: Pick<TemplateItem, "type">, answer: DraftAnswer): boolean {
  const raw = answer.valueJson;
  if (!raw || typeof raw.text !== "string") return false;
  return item.type === "part_items" ? !Array.isArray(raw.items) : raw.operation === undefined && raw.checklist === undefined;
}

/** Resposta de part_items/change_operation sem conteúdo. */
export function freeObjectBlank(item: Pick<TemplateItem, "type">, answer: DraftAnswer | undefined): boolean {
  if (item.type === "part_items") return describedRows(readPartRows(answer)).length === 0;
  const value = readOperation(answer);
  return !value.operation.trim() && !value.checklist.trim();
}

/** value_json enviado: só linhas com descrição; operação/checklist sem espaços nas pontas. */
export function freeObjectPayload(item: Pick<TemplateItem, "type">, answer: DraftAnswer): Record<string, unknown> {
  // Rascunho antigo que ainda não foi editado no editor novo segue enviando {"text"} como sempre.
  if (isLegacyText(item, answer)) return { text: textOf(answer).trim() };
  if (item.type === "part_items") return { items: describedRows(readPartRows(answer)) };
  const value = readOperation(answer);
  return { operation: value.operation.trim(), checklist: value.checklist.trim() };
}

/** Erro de validação (além da obrigatoriedade) de part_items/change_operation. */
export function freeObjectError(item: Pick<TemplateItem, "type" | "label">, answer: DraftAnswer): string | undefined {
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

/** Botões `+` / `-`: soma ou tira 1, sem passar de 0 e sem erro de ponto flutuante. */
export function stepQuantity(value: number, delta: 1 | -1): number {
  const next = Math.round((value + delta) * 10 ** MAX_QUANTITY_DECIMALS) / 10 ** MAX_QUANTITY_DECIMALS;
  return next < 0 ? 0 : next;
}
