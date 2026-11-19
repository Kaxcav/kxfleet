/**
 * Textos e regras de tabela compartilhados (SPEC: "Exibindo X - Y de Z", 20/50/100, vazio, "--", Tabela/Cartões).
 *
 * Como usar:
 *   rangeLabel(page, pageSize, total, hasMore) -> "Exibindo 1 - 20 de 134" ou "Exibindo 1 - 20 de mais de 30"
 *   cursorRangeLabel(antes, mostradas)         -> "Exibindo 21 - 40" (lista por cursor, total desconhecido)
 *   pageSlice(rows, page, pageSize)    -> linhas da página (página começa em 1)
 *   clampPage(page, pageSize, total)   -> página válida depois de filtrar
 *   cellText(value)                    -> "--" para valor ausente
 *   PAGE_SIZES = [20, 50, 100]; EMPTY_TABLE_TEXT = "Nenhum registro."
 *   VIEW_MODE_LABELS.table / .cards    -> "Tabela" / "Cartões" (use nos botões de alternar modo)
 */
import { MISSING_VALUE } from "./labels";

export const PAGE_SIZES = [20, 50, 100] as const;
export type PageSize = (typeof PAGE_SIZES)[number];
export const DEFAULT_PAGE_SIZE: PageSize = 20;
export const EMPTY_TABLE_TEXT = "Nenhum registro.";
export const VIEW_MODE_LABELS = { table: "Tabela", cards: "Cartões" } as const;

export function totalPages(pageSize: number, total: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

export function clampPage(page: number, pageSize: number, total: number): number {
  return Math.min(Math.max(1, page), totalPages(pageSize, total));
}

export function rangeLabel(page: number, pageSize: number, total: number, hasMore = false): string {
  if (total === 0) return "Exibindo 0 de 0";
  const safePage = clampPage(page, pageSize, total);
  const first = (safePage - 1) * pageSize + 1;
  const last = Math.min(safePage * pageSize, total);
  const format = new Intl.NumberFormat("pt-BR");
  const totalText = hasMore ? `mais de ${format.format(total)}` : format.format(total);
  return `Exibindo ${format.format(first)} - ${format.format(last)} de ${totalText}`;
}

/**
 * Variante por cursor (o total não é conhecido): "Exibindo 21 - 40".
 * `before` é quantas linhas vieram nas páginas anteriores (a página pode ter menos linhas que o pedido).
 */
export function cursorRangeLabel(before: number, shown: number): string {
  if (shown === 0) return "Exibindo 0";
  const format = new Intl.NumberFormat("pt-BR");
  return `Exibindo ${format.format(before + 1)} - ${format.format(before + shown)}`;
}

export function pageSlice<T>(rows: readonly T[], page: number, pageSize: number): T[] {
  const safePage = clampPage(page, pageSize, rows.length);
  return rows.slice((safePage - 1) * pageSize, safePage * pageSize);
}

export function cellText(value: unknown): string {
  return value === null || value === undefined || value === "" ? MISSING_VALUE : String(value);
}
