/**
 * Tabela compartilhada (nome histórico "grid"). Modos de exibição "Tabela" e "Cartões" ficam nas telas:
 * use VIEW_MODE_LABELS de ./table-format. Padrões desta tabela: "Exibindo X - Y de Z", linhas 20/50/100,
 * vazio "Nenhum registro.", valor ausente "--". Os botões de exportar obedecem à chave da Central de controle.
 */
import { useQuery } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { Fragment, isValidElement, type ReactNode, useMemo, useState } from "react";
import { ACCESS_KEYS, useAccess } from "../../lib/access-projection";
import { bootstrapQueryOptions } from "../../lib/auth";
import {
  ArrowDownAZ,
  ArrowUpAZ,
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  FolderTree,
  Lock,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  Checkbox,
  type DomainStatus,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  STATUS_LABELS,
  StatusBadge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "ui";
import {
  type EnterpriseGridColumn,
  type ExportColumnSpec,
  type LayoutDensity,
  exportedByText,
  exportSanitizedToCsv,
  exportSanitizedToPdf,
  isValueMarkedConfidential,
  maskConfidentialString,
  PROTECTED_MARK,
  sanitizeDatasetForNonConfidentialExport,
  useEnterpriseStore,
} from "../../lib/enterprise-lgpd";
import { buildXlsx, XLSX_MIME_TYPE } from "../../lib/xlsx-writer";
import { MISSING_VALUE, plural } from "./labels";
import {
  countActiveRowFilters,
  decideGridAdvance,
  gridFooterRangeLabel,
  gridPageIndicator,
  isColumnExportable,
  isColumnFilterable,
  isColumnGroupable,
  isColumnSortable,
  loadedRowsScopeNotice,
  nextPageButtonTitle,
  prevPageButtonTitle,
} from "./enterprise-grid-logic";
import { clampPage, DEFAULT_PAGE_SIZE, EMPTY_TABLE_TEXT, pageSlice, PAGE_SIZES } from "./table-format";

export interface EnterpriseExcelGridColumn<Row> extends EnterpriseGridColumn<Row> {
  renderCell?: (row: Row) => ReactNode;
  /** Valor formatado para busca, filtro, agrupamento e exportação quando difere do valor cru de ordenação. */
  getExportValue?: (row: Row) => string | number | boolean | null | undefined;
  /** Define se a coluna entra nas exportações (padrão: true, exceto coluna de ações). */
  exportable?: boolean;
  /** Define se a coluna pode ser ordenada (padrão: true, exceto coluna de ações e colunas protegidas). */
  sortable?: boolean;
  /** Define se a coluna pode ser filtrada (padrão: true, exceto coluna de ações e colunas protegidas). */
  filterable?: boolean;
  /** Define se a coluna entra em "Agrupar por" (padrão: segue colunas ordenáveis e filtráveis, exceto ações e protegidas). */
  groupable?: boolean;
  numericSummary?: "sum" | "avg" | "count";
}

function extractRenderedTextRaw(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) {
    return node.map((child) => extractRenderedTextRaw(child)).join("");
  }
  if (isValidElement(node)) {
    if (node.type === Button || node.type === Checkbox || node.type === "button" || node.type === "input") {
      return "";
    }
    if (node.type === StatusBadge) {
      const props = node.props as { status?: DomainStatus; label?: string };
      if (typeof props.label === "string" && props.label.trim() !== "") return props.label;
      if (props.status && props.status in STATUS_LABELS) return STATUS_LABELS[props.status];
      return "";
    }
    const props = node.props as { children?: ReactNode };
    const inner = extractRenderedTextRaw(props.children);
    if (node.type === "p" || node.type === "div" || node.type === "li") {
      return inner ? `\n${inner}\n` : "";
    }
    return inner;
  }
  return "";
}

/** Extrai o texto visível produzido por `renderCell` sem acionar botões de ação. */
export function extractRenderedCellText(node: ReactNode): string {
  return extractRenderedTextRaw(node)
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n+ */g, " · ")
    .replace(/^( · )+|( · )+$/g, "")
    .trim();
}

function resolveColumnExportValue<Row>(
  col: EnterpriseExcelGridColumn<Row>,
  row: Row,
): string | number | boolean | null | undefined {
  if (col.getExportValue) {
    return col.getExportValue(row);
  }
  if (col.renderCell && !col.confidential) {
    const rendered = extractRenderedCellText(col.renderCell(row));
    if (rendered !== "") {
      return rendered;
    }
  }
  return col.getValue(row);
}

function resolveColumnDisplayText<Row>(col: EnterpriseExcelGridColumn<Row>, row: Row): string {
  const val = resolveColumnExportValue(col, row);
  return val === null || val === undefined || val === "" ? MISSING_VALUE : String(val);
}

function normalizeExportFilename(name: string): string {
  return (
    name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "planilha"
  );
}

