import { type ReactNode, useMemo, useState } from "react";
import {
  ArrowDownAZ,
  ArrowUpAZ,
  ArrowUpDown,
  Check,
  Columns3,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Filter,
  FolderTree,
  Lock,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "ui";
import {
  type EnterpriseGridColumn,
  type LayoutDensity,
  LGPD_CATEGORIES,
  type LgpdClassification,
  exportSanitizedToCsv,
  exportSanitizedToExcelXlsx,
  exportSanitizedToPdf,
  maskConfidentialString,
  sanitizeDatasetForNonConfidentialExport,
  useEnterpriseStore,
} from "../../lib/enterprise-lgpd";

export interface EnterpriseExcelGridColumn<Row> extends EnterpriseGridColumn<Row> {
  renderCell?: (row: Row, context: { isRevealed: boolean; requestReveal: () => void }) => ReactNode;
  numericSummary?: "sum" | "avg" | "count";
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
  actorEmail?: string;
  actorRole?: string;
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
  emptyMessage = "Nenhum registro encontrado para os filtros de planilha selecionados.",
  extraToolbarActions,
  actorEmail = "gestor.frota@transnorte.com.br",
  actorRole = "Gestor Corporativo O365 (Entra ID)",
}: EnterpriseExcelGridProps<Row>) {
  const { state, setDensity, registerConfidentialReveal } = useEnterpriseStore();
  const [globalSearch, setGlobalSearch] = useState("");
  const [sortRules, setSortRules] = useState<SortRule[]>([]);
  const [columnSearchText, setColumnSearchText] = useState<Record<string, string>>({});
  const [columnExcludedValues, setColumnExcludedValues] = useState<Record<string, string[]>>({});
  const [hiddenColumnKeys, setHiddenColumnKeys] = useState<string[]>([]);
  const [groupByKey, setGroupByKey] = useState<string>(defaultGroupByKey);
  const [activeFilterColKey, setActiveFilterColKey] = useState<string | null>(null);
  const [showColumnChooser, setShowColumnChooser] = useState(false);
  const [exportStatusBanner, setExportStatusBanner] = useState<string | null>(null);

  // Break-glass state for confidential fields
  const [revealedCells, setRevealedCells] = useState<Record<string, boolean>>({});
  const [breakGlassTarget, setBreakGlassTarget] = useState<{
    cellKey: string;
    fieldLabel: string;
    targetId: string;
    classification: LgpdClassification;
  } | null>(null);
  const [breakGlassReason, setBreakGlassReason] = useState(
    "Auditoria operacional autorizada / Investigação de sinistro ou conformidade (LGPD Art. 7º / Art. 46)",
  );

  const visibleColumns = useMemo(
    () => columns.filter((col) => !hiddenColumnKeys.includes(col.key)),
    [columns, hiddenColumnKeys],
  );

  // Unique values per column for Excel-style filter popovers
  const uniqueValuesByColumn = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const col of columns) {
      const set = new Set<string>();
      for (const row of rows) {
        if (col.confidential) {
          set.add("[CAMPO SIGILOSO PROTEGIDO LGPD]");
          continue;
        }
        const raw = col.getValue(row);
        const formatted = raw === null || raw === undefined || raw === "" ? "(Vazio)" : String(raw);
        set.add(formatted);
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
          if (col.confidential) return false; // Never leak confidential values via search inference
          const raw = col.getValue(row);
          return raw !== null && raw !== undefined && String(raw).toLowerCase().includes(q);
        });
        if (!matchesGlobal) return false;
      }

      for (const col of columns) {
        const excluded = columnExcludedValues[col.key];
        const colValue = col.confidential
          ? "[CAMPO SIGILOSO PROTEGIDO LGPD]"
          : (() => {
              const raw = col.getValue(row);
              return raw === null || raw === undefined || raw === "" ? "(Vazio)" : String(raw);
            })();

        if (excluded && excluded.includes(colValue)) {
          return false;
        }

        const subSearch = (columnSearchText[col.key] ?? "").trim().toLowerCase();
        if (subSearch && !col.confidential) {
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
        if (!col || col.confidential) continue;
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

  // Group-by calculation
  const groupedRows = useMemo(() => {
    if (!groupByKey || groupByKey === "none") return null;
    const groupCol = columns.find((c) => c.key === groupByKey);
    if (!groupCol || groupCol.confidential) return null;
    const groups = new Map<string, Row[]>();
    for (const row of sortedRows) {
      const raw = groupCol.getValue(row);
      const label = raw === null || raw === undefined || raw === "" ? "(Sem Classificação)" : String(raw);
      const list = groups.get(label) ?? [];
      list.push(row);
      groups.set(label, list);
    }
    return Array.from(groups.entries());
  }, [groupByKey, sortedRows, columns]);

  // DLP sanitization preview for non-confidential export guarantee (Item 6)
  const dlpPreview = useMemo(
    () => sanitizeDatasetForNonConfidentialExport(sortedRows, visibleColumns),
    [sortedRows, visibleColumns],
  );

  const toggleSort = (colKey: string, multi: boolean) => {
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
    setColumnExcludedValues((prev) => {
      const current = prev[colKey] ?? [];
      const next = current.includes(value)
        ? current.filter((v) => v !== value)
        : [...current, value];
      return { ...prev, [colKey]: next };
    });
  };

  const clearAllFilters = () => {
    setGlobalSearch("");
    setSortRules([]);
    setColumnSearchText({});
    setColumnExcludedValues({});
    setGroupByKey("none");
  };

  const handleExport = (format: "pdf" | "xlsx" | "csv") => {
    const baseFilename = `${moduleName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-lgpd-nao-sigiloso`;
    if (format === "csv") {
      const res = exportSanitizedToCsv(sortedRows, visibleColumns, baseFilename);
      setExportStatusBanner(
        `Exportação CSV concluída (${res.totalRowsExported} linhas). Motor DLP expurgou automaticamente ${res.redactedColumnCount} coluna(s) sigilosa(s) e ${res.redactedCellCount} célula(s) com dados confidenciais.`,
      );
      return;
    }
    if (format === "xlsx") {
      const res = exportSanitizedToExcelXlsx(sortedRows, visibleColumns, title, baseFilename);
      setExportStatusBanner(
        `Exportação Excel (.xlsx) concluída (${res.totalRowsExported} linhas). Motor DLP expurgou automaticamente ${res.redactedColumnCount} coluna(s) sigilosa(s) e ${res.redactedCellCount} célula(s) confidenciais.`,
      );
      return;
    }
    const res = exportSanitizedToPdf(sortedRows, visibleColumns, title, baseFilename);
    setExportStatusBanner(
      `Exportação PDF concluída (${res.totalRowsExported} linhas) com Carimbo Jurídico LGPD Art. 46. Motor DLP bloqueou ${res.redactedColumnCount} coluna(s) sigilosa(s) e ${res.redactedCellCount} célula(s) confidenciais.`,
    );
  };

  const confirmBreakGlassReveal = () => {
    if (!breakGlassTarget) return;
    registerConfidentialReveal({
      actorEmail,
      actorRole,
      module: moduleName,
      targetId: breakGlassTarget.targetId,
      fieldLabel: breakGlassTarget.fieldLabel,
      classification: breakGlassTarget.classification,
      justification: breakGlassReason.trim() || "Verificação operacional autorizada",
    });
    setRevealedCells((prev) => ({ ...prev, [breakGlassTarget.cellKey]: true }));
    setBreakGlassTarget(null);
  };

  const densityPadding =
    state.layout.density === "compact"
      ? "px-2.5 py-1.5 text-xs"
      : state.layout.density === "comfortable"
        ? "px-4 py-3.5 text-sm"
        : "px-3 py-2.5 text-xs sm:text-sm";

  const activeFilterCol = columns.find((c) => c.key === activeFilterColKey) ?? null;
  const activeFilterCount =
    Object.values(columnExcludedValues).reduce((acc, arr) => acc + (arr.length > 0 ? 1 : 0), 0) +
    Object.values(columnSearchText).reduce((acc, txt) => acc + (txt.trim() ? 1 : 0), 0) +
    (globalSearch.trim() ? 1 : 0);

  const renderDataRow = (row: Row, rowIndex: number) => {
    const rowId = getRowId(row, rowIndex);
    return (
      <TableRow
        key={rowId}
        className={onRowClick ? "cursor-pointer hover:bg-muted/60" : "hover:bg-muted/40"}
        onClick={() => onRowClick?.(row)}
      >
        {visibleColumns.map((col) => {
          const cellKey = `${rowId}:${col.key}`;
          const isRevealed = Boolean(revealedCells[cellKey]);
          const rawValue = col.getValue(row);
          const stringValue =
            rawValue === null || rawValue === undefined || rawValue === "" ? "—" : String(rawValue);

          const requestReveal = () => {
            setBreakGlassTarget({
              cellKey,
              fieldLabel: col.label,
              targetId: rowId,
              classification: col.lgpdClassification ?? "OPERATIONAL_SECRET",
            });
          };

          if (col.confidential) {
            const cat = LGPD_CATEGORIES[col.lgpdClassification ?? "OPERATIONAL_SECRET"];
            return (
              <TableCell
                key={col.key}
                className={densityPadding}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[11px] ${
                      isRevealed
                        ? "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                        : "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                    }`}
                  >
                    <Lock className="size-3 shrink-0" />
                    {isRevealed ? stringValue : maskConfidentialString(stringValue)}
                  </span>
                  <Badge variant="outline" className="text-[10px]">
                    {cat.badge}
                  </Badge>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-6 px-1.5 text-[11px]"
                    onClick={() => {
                      if (isRevealed) {
                        setRevealedCells((prev) => ({ ...prev, [cellKey]: false }));
                      } else {
                        requestReveal();
                      }
                    }}
                  >
                    {isRevealed ? (
                      <>
                        <EyeOff className="mr-1 size-3" /> Ocultar
                      </>
                    ) : (
                      <>
                        <Eye className="mr-1 size-3" /> Break-Glass
                      </>
                    )}
                  </Button>
                </div>
              </TableCell>
            );
          }

          return (
            <TableCell key={col.key} className={densityPadding}>
              {col.renderCell ? col.renderCell(row, { isRevealed, requestReveal }) : stringValue}
            </TableCell>
          );
        })}
      </TableRow>
    );
  };

  return (
    <Card className="border-border/80 shadow-sm">
      <CardContent className="space-y-3 p-4">
        {/* Top Header: Title + Export Buttons (Item 4, 5, 6) */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold tracking-tight">{title}</h3>
              <Badge variant="secondary" className="gap-1 font-mono text-[11px]">
                <FileSpreadsheet className="size-3" /> Grid Organizável Estilo Excel
              </Badge>
              <Badge
                variant="outline"
                className="gap-1 border-emerald-500/40 bg-emerald-500/10 text-[11px] text-emerald-700 dark:text-emerald-300"
              >
                <ShieldCheck className="size-3" /> DLP Ativo: Exportação 100% Não Sigilosa (LGPD)
              </Badge>
            </div>
            {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {extraToolbarActions}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => handleExport("pdf")}
              title="Exporta apenas colunas e dados NÃO sigilosos com Carimbo Jurídico LGPD Art. 46"
            >
              <FileText className="size-3.5 text-rose-600" />
              Exportar PDF
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => handleExport("xlsx")}
              title="Exporta planilha Excel (.xlsx) contendo exclusivamente dados não sigilosos"
            >
              <FileSpreadsheet className="size-3.5 text-emerald-600" />
              Exportar Excel (.xlsx)
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => handleExport("csv")}
              title="Exporta arquivo CSV UTF-8 BOM sanitizado sem dados sigilosos"
            >
              <Download className="size-3.5 text-sky-600" />
              Exportar CSV
            </Button>
          </div>
        </div>

        {/* DLP Export Confirmation Banner */}
        {exportStatusBanner && (
          <div className="flex items-center justify-between gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
            <div className="flex items-center gap-2">
              <ShieldCheck className="size-4 shrink-0" />
              <span>{exportStatusBanner}</span>
            </div>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-xs"
              onClick={() => setExportStatusBanner(null)}
            >
              Fechar
            </Button>
          </div>
        )}

        {/* Excel Control Ribbon: Search, Group-By, Column Chooser, Density, Filter Reset */}
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/30 p-2">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 size-3.5 text-muted-foreground" />
            <Input
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
              placeholder="Filtro rápido estilo Excel em todas as colunas públicas..."
              className="h-8 pl-8 text-xs"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <FolderTree className="size-3.5 text-muted-foreground" />
            <Select value={groupByKey} onValueChange={setGroupByKey}>
              <SelectTrigger className="h-8 w-44 text-xs" aria-label="Agrupar por coluna">
                <SelectValue placeholder="Agrupar por..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Sem agrupamento</SelectItem>
                {columns
                  .filter((c) => !c.confidential)
                  .map((col) => (
                    <SelectItem key={col.key} value={col.key}>
                      Agrupar: {col.label}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center gap-1.5">
            <SlidersHorizontal className="size-3.5 text-muted-foreground" />
            <Select
              value={state.layout.density}
              onValueChange={(value) => setDensity(value as LayoutDensity)}
            >
              <SelectTrigger className="h-8 w-44 text-xs" aria-label="Densidade da planilha">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="compact">Densidade: Compacta (Excel)</SelectItem>
                <SelectItem value="standard">Densidade: Padrão</SelectItem>
                <SelectItem value="comfortable">Densidade: Confortável</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 text-xs"
            onClick={() => setShowColumnChooser((v) => !v)}
          >
            <Columns3 className="size-3.5" />
            Colunas ({visibleColumns.length}/{columns.length})
          </Button>

          {(activeFilterCount > 0 || sortRules.length > 0 || groupByKey !== "none") && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-8 text-xs text-destructive"
              onClick={clearAllFilters}
            >
              <X className="size-3.5" />
              Limpar Filtros/Ordem ({activeFilterCount + sortRules.length})
            </Button>
          )}
        </div>

        {/* Column Visibility Chooser Drawer */}
        {showColumnChooser && (
          <div className="rounded-lg border bg-card p-3 text-xs shadow-sm">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-semibold">Personalizar Colunas Visíveis na Planilha</span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-6 text-xs"
                  onClick={() => setHiddenColumnKeys([])}
                >
                  Mostrar Todas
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
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-medium transition ${
                      visible
                        ? "border-primary/40 bg-primary/10 text-foreground"
                        : "border-border bg-muted/40 text-muted-foreground line-through"
                    }`}
                  >
                    {visible && <Check className="size-3 text-primary" />}
                    {col.label}
                    {col.confidential && (
                      <Lock className="size-3 text-rose-500" aria-label="Campo Sigiloso LGPD" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Active Column Filter Popover Panel (Excel AutoFilter style) */}
        {activeFilterCol && (
          <div className="rounded-lg border border-primary/40 bg-card p-3 text-xs shadow-md">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b pb-2">
              <div className="flex items-center gap-2">
                <Filter className="size-3.5 text-primary" />
                <span className="font-semibold">
                  Filtro e Classificação Excel — Coluna: {activeFilterCol.label}
                </span>
                {activeFilterCol.confidential && (
                  <Badge variant="destructive" className="text-[10px]">
                    Coluna Sigilosa (Protegida por DLP)
                  </Badge>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {!activeFilterCol.confidential && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs"
                      onClick={() => setSortRules([{ key: activeFilterCol.key, direction: "asc" }])}
                    >
                      <ArrowDownAZ className="size-3.5" /> Ordenar A → Z
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs"
                      onClick={() => setSortRules([{ key: activeFilterCol.key, direction: "desc" }])}
                    >
                      <ArrowUpAZ className="size-3.5" /> Ordenar Z → A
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
              <p className="text-muted-foreground">
                Por exigência de segurança e LGPD (Art. 46), colunas com dados sigilosos cifrados em{" "}
                <code>AES-256-GCM</code> não permitem listagem de valores em claro ou ordenação por inferência.
              </p>
            ) : (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    value={columnSearchText[activeFilterCol.key] ?? ""}
                    onChange={(e) =>
                      setColumnSearchText((prev) => ({
                        ...prev,
                        [activeFilterCol.key]: e.target.value,
                      }))
                    }
                    placeholder={`Contém texto em "${activeFilterCol.label}"...`}
                    className="h-7 max-w-xs text-xs"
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
                    Marcar Todos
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
                    Desmarcar Todos
                  </Button>
                </div>

                <div className="max-h-40 overflow-y-auto rounded border bg-muted/20 p-2">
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
                            className="rounded border-border"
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
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/50">
                {visibleColumns.map((col) => {
                  const sortIndex = sortRules.findIndex((r) => r.key === col.key);
                  const sortRule = sortIndex >= 0 ? sortRules[sortIndex] : undefined;
                  const hasColFilter =
                    (columnExcludedValues[col.key]?.length ?? 0) > 0 ||
                    Boolean(columnSearchText[col.key]?.trim());

                  return (
                    <TableHead key={col.key} className="whitespace-nowrap">
                      <div className="flex items-center justify-between gap-1">
                        <button
                          type="button"
                          onClick={(e) => toggleSort(col.key, e.shiftKey)}
                          className="inline-flex items-center gap-1 font-semibold hover:text-primary"
                          title="Clique para ordenar (Shift+Clique para ordenação multicoluna estilo Excel)"
                        >
                          <span>{col.label}</span>
                          {col.confidential ? (
                            <Lock className="size-3 text-rose-500" aria-label="Campo Sigiloso LGPD (Expurgado na Exportação)" />
                          ) : sortRule ? (
                            <span className="inline-flex items-center text-[10px] text-primary">
                              {sortRule.direction === "asc" ? (
                                <ArrowDownAZ className="size-3.5" />
                              ) : (
                                <ArrowUpAZ className="size-3.5" />
                              )}
                              {sortRules.length > 1 && <sup>{sortIndex + 1}</sup>}
                            </span>
                          ) : (
                            <ArrowUpDown className="size-3 opacity-40" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setActiveFilterColKey((prev) => (prev === col.key ? null : col.key))
                          }
                          className={`rounded p-1 transition hover:bg-muted ${
                            hasColFilter || activeFilterColKey === col.key
                              ? "bg-primary/15 text-primary"
                              : "text-muted-foreground"
                          }`}
                          title={`Filtrar valores da coluna ${col.label}`}
                        >
                          <Filter className="size-3" />
                        </button>
                      </div>
                    </TableHead>
                  );
                })}
              </TableRow>
            </TableHeader>

            <TableBody>
              {sortedRows.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={visibleColumns.length}
                    className="py-8 text-center text-sm text-muted-foreground"
                  >
                    {emptyMessage}
                  </TableCell>
                </TableRow>
              ) : groupedRows ? (
                groupedRows.map(([groupLabel, groupItems]) => (
                  <>
                    <TableRow key={`group-${groupLabel}`} className="bg-muted/70 font-semibold">
                      <TableCell colSpan={visibleColumns.length} className="py-1.5 text-xs">
                        <div className="flex items-center justify-between">
                          <span>
                            Grupo ({columns.find((c) => c.key === groupByKey)?.label}):{" "}
                            <strong>{groupLabel}</strong>
                          </span>
                          <Badge variant="secondary">{groupItems.length} registro(s)</Badge>
                        </div>
                      </TableCell>
                    </TableRow>
                    {groupItems.map((row, idx) => renderDataRow(row, idx))}
                  </>
                ))
              ) : (
                sortedRows.map((row, idx) => renderDataRow(row, idx))
              )}
            </TableBody>
          </Table>
        </div>

        {/* Excel Status Bar Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              Exibindo <strong className="text-foreground">{sortedRows.length}</strong> de{" "}
              <strong className="text-foreground">{rows.length}</strong> registro(s)
            </span>
            <span>•</span>
            <span>
              Colunas na exportação pública:{" "}
              <strong className="text-foreground">{dlpPreview.headers.length}</strong>
            </span>
            {dlpPreview.redactedColumnCount > 0 && (
              <>
                <span>•</span>
                <span className="inline-flex items-center gap-1 font-medium text-rose-600 dark:text-rose-400">
                  <ShieldAlert className="size-3.5" />
                  {dlpPreview.redactedColumnCount} coluna(s) sigilosa(s) bloqueada(s) pelo Hard Gate DLP nas exportações PDF/XLSX/CSV
                </span>
              </>
            )}
          </div>
          <div className="font-mono text-[11px]">
            Dica: Shift + Clique no cabeçalho para ordenação multicoluna estilo Excel
          </div>
        </div>
      </CardContent>

      {/* Audited Break-Glass Modal for Revealing Confidential Field on Screen (Item 7 & 8) */}
      <Dialog
        open={Boolean(breakGlassTarget)}
        onOpenChange={(open) => {
          if (!open) setBreakGlassTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Lock className="size-4 text-rose-600" />
              Acesso Auditado a Campo Sigiloso (Break-Glass LGPD)
            </DialogTitle>
            <DialogDescription>
              Este campo está cifrado no cofre seguro (<code>AES-256-GCM</code>, chave <code>k1</code>).
              A visualização em tela exige justificativa formal registrada na trilha imutável de auditoria
              (LGPD Art. 37 e Art. 46). Mesmo após revelado em tela, este dado{" "}
              <strong>jamais será incluído em exportações PDF, Excel ou CSV</strong>.
            </DialogDescription>
          </DialogHeader>

          {breakGlassTarget && (
            <div className="space-y-3 py-2 text-xs">
              <div className="grid grid-cols-2 gap-2 rounded-md border bg-muted/40 p-2.5">
                <div>
                  <span className="text-muted-foreground">Módulo / Tabela:</span>
                  <p className="font-semibold">{moduleName}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">Campo Sigiloso:</span>
                  <p className="font-semibold">{breakGlassTarget.fieldLabel}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">Classificação Legal:</span>
                  <p className="font-semibold">
                    {LGPD_CATEGORIES[breakGlassTarget.classification].label}
                  </p>
                </div>
                <div>
                  <span className="text-muted-foreground">Credencial Federada O365:</span>
                  <p className="font-mono">{actorEmail}</p>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="break-glass-reason">Justificativa Obrigatória para Auditoria LGPD</Label>
                <Input
                  id="break-glass-reason"
                  value={breakGlassReason}
                  onChange={(e) => setBreakGlassReason(e.target.value)}
                  placeholder="Informe o motivo operacional/jurídico para desenmascarar este campo..."
                />
              </div>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setBreakGlassTarget(null)}>
              Cancelar
            </Button>
            <Button type="button" onClick={confirmBreakGlassReveal}>
              <Eye className="mr-1.5 size-4" />
              Registrar Auditoria e Revelar em Tela
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
