/**
 * Lógica pura da tabela compartilhada (`EnterpriseExcelGrid`):
 * - paginação unificada com carregamento sob demanda no servidor (`hasMore` / `onLoadMore`);
 * - rótulos do rodapé ("Exibindo 1 - 20 de mais de 30") e aviso discreto de escopo de filtro;
 * - capacidades por coluna (ordenar, filtrar, agrupar e exportar), desligadas por padrão em `actions`.
 */
import { clampPage, rangeLabel, totalPages } from "./table-format";

export interface GridColumnMeta {
  key: string;
  confidential?: boolean;
  exportable?: boolean;
  sortable?: boolean;
  filterable?: boolean;
  groupable?: boolean;
}

export function isActionColumnKey(key: string): boolean {
  return key === "actions";
}

/** Coluna de ações e colunas protegidas já nascem sem ordenação; demais aceitam `sortable: false`. */
export function isColumnSortable(col: GridColumnMeta): boolean {
  if (col.confidential || isActionColumnKey(col.key)) return false;
  return col.sortable !== false;
}

/** Coluna de ações e colunas protegidas já nascem sem filtro; demais aceitam `filterable: false`. */
export function isColumnFilterable(col: GridColumnMeta): boolean {
  if (col.confidential || isActionColumnKey(col.key)) return false;
  return col.filterable !== false;
}

/** Coluna entra em "Agrupar por" apenas quando não é protegida nem de ações e permite agrupar. */
export function isColumnGroupable(col: GridColumnMeta): boolean {
  if (col.confidential || isActionColumnKey(col.key)) return false;
  if (col.groupable !== undefined) return col.groupable;
  return col.sortable !== false && col.filterable !== false;
}

export function isColumnExportable(col: GridColumnMeta): boolean {
  return col.exportable !== false && !isActionColumnKey(col.key);
}

export interface GridAdvanceInput {
  currentPage: number;
  pageSize: number;
  filteredCount: number;
  hasMore: boolean;
  loadingMore?: boolean;
  canLoadMore: boolean;
}

export interface GridAdvanceDecision {
  canAdvance: boolean;
  shouldLoadMore: boolean;
  targetPage: number;
}

/**
 * Decide a ação do botão "Próxima página":
 * - enquanto ainda há páginas locais completas, só avança localmente;
 * - ao entrar numa última página carregada incompleta (ex.: 30 linhas com página de 20), já pede mais
 *   ao servidor para completar a página com as linhas novas;
 * - na última página carregada com `hasMore`, permanece habilitado, busca mais e leva à página onde
 *   começam as linhas novas (sem pular registros).
 */
export function decideGridAdvance(input: GridAdvanceInput): GridAdvanceDecision {
  const loadedPages = totalPages(input.pageSize, input.filteredCount);
  const safePage = clampPage(input.currentPage, input.pageSize, input.filteredCount);
  const serverCanProvideMore = input.hasMore && input.canLoadMore;

  if (input.loadingMore) {
    return { canAdvance: false, shouldLoadMore: false, targetPage: safePage };
  }

  if (safePage < loadedPages) {
    const targetPage = safePage + 1;
    const nextPageIncomplete = input.filteredCount < targetPage * input.pageSize;
    return {
      canAdvance: true,
      shouldLoadMore: nextPageIncomplete && serverCanProvideMore,
      targetPage,
    };
  }

  if (serverCanProvideMore) {
    return {
      canAdvance: true,
      shouldLoadMore: true,
      targetPage: Math.floor(input.filteredCount / input.pageSize) + 1,
    };
  }

  return { canAdvance: false, shouldLoadMore: false, targetPage: safePage };
}

export function gridFooterRangeLabel(params: {
  currentPage: number;
  pageSize: number;
  filteredCount: number;
  hasMore: boolean;
  hasRowFilter: boolean;
}): string {
  return rangeLabel(
    params.currentPage,
    params.pageSize,
    params.filteredCount,
    params.hasMore && !params.hasRowFilter,
  );
}

export function gridPageIndicator(params: {
  currentPage: number;
  pageSize: number;
  filteredCount: number;
  hasMore: boolean;
}): string {
  const loadedPages = totalPages(params.pageSize, params.filteredCount);
  const safePage = clampPage(params.currentPage, params.pageSize, params.filteredCount);
  const format = new Intl.NumberFormat("pt-BR");
  if (params.hasMore) {
    return `Página ${format.format(safePage)}`;
  }
  return `${format.format(safePage)} de ${format.format(loadedPages)}`;
}

export interface GridRefinementState {
  globalSearch: string;
  columnSearchText: Readonly<Record<string, string>>;
  columnExcludedValues: Readonly<Record<string, readonly string[]>>;
  groupByKey: string;
  sortRulesCount: number;
}

export function countActiveRowFilters(
  state: Pick<GridRefinementState, "globalSearch" | "columnSearchText" | "columnExcludedValues">,
): number {
  return (
    Object.values(state.columnExcludedValues).reduce((acc, arr) => acc + (arr.length > 0 ? 1 : 0), 0) +
    Object.values(state.columnSearchText).reduce((acc, txt) => acc + (txt.trim() ? 1 : 0), 0) +
    (state.globalSearch.trim() ? 1 : 0)
  );
}

/**
 * Aviso discreto quando ainda há registros no servidor e algum filtro, pesquisa, agrupamento ou
 * ordenação está ativo sobre o conjunto já carregado.
 */
export function loadedRowsScopeNotice(params: {
  hasMore: boolean;
  loadedCount: number;
  state: GridRefinementState;
}): string | null {
  if (!params.hasMore || params.loadedCount <= 0) return null;
  const rowFilters = countActiveRowFilters(params.state);
  const hasGrouping = Boolean(params.state.groupByKey && params.state.groupByKey !== "none");
  const hasSorting = params.state.sortRulesCount > 0;
  if (rowFilters === 0 && !hasGrouping && !hasSorting) return null;

  const format = new Intl.NumberFormat("pt-BR");
  if (params.loadedCount === 1) {
    return "Pesquisa, filtro e agrupamento valem só para o registro já carregado.";
  }
  return `Pesquisa, filtro e agrupamento valem só para os ${format.format(params.loadedCount)} registros já carregados.`;
}

export function prevPageButtonTitle(currentPage: number): string {
  return currentPage <= 1 ? "Você já está na primeira página" : "Página anterior";
}

export function nextPageButtonTitle(params: {
  canAdvance: boolean;
  shouldLoadMore: boolean;
  loadingMore?: boolean;
}): string {
  if (params.loadingMore) return "Carregando mais registros…";
  if (!params.canAdvance) return "Você já está na última página";
  if (params.shouldLoadMore) return "Próxima página (carrega mais registros)";
  return "Próxima página";
}