function downloadXlsxFile(bytes: Uint8Array, filename: string): void {
  const copy = new Uint8Array(bytes);
  const blob = new Blob([copy], { type: XLSX_MIME_TYPE });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export const GRID_HEADER_SELECT_LABEL = "Selecionar todos da página visível";

export interface GridSelectionState {
  enabled: boolean;
  selectedSet: Set<string>;
  selectedCount: number;
  pageSelectedCount: number;
  allPageSelected: boolean;
  somePageSelected: boolean;
  headerChecked: boolean | "indeterminate";
  extraColumnsCount: 0 | 1;
}

export function toSelectedIdSet(selectedIds?: ReadonlySet<string> | readonly string[]): Set<string> {
  if (!selectedIds) return new Set<string>();
  return new Set<string>(selectedIds);
}

/**
 * Calcula o estado da seleção da tabela comum.
 * Quando `selectable` não está ligado (padrão), a seleção fica inteiramente desligada e não adiciona coluna.
 */
export function resolveGridSelectionState(params: {
  selectable?: boolean;
  pageRowIds: readonly string[];
  selectedIds?: ReadonlySet<string> | readonly string[];
}): GridSelectionState {
  if (!params.selectable) {
    return {
      enabled: false,
      selectedSet: new Set<string>(),
      selectedCount: 0,
      pageSelectedCount: 0,
      allPageSelected: false,
      somePageSelected: false,
      headerChecked: false,
      extraColumnsCount: 0,
    };
  }
  const selectedSet = toSelectedIdSet(params.selectedIds);
  let pageSelectedCount = 0;
  for (const id of params.pageRowIds) {
    if (selectedSet.has(id)) pageSelectedCount += 1;
  }
  const allPageSelected = params.pageRowIds.length > 0 && pageSelectedCount === params.pageRowIds.length;
  const somePageSelected = pageSelectedCount > 0 && !allPageSelected;
  const headerChecked: boolean | "indeterminate" = allPageSelected
    ? true
    : somePageSelected
      ? "indeterminate"
      : false;

  return {
    enabled: true,
    selectedSet,
    selectedCount: selectedSet.size,
    pageSelectedCount,
    allPageSelected,
    somePageSelected,
    headerChecked,
    extraColumnsCount: 1,
  };
}

/** Alterna a seleção de uma linha quando `selectable` está ligado. */
export function toggleGridRowSelection(params: {
  selectable?: boolean;
  selectedIds?: ReadonlySet<string> | readonly string[];
  rowId: string;
}): Set<string> {
  if (!params.selectable) return new Set<string>();
  const next = toSelectedIdSet(params.selectedIds);
  if (!params.rowId) return next;
  if (next.has(params.rowId)) {
    next.delete(params.rowId);
  } else {
    next.add(params.rowId);
  }
  return next;
}

/**
 * Alterna a seleção das linhas da página visível:
 * - se todas as linhas visíveis já estão marcadas, desmarca apenas as linhas da página visível;
 * - caso contrário, marca todas as linhas da página visível preservando seleções de outras páginas.
 */
export function toggleGridPageSelection(params: {
  selectable?: boolean;
  selectedIds?: ReadonlySet<string> | readonly string[];
  pageRowIds: readonly string[];
}): Set<string> {
  if (!params.selectable) return new Set<string>();
  const next = toSelectedIdSet(params.selectedIds);
  if (params.pageRowIds.length === 0) return next;
  const allSelected = params.pageRowIds.every((id) => next.has(id));
  if (allSelected) {
    for (const id of params.pageRowIds) {
      next.delete(id);
    }
  } else {
    for (const id of params.pageRowIds) {
      if (id) next.add(id);
    }
  }
  return next;
}

/** Rótulo acessível da caixa de seleção de cada linha. */
export function resolveRowSelectionLabel<Row>(params: {
  row: Row;
  rowIndex: number;
  rowId: string;
  columns: readonly EnterpriseExcelGridColumn<Row>[];
  getRowSelectionLabel?: (row: Row, index: number) => string;
}): string {
  if (params.getRowSelectionLabel) {
    const custom = params.getRowSelectionLabel(params.row, params.rowIndex).trim();
    if (custom) return custom;
  }
  const primaryCol = params.columns.find((col) => !col.confidential);
  if (primaryCol) {
    const text = resolveColumnDisplayText(primaryCol, params.row).trim();
    if (text && text !== MISSING_VALUE) {
      return `Selecionar ${text}`;
    }
  }
  return `Selecionar linha ${params.rowId}`;
}

export interface EnterpriseExcelGridProps<Row> {
  title: string;
  subtitle?: string;
  moduleName: string;
  rows: readonly Row[];
  columns: readonly EnterpriseExcelGridColumn<Row>[];
  getRowId: (row: Row, index: number) => string;
  onRowClick?: (row: Row) => void;
  defaultGroupByKey?: string;
  emptyMessage?: string;
  extraToolbarActions?: ReactNode;
  /** Indica que ainda existem mais registros no servidor além dos já carregados em `rows`. */
  hasMore?: boolean;
  /** Indica que uma busca por mais registros está em andamento. */
  loadingMore?: boolean;
  /** Pede mais registros ao servidor ao avançar na última página carregada. */
  onLoadMore?: () => unknown;
  /** Liga a coluna de seleção por linha e no cabeçalho (desligada por padrão). */
  selectable?: boolean;
  /** Conjunto ou lista de chaves selecionadas. */
  selectedIds?: ReadonlySet<string> | readonly string[];
  /** Recebe o novo conjunto de chaves selecionadas ao marcar/desmarcar linha ou página visível. */
  onSelectedIdsChange?: (selectedIds: Set<string>) => void;
  /** Chave de seleção da linha (padrão: `getRowId`). */
  getRowKey?: (row: Row, index: number) => string;
  /** Rótulo acessível personalizado para a caixa de seleção da linha. */
  getRowSelectionLabel?: (row: Row, index: number) => string;
}

interface SortRule {
  key: string;
  direction: "asc" | "desc";
}

export function EnterpriseExcelGrid<Row>({
  title,
  subtitle,
  moduleName,
  rows,
  columns,
  getRowId,
  onRowClick,
  defaultGroupByKey = "none",
  emptyMessage = EMPTY_TABLE_TEXT,
  extraToolbarActions,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  selectable = false,
  selectedIds,
  onSelectedIdsChange,
  getRowKey,
  getRowSelectionLabel,
}: EnterpriseExcelGridProps<Row>) {
  const { state, setDensity } = useEnterpriseStore();
  const [globalSearch, setGlobalSearch] = useState("");
  const [sortRules, setSortRules] = useState<SortRule[]>([]);
  const [columnSearchText, setColumnSearchText] = useState<Record<string, string>>({});
  const [columnExcludedValues, setColumnExcludedValues] = useState<Record<string, string[]>>({});
  const [hiddenColumnKeys, setHiddenColumnKeys] = useState<string[]>([]);
  const [groupByKey, setGroupByKey] = useState<string>(defaultGroupByKey);
  const [activeFilterColKey, setActiveFilterColKey] = useState<string | null>(null);
  const [showColumnChooser, setShowColumnChooser] = useState(false);
  const [exportStatusBanner, setExportStatusBanner] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);

  const visibleColumns = useMemo(
    () => columns.filter((col) => !hiddenColumnKeys.includes(col.key)),
    [columns, hiddenColumnKeys],
  );

  // Valores únicos por coluna para o filtro de valores
  const uniqueValuesByColumn = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const col of columns) {
      if (!isColumnFilterable(col)) {
        map[col.key] = [];
        continue;
      }
      const set = new Set<string>();
      for (const row of rows) {
        set.add(resolveColumnDisplayText(col, row));
      }
      map[col.key] = Array.from(set).sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));
    }
    return map;
  }, [columns, rows]);

  // Apply global search + Excel per-column value filters + per-column text search
  const filteredRows = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return rows.filter((row) => {
      if (q) {
        const matchesGlobal = visibleColumns.some((col) => {
          if (!isColumnFilterable(col)) return false; // Colunas protegidas, de seleção ou de ações não entram na busca
          return resolveColumnDisplayText(col, row).toLowerCase().includes(q);
        });
        if (!matchesGlobal) return false;
      }

      for (const col of columns) {
        if (!isColumnFilterable(col)) continue;
        const excluded = columnExcludedValues[col.key];
        const colValue = resolveColumnDisplayText(col, row);

        if (excluded && excluded.includes(colValue)) {
          return false;
        }

        const subSearch = (columnSearchText[col.key] ?? "").trim().toLowerCase();
        if (subSearch) {
          if (!colValue.toLowerCase().includes(subSearch)) {
            return false;
          }
        }
      }
      return true;
    });
  }, [rows, visibleColumns, columns, globalSearch, columnExcludedValues, columnSearchText]);

  // Apply multi-column sorting
  const sortedRows = useMemo(() => {
    if (sortRules.length === 0) return filteredRows;
    const copy = [...filteredRows];
    copy.sort((a, b) => {
      for (const rule of sortRules) {
        const col = columns.find((c) => c.key === rule.key);
        if (!col || !isColumnSortable(col)) continue;
        const va = col.getValue(a);
        const vb = col.getValue(b);
        if (va === vb) continue;
        if (va === null || va === undefined) return 1;
        if (vb === null || vb === undefined) return -1;
        const cmp =
          typeof va === "number" && typeof vb === "number"
            ? va - vb
            : String(va).localeCompare(String(vb), "pt-BR", { numeric: true, sensitivity: "base" });
        if (cmp !== 0) {
          return rule.direction === "asc" ? cmp : -cmp;
        }
      }
      return 0;
    });
    return copy;
  }, [filteredRows, sortRules, columns]);

  // Página atual (a página volta a ser válida quando os filtros reduzem o total)
  const currentPage = clampPage(page, pageSize, sortedRows.length);
  const pageRows = useMemo(() => pageSlice(sortedRows, currentPage, pageSize), [sortedRows, currentPage, pageSize]);

  // Agrupamento (dentro da página exibida)
  const groupedRows = useMemo(() => {
    if (!groupByKey || groupByKey === "none") return null;
    const groupCol = columns.find((c) => c.key === groupByKey);
    if (!groupCol || !isColumnGroupable(groupCol)) return null;
    const groups = new Map<string, Row[]>();
    for (const row of pageRows) {
      const raw = resolveColumnExportValue(groupCol, row);
      const label = raw === null || raw === undefined || raw === "" || raw === MISSING_VALUE ? "Sem valor" : String(raw);
      const list = groups.get(label) ?? [];
      list.push(row);
      groups.set(label, list);
    }
    return Array.from(groups.entries());
  }, [groupByKey, pageRows, columns]);

  const toggleSort = (colKey: string, multi: boolean) => {
    const col = columns.find((c) => c.key === colKey);
    if (!col || !isColumnSortable(col)) return;
    setPage(1);
    setSortRules((prev) => {
      const existing = prev.find((r) => r.key === colKey);
      if (!existing) {
        const nextRule: SortRule = { key: colKey, direction: "asc" };
        return multi ? [...prev, nextRule] : [nextRule];
      }
      if (existing.direction === "asc") {
        return prev.map((r) => (r.key === colKey ? { ...r, direction: "desc" } : r));
      }
      return prev.filter((r) => r.key !== colKey);
    });
  };

  const toggleExcludedValue = (colKey: string, value: string) => {
    setPage(1);
    setColumnExcludedValues((prev) => {
      const current = prev[colKey] ?? [];
      const next = current.includes(value)
        ? current.filter((v) => v !== value)
        : [...current, value];
      return { ...prev, [colKey]: next };
    });
  };

  const clearAllFilters = () => {
    setPage(1);
    setGlobalSearch("");
    setSortRules([]);
    setColumnSearchText({});
    setColumnExcludedValues({});
    setGroupByKey("none");
  };

  // Central de controle: a exportação desta grade é feita no navegador, então a chave
  // "Exportar" precisa ser respeitada aqui — o servidor não tem como recusar.
  const exportEnabled = useAccess().isEnabled(ACCESS_KEYS.exportarPlanilha);
  const search = useSearch({ strict: false });
  const bootstrap = useQuery(bootstrapQueryOptions(search.tenant));
  const loggedInGeneratedBy = bootstrap.data
    ? exportedByText(bootstrap.data.user.name, bootstrap.data.user.email)
    : "--";
  const exportOptions = loggedInGeneratedBy !== "--" ? { generatedBy: loggedInGeneratedBy } : undefined;

  const handleExport = (format: "pdf" | "xlsx" | "csv") => {
    if (!exportEnabled) return;
    const baseFilename = normalizeExportFilename(moduleName);
    const filteredExportCols = visibleColumns.filter(isColumnExportable);
    const activeSourceCols = filteredExportCols.length > 0 ? filteredExportCols : visibleColumns;
    const exportColumns: ExportColumnSpec<Row>[] = activeSourceCols.map((col) => ({
      key: col.key,
      label: col.label,
      header: col.header,
      confidential: col.confidential,
      lgpdClassification: col.lgpdClassification,
      isRowCellConfidential: (row: Row) =>
        Boolean(col.isRowCellConfidential?.(row)) || isValueMarkedConfidential(col.getValue(row)),
      getValue: (row: Row) => resolveColumnExportValue(col, row),
    }));

    const protectedNote = (columnCount: number, cellCount: number) =>
      columnCount + cellCount === 0 ? "" : ` Ficaram de fora ${plural(columnCount, "coluna protegida", "colunas protegidas")} e ${plural(cellCount, "valor protegido", "valores protegidos")}.`;
    if (format === "csv") {
      const res = exportSanitizedToCsv(sortedRows, exportColumns, title, baseFilename, exportOptions);
      setExportStatusBanner(
        `Arquivo CSV gerado com ${plural(res.totalRowsExported, "linha", "linhas")}.${protectedNote(res.redactedColumnCount, res.redactedCellCount)}`,
      );
      return;
    }
    if (format === "xlsx") {
      const res = sanitizeDatasetForNonConfidentialExport({
        title,
        data: sortedRows,
        columns: exportColumns,
        excludeConfidentialColumnsCompletely: true,
        ...(exportOptions ? { generatedBy: exportOptions.generatedBy } : {}),
      });
      const nonConfidentialCols = activeSourceCols.filter((col) => !col.confidential);
      const xlsxRows: (string | number)[][] = res.rows.map((sanitizedRow, rowIdx) => {
        const sourceRow = sortedRows[rowIdx];
        return sanitizedRow.map((cellText, colIdx) => {
          if (cellText === PROTECTED_MARK || sourceRow === undefined) {
            return cellText;
          }
          const col = nonConfidentialCols[colIdx];
          if (!col) return cellText;
          const raw = resolveColumnExportValue(col, sourceRow);
          if (typeof raw === "number" && Number.isFinite(raw)) {
            return raw;
          }
          return cellText;
        });
      });
      const xlsxBytes = buildXlsx(title, res.headers, xlsxRows);
      downloadXlsxFile(xlsxBytes, `${baseFilename}-sem-dados-protegidos.xlsx`);
      setExportStatusBanner(
        `Planilha gerada com ${plural(res.totalRowsExported, "linha", "linhas")}.${protectedNote(res.redactedColumnCount, res.redactedCellCount)}`,
      );
      return;
    }
    const res = exportSanitizedToPdf(sortedRows, exportColumns, title, baseFilename, exportOptions);
    setExportStatusBanner(
      `Arquivo PDF gerado com ${plural(res.totalRowsExported, "linha", "linhas")}.${protectedNote(res.redactedColumnCount, res.redactedCellCount)}`,
    );
  };

  const densityPadding =
    state.layout.density === "compact"
      ? "px-2.5 py-1.5 text-xs"
      : state.layout.density === "comfortable"
        ? "px-4 py-3.5 text-sm"
        : "px-3 py-2.5 text-xs sm:text-sm";

  const activeFilterCol = useMemo(() => {
    if (!activeFilterColKey) return null;
    const found = columns.find((c) => c.key === activeFilterColKey) ?? null;
    if (!found) return null;
    if (!isColumnFilterable(found) && !found.confidential) return null;
    return found;
  }, [activeFilterColKey, columns]);

  const activeFilterCount = countActiveRowFilters({
    globalSearch,
    columnSearchText,
    columnExcludedValues,
  });

  const scopeNotice = loadedRowsScopeNotice({
    hasMore,
    loadedCount: rows.length,
    state: {
      globalSearch,
      columnSearchText,
      columnExcludedValues,
      groupByKey,
      sortRulesCount: sortRules.length,
    },
  });

  const advanceDecision = decideGridAdvance({
    currentPage,
    pageSize,
    filteredCount: sortedRows.length,
    hasMore,
    loadingMore,
    canLoadMore: Boolean(onLoadMore),
  });

  const handleNextPage = async () => {
    if (!advanceDecision.canAdvance) return;
    if (!advanceDecision.shouldLoadMore || !onLoadMore) {
      setPage(advanceDecision.targetPage);
      return;
    }
    const prevPage = currentPage;
    setPage(advanceDecision.targetPage);
    try {
      const result = await onLoadMore();
      if (
        result &&
        typeof result === "object" &&
        "isError" in result &&
        (result as { isError?: unknown }).isError === true
      ) {
        setPage(prevPage);
      }
    } catch {
      setPage(prevPage);
    }
  };

  const footerRangeText = gridFooterRangeLabel({
    currentPage,
    pageSize,
    filteredCount: sortedRows.length,
    hasMore,
    hasRowFilter: activeFilterCount > 0,
  });

  const pageIndicatorText = gridPageIndicator({
    currentPage,
    pageSize,
    filteredCount: sortedRows.length,
    hasMore,
  });

  const prevTitle = prevPageButtonTitle(currentPage);
  const nextTitle = nextPageButtonTitle({
    canAdvance: advanceDecision.canAdvance,
    shouldLoadMore: advanceDecision.shouldLoadMore,
    loadingMore,
  });

  const resolveKey = getRowKey ?? getRowId;
  const pageRowIds = useMemo(
    () => pageRows.map((row, index) => resolveKey(row, (currentPage - 1) * pageSize + index)),
    [pageRows, resolveKey, currentPage, pageSize],
  );
  const selection = useMemo(
    () => resolveGridSelectionState({ selectable, pageRowIds, selectedIds }),
    [selectable, pageRowIds, selectedIds],
  );
  const totalVisibleColSpan = visibleColumns.length + selection.extraColumnsCount;

  const renderDataRow = (row: Row, rowIndex: number) => {
    const rowId = getRowId(row, rowIndex);
    const selectionKey = resolveKey(row, rowIndex);
    const isRowSelected = selection.enabled && selection.selectedSet.has(selectionKey);
    return (
      <TableRow
        key={rowId}
        data-state={isRowSelected ? "selected" : undefined}
        className={onRowClick ? "cursor-pointer hover:bg-muted/60" : "hover:bg-muted/40"}
        onClick={() => onRowClick?.(row)}
      >
        {selection.enabled && (
          <TableCell
            className={`w-10 ${densityPadding}`}
            onClick={(e) => e.stopPropagation()}
          >
            <Checkbox
              checked={isRowSelected}
              aria-label={resolveRowSelectionLabel({
                row,
                rowIndex,
                rowId: selectionKey,
                columns: visibleColumns,
                getRowSelectionLabel,
              })}
              onCheckedChange={() => {
                onSelectedIdsChange?.(
                  toggleGridRowSelection({
                    selectable,
                    selectedIds: selection.selectedSet,
                    rowId: selectionKey,
                  }),
                );
              }}
            />
          </TableCell>
        )}
        {visibleColumns.map((col) => {
          const rawValue = col.getValue(row);
          const stringValue =
            rawValue === null || rawValue === undefined || rawValue === "" ? MISSING_VALUE : String(rawValue);

          if (col.confidential) {
            return (
              <TableCell
                key={col.key}
                className={densityPadding}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className="inline-flex items-center gap-1 rounded border border-status-fail/30 bg-status-fail/10 px-1.5 py-0.5 font-mono text-[11px] text-status-fail"
                    title="Campo protegido. Para ver o valor, abra o detalhe do checklist."
                  >
                    <Lock className="size-3 shrink-0" aria-hidden="true" />
                    {maskConfidentialString(stringValue).replace(` ${PROTECTED_MARK}`, "")}
                  </span>
                  <span className="text-[11px] text-muted-foreground">Protegido</span>
                </div>
              </TableCell>
            );
          }

          return (
            <TableCell key={col.key} className={densityPadding}>
              {col.renderCell ? col.renderCell(row) : stringValue}
            </TableCell>
          );
        })}
      </TableRow>
    );
  };

  return (
    <Card className="border border-border shadow-sm rounded-lg overflow-hidden">
      <CardContent className="space-y-3 p-4 bg-background">
        {/* Top Header: Title + Export Buttons (Item 4, 5, 6) */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold tracking-tight text-foreground">{title}</h3>
            </div>
            {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {extraToolbarActions}
            {exportEnabled ? (
              <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="rounded-sm border-border text-foreground hover:bg-muted"
                onClick={() => handleExport("pdf")}
                title="Gera um PDF com as linhas filtradas, sem as colunas protegidas"
              >
                <FileText className="size-3.5 mr-1" aria-hidden="true" />
                Exportar PDF
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="rounded-sm border-border text-foreground hover:bg-muted"
                onClick={() => handleExport("xlsx")}
                title="Gera uma planilha (.xlsx) com as linhas filtradas, sem as colunas protegidas"
              >
                <FileSpreadsheet className="size-3.5 text-status-ok mr-1" aria-hidden="true" />
                Exportar planilha (.xlsx)
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="rounded-sm border-border text-foreground hover:bg-muted"
                onClick={() => handleExport("csv")}
                title="Gera um arquivo CSV com as linhas filtradas, sem as colunas protegidas"
              >
                <Download className="size-3.5 mr-1" aria-hidden="true" />
                Exportar CSV
              </Button>
              </>
            ) : null}
          </div>
        </div>

        {/* Aviso depois de exportar */}
        {exportStatusBanner && (
          <div role="status" className="flex items-center justify-between gap-2 rounded border border-status-ok/40 bg-status-ok/10 px-3 py-2 text-xs text-status-ok">
            <div className="flex items-center gap-2">
              <Check className="size-4 shrink-0" aria-hidden="true" />
              <span>{exportStatusBanner}</span>
            </div>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-xs hover:bg-status-ok/20"
              onClick={() => setExportStatusBanner(null)}
            >
              Fechar
            </Button>
          </div>
        )}

        {/* Barra de controles: busca, agrupamento, colunas, densidade, limpar filtros */}
        <div className="flex flex-wrap items-center gap-2 rounded border border-border bg-muted/50 p-2">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 size-3.5 text-muted-foreground" aria-hidden="true" />
            <Input
              value={globalSearch}
              onChange={(e) => { setGlobalSearch(e.target.value); setPage(1); }}
              placeholder="Pesquisar"
              aria-label="Pesquisar na tabela"
              className="h-8 pl-8 text-xs bg-background rounded-sm border-border"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <FolderTree className="size-3.5 text-muted-foreground" aria-hidden="true" />
            <Select value={groupByKey} onValueChange={(value) => { setGroupByKey(value); setPage(1); }}>
              <SelectTrigger className="h-8 pointer-coarse:h-10 w-44 text-xs bg-background rounded-sm border-border" aria-label="Agrupar por coluna">
                <SelectValue placeholder="Agrupar por" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Sem agrupamento</SelectItem>
                {columns
                  .filter((c) => isColumnGroupable(c))
                  .map((col) => (
                    <SelectItem key={col.key} value={col.key}>
                      Agrupar: {col.label}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center gap-1.5">
            <SlidersHorizontal className="size-3.5 text-muted-foreground" aria-hidden="true" />
            <Select
              value={state.layout.density}
              onValueChange={(value) => setDensity(value as LayoutDensity)}
            >
              <SelectTrigger className="h-8 pointer-coarse:h-10 w-44 text-xs bg-background rounded-sm border-border" aria-label="Tamanho das linhas">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="compact">Linhas compactas</SelectItem>
                <SelectItem value="standard">Linhas padrão</SelectItem>
                <SelectItem value="comfortable">Linhas confortáveis</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 text-xs bg-background rounded-sm border-border text-foreground"
            onClick={() => setShowColumnChooser((v) => !v)}
          >
            <Columns3 className="size-3.5" aria-hidden="true" />
            Configurar colunas ({visibleColumns.length}/{columns.length})
          </Button>

          {(activeFilterCount > 0 || sortRules.length > 0 || groupByKey !== "none") && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-8 pointer-coarse:h-10 text-xs text-destructive hover:bg-destructive/10"
              onClick={clearAllFilters}
            >
              <X className="size-3.5" aria-hidden="true" />
              Limpar filtros ({activeFilterCount + sortRules.length})
            </Button>
          )}
        </div>

        {scopeNotice && (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-muted-foreground"
          >
            <span>{scopeNotice}</span>
            {onLoadMore && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-6 px-2 text-xs"
                disabled={loadingMore}
                onClick={() => {
                  void onLoadMore();
                }}
              >
                {loadingMore ? "Carregando mais…" : "Carregar mais"}
              </Button>
            )}
          </div>
        )}

        {/* Column Visibility Chooser Drawer */}
        {showColumnChooser && (
          <div className="rounded border border-border bg-card p-3 text-xs shadow-sm">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-semibold text-foreground">Escolha as colunas que aparecem na tabela</span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-6 text-xs"
                  onClick={() => setHiddenColumnKeys([])}
                >
                  Todas as colunas
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-6 text-xs"
                  onClick={() => setShowColumnChooser(false)}
                >
                  Concluir
                </Button>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {columns.map((col) => {
                const visible = !hiddenColumnKeys.includes(col.key);
                return (
                  <button
                    key={col.key}
                    type="button"
                    onClick={() => {
                      if (visible && visibleColumns.length <= 1) return;
                      setHiddenColumnKeys((prev) =>
                        visible ? [...prev, col.key] : prev.filter((k) => k !== col.key),
                      );
                    }}
                    className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-medium transition ${
                      visible
                        ? "border-primary/40 bg-primary/10 text-foreground"
                        : "border-border bg-muted/40 text-muted-foreground line-through"
                    }`}
                  >
                    {visible && <Check className="size-3 text-status-ok" aria-hidden="true" />}
                    {col.label}
                    {col.confidential && (
                      <Lock className="size-3 text-status-fail" aria-label="Campo protegido" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Painel de filtro da coluna */}
        {activeFilterCol && (
          <div className="rounded border border-primary/40 bg-card p-3 text-xs shadow-sm">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
              <div className="flex items-center gap-2">
                <Filter className="size-3.5 text-primary" aria-hidden="true" />
                <span className="font-semibold text-foreground">
                  Filtrar e ordenar: {activeFilterCol.label}
                </span>
                {activeFilterCol.confidential && (
                  <Badge variant="destructive" className="text-[10px] rounded-sm">
                    Coluna protegida
                  </Badge>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {isColumnSortable(activeFilterCol) && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs rounded-sm border-border text-foreground"
                      onClick={() => setSortRules([{ key: activeFilterCol.key, direction: "asc" }])}
                    >
                      <ArrowDownAZ className="size-3.5" aria-hidden="true" /> Ordenar A → Z
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs rounded-sm border-border text-foreground"
                      onClick={() => setSortRules([{ key: activeFilterCol.key, direction: "desc" }])}
                    >
                      <ArrowUpAZ className="size-3.5" aria-hidden="true" /> Ordenar Z → A
                    </Button>
                  </>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 text-xs"
                  onClick={() => setActiveFilterColKey(null)}
                >
                  Fechar
                </Button>
              </div>
            </div>

            {activeFilterCol.confidential ? (
              <p className="text-muted-foreground mt-2">
                Esta coluna guarda dados protegidos. Por segurança, ela não pode ser filtrada nem ordenada e fica fora das exportações.
              </p>
            ) : (
              <div className="space-y-2 mt-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    value={columnSearchText[activeFilterCol.key] ?? ""}
                    onChange={(e) => {
                      setPage(1);
                      setColumnSearchText((prev) => ({
                        ...prev,
                        [activeFilterCol.key]: e.target.value,
                      }));
                    }}
                    placeholder={`Contém texto em "${activeFilterCol.label}"`}
                    aria-label={`Filtrar por texto em ${activeFilterCol.label}`}
                    className="h-7 max-w-xs text-xs rounded-sm border-border"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 text-xs"
                    onClick={() =>
                      setColumnExcludedValues((prev) => ({ ...prev, [activeFilterCol.key]: [] }))
                    }
                  >
                    Marcar todos
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 text-xs"
                    onClick={() =>
                      setColumnExcludedValues((prev) => ({
                        ...prev,
                        [activeFilterCol.key]: uniqueValuesByColumn[activeFilterCol.key] ?? [],
                      }))
                    }
                  >
                    Desmarcar todos
                  </Button>
                </div>

                <div className="max-h-40 overflow-y-auto rounded border border-border bg-muted/50 p-2">
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-4">
                    {(uniqueValuesByColumn[activeFilterCol.key] ?? []).map((val) => {
                      const excluded = (columnExcludedValues[activeFilterCol.key] ?? []).includes(val);
                      return (
                        <label
                          key={val}
                          className="flex cursor-pointer items-center gap-1.5 rounded px-1.5 py-1 hover:bg-muted"
                        >
                          <input
                            type="checkbox"
                            checked={!excluded}
                            onChange={() => toggleExcludedValue(activeFilterCol.key, val)}
                            className="rounded-sm border-border text-primary focus:ring-ring"
                          />
                          <span className="truncate" title={val}>
                            {val}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Main Excel Data Grid */}
        <div className="overflow-x-auto rounded border border-border">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted border-b border-border hover:bg-muted">
                {selection.enabled && (
                  <TableHead className="w-10 px-3 whitespace-nowrap">
                    <Checkbox
                      checked={selection.headerChecked}
                      disabled={pageRowIds.length === 0}
                      aria-label={GRID_HEADER_SELECT_LABEL}
                      onCheckedChange={() => {
                        onSelectedIdsChange?.(
                          toggleGridPageSelection({
                            selectable,
                            selectedIds: selection.selectedSet,
                            pageRowIds,
                          }),
                        );
                      }}
                    />
                  </TableHead>
                )}
                {visibleColumns.map((col) => {
                  const sortable = isColumnSortable(col);
                  const filterable = isColumnFilterable(col);
                  const showFilterTrigger = filterable || Boolean(col.confidential);
                  const sortIndex = sortRules.findIndex((r) => r.key === col.key);
                  const sortRule = sortIndex >= 0 ? sortRules[sortIndex] : undefined;
                  const hasColFilter =
                    filterable &&
                    ((columnExcludedValues[col.key]?.length ?? 0) > 0 ||
                      Boolean(columnSearchText[col.key]?.trim()));

                  return (
                    <TableHead key={col.key} className="whitespace-nowrap font-medium text-foreground">
                      <div className="flex items-center justify-between gap-1">
                        {sortable ? (
                          <button
                            type="button"
                            onClick={(e) => toggleSort(col.key, e.shiftKey)}
                            className="inline-flex items-center gap-1 font-semibold hover:text-primary"
                            title="Clique para ordenar. Shift + clique ordena por mais de uma coluna."
                          >
                            <span>{col.label}</span>
                            {sortRule ? (
                              <span className="inline-flex items-center text-[10px] text-status-ok">
                                {sortRule.direction === "asc" ? (
                                  <ArrowDownAZ className="size-3.5" aria-hidden="true" />
                                ) : (
                                  <ArrowUpAZ className="size-3.5" aria-hidden="true" />
                                )}
                                {sortRules.length > 1 && <sup>{sortIndex + 1}</sup>}
                              </span>
                            ) : (
                              <ArrowUpDown className="size-3 opacity-40" aria-hidden="true" />
                            )}
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-semibold">
                            <span>{col.label}</span>
                            {col.confidential && (
                              <Lock className="size-3 text-status-fail" aria-label="Campo protegido (fica fora das exportações)" />
                            )}
                          </span>
                        )}

                        {showFilterTrigger && (
                          <button
                            type="button"
                            onClick={() =>
                              setActiveFilterColKey((prev) => (prev === col.key ? null : col.key))
                            }
                            className={`rounded p-1 transition hover:bg-muted ${
                              hasColFilter || activeFilterColKey === col.key
                                ? "bg-primary/10 text-primary"
                                : "text-muted-foreground"
                            }`}
                            title={`Filtrar valores da coluna ${col.label}`}
                            aria-label={`Filtrar valores da coluna ${col.label}`}
                          >
                            <Filter className="size-3" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </TableHead>
                  );
                })}
              </TableRow>
            </TableHeader>

            <TableBody className="divide-y divide-border">
              {pageRows.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={totalVisibleColSpan}
                    className="py-8 text-center text-sm text-muted-foreground"
                  >
                    {emptyMessage}
                  </TableCell>
                </TableRow>
              ) : groupedRows ? (
                groupedRows.map(([groupLabel, groupItems]) => (
                  <Fragment key={`group-${groupLabel}`}>
                    <TableRow className="bg-muted/50 font-semibold border-y border-border">
                      <TableCell colSpan={totalVisibleColSpan} className="py-1.5 text-xs">
                        <div className="flex items-center justify-between">
                          <span>{groupLabel}</span>
                          <span className="text-muted-foreground font-normal">{plural(groupItems.length, "item", "itens")}</span>
                        </div>
                      </TableCell>
                    </TableRow>
                    {groupItems.map((row, index) => {
                      const pageIdx = pageRows.indexOf(row);
                      const globalIndex =
                        pageIdx >= 0 ? (currentPage - 1) * pageSize + pageIdx : index;
                      return renderDataRow(row, globalIndex);
                    })}
                  </Fragment>
                ))
              ) : (
                pageRows.map((row, index) => renderDataRow(row, (currentPage - 1) * pageSize + index))
              )}
            </TableBody>
          </Table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
          <span role="status" aria-live="polite">
            {footerRangeText}
            {loadingMore ? " · Carregando mais…" : ""}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <span aria-hidden="true">Linhas</span>
            <Select value={String(pageSize)} onValueChange={(value) => { setPageSize(Number(value)); setPage(1); }}>
              <SelectTrigger className="h-8 pointer-coarse:h-10 w-20 text-xs bg-background rounded-sm border-border" aria-label="Linhas por página">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAGE_SIZES.map((size) => <SelectItem key={size} value={String(size)}>{size}</SelectItem>)}
              </SelectContent>
            </Select>
            <span className="inline-flex" title={currentPage <= 1 ? prevTitle : undefined}>
              <Button
                type="button"
                size="icon"
                variant="outline"
                className="size-8 rounded-sm pointer-coarse:size-10"
                aria-label="Página anterior"
                title={currentPage > 1 ? prevTitle : undefined}
                disabled={currentPage <= 1}
                onClick={() => setPage(currentPage - 1)}
              >
                <ChevronLeft className="size-4" aria-hidden="true" />
              </Button>
            </span>
            <span className="tabular-nums">{pageIndicatorText}</span>
            <span className="inline-flex" title={!advanceDecision.canAdvance ? nextTitle : undefined}>
              <Button
                type="button"
                size="icon"
                variant="outline"
                className="size-8 rounded-sm pointer-coarse:size-10"
                aria-label="Próxima página"
                title={advanceDecision.canAdvance ? nextTitle : undefined}
                disabled={!advanceDecision.canAdvance}
                onClick={() => void handleNextPage()}
              >
                <ChevronRight className="size-4" aria-hidden="true" />
              </Button>
            </span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}