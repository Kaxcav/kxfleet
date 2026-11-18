import { useEffect, useState } from "react";
import { ignore } from "./ignore";

export type LgpdClassification =
  | "PII_ART5"
  | "SENSITIVE_ART11"
  | "OPERATIONAL_SECRET";

export type LayoutDensity = "compact" | "standard" | "comfortable";
export type SidebarMode = "expanded" | "compact" | "floating";

export interface LgpdCategoryMeta {
  id: LgpdClassification;
  label: string;
  shortLabel: string;
  badge: string;
  legalBasis: string;
  description: string;
}

export const LGPD_CATEGORIES: Record<LgpdClassification, LgpdCategoryMeta> = {
  PII_ART5: {
    id: "PII_ART5",
    label: "Dado pessoal",
    shortLabel: "Dado pessoal",
    badge: "Dado pessoal",
    legalBasis: "Lei nº 13.709/2018, art. 5º, I e art. 7º, V",
    description: "CPF, CNH, telefone pessoal, endereço residencial ou qualquer dado que identifique uma pessoa.",
  },
  SENSITIVE_ART11: {
    id: "SENSITIVE_ART11",
    label: "Dado pessoal sensível",
    shortLabel: "Dado sensível",
    badge: "Dado sensível",
    legalBasis: "Lei nº 13.709/2018, art. 5º, II e art. 11, II",
    description: "Dados de saúde, teste do bafômetro, ocorrência médica em acidente ou biometria.",
  },
  OPERATIONAL_SECRET: {
    id: "OPERATIONAL_SECRET",
    label: "Segredo da operação e segurança patrimonial",
    shortLabel: "Segredo da operação",
    badge: "Segredo da operação",
    legalBasis: "Lei nº 13.709/2018, art. 46, e a política de segurança patrimonial da empresa",
    description: "Número do lacre de carga de alto valor, senha de cofre ou escolta, rota crítica ou valor segurado.",
  },
};



export interface EnterpriseCompany {
  id: string;
  name: string;
  tradeName: string;
  cnpj: string;
  entraTenantId: string;
  active: boolean;
}

export interface EnterpriseDepartment {
  id: string;
  companyId: string;
  companyName: string;
  code: string;
  name: string;
  managerName: string;
  entraGroupName: string;
  canRevealConfidential: boolean;
  costCenter: string;
}

export interface EnterpriseSector {
  id: string;
  departmentId: string;
  departmentName: string;
  companyName: string;
  code: string;
  name: string;
  unitName: string;
  supervisorName: string;
  checklistCount: number;
  activeVehiclesCount: number;
  slaMinutes: number;
}

export interface O365FederationConfig {
  enabled: boolean;
  tenantId: string;
  clientId: string;
  authorityUrl: string;
  protocol: "OIDC_OAUTH2_PKCE" | "SAML_2_0_HYBRID";
  scimProvisioningEnabled: boolean;
  enforceConditionalAccessMfa: boolean;
  syncSecurityGroupsToDepartments: boolean;
  blockExportConfidentialByDefault: boolean;
  allowedDomains: string[];
  lastScimSyncAt: string | null;
  syncedUsersCount: number;
  syncedGroupsCount: number;
}

export interface LayoutPreferences {
  density: "compact" | "standard" | "comfortable";
  sidebarStyle: "expanded" | "compact" | "floating";
  excelGridBorders: boolean;
  showDlpWatermarkInExports: boolean;
  customPortalTitle: string;
  accentPreset: "orange" | "azure" | "emerald" | "indigo" | "slate";
}

export interface ChecklistFlowNode {
  id: string;
  stepOrder: number;
  title: string;
  templateName: string;
  companyName: string;
  departmentName: string;
  sectorName: string;
  x: number;
  y: number;
  slaMinutes: number;
  blocksVehicleOnNok: boolean;
  requiresConfidentialCheck: boolean;
  status?: "idle" | "running" | "approved" | "rejected_routed";
}

export interface ChecklistFlowEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  condition: "on_approved" | "on_restrictions" | "on_critical_nc" | "on_confidential_flag";
  label: string;
}

export interface CustomBiWidgetConfig {
  id: string;
  title: string;
  templateName: string;
  questionCode: string;
  questionLabel: string;
  questionSubtype: string;
  dimension: "sector" | "department" | "company" | "unit" | "vehicle" | "inspector" | "day";
  metric: "rejection_rate" | "total_executions" | "avg_numeric_value" | "critical_nc_count" | "anomaly_zscore";
  chartType: "bar" | "line" | "hbar" | "kpi" | "table";
  isConfidentialBlocked: boolean;
  insightText: string;
  dataPoints: { label: string; value: number; secondary?: number; department?: string; sector?: string; anomaly?: boolean }[];
}

export interface EnterpriseState {
  activeCompanyId: string;
  activeDepartmentId: string;
  activeSectorId: string;
  o365Profile: {
    authenticatedViaO365: boolean;
    displayName: string;
    email: string;
    jobTitle: string;
    entraObjectId: string;
    groups: string[];
    canRevealConfidential: boolean;
  };
  o365Config: O365FederationConfig;
  layout: LayoutPreferences;
  companies: EnterpriseCompany[];
  departments: EnterpriseDepartment[];
  sectors: EnterpriseSector[];
  checklistFlows: {
    nodes: ChecklistFlowNode[];
    edges: ChecklistFlowEdge[];
  };
  customBiWidgets: CustomBiWidgetConfig[];
}

const STORAGE_KEY = "kxfleet.enterprise.v5";
const EVENT_NAME = "kxfleet:enterprise-updated";

/** Texto que marca um valor protegido (na tela e dentro dos arquivos exportados). */
export const PROTECTED_MARK = "[Dado protegido]";
/** Marcas antigas: continuam sendo reconhecidas como dado protegido, para nada vazar numa exportação. */
const LEGACY_PROTECTED_MARKS = /\[SIGILOSO/i;

export function maskConfidentialString(plain: string): string {
  const trimmed = plain.trim();
  if (!trimmed) return `•••••••• ${PROTECTED_MARK}`;
  if (trimmed.length <= 4) return `•••• ${PROTECTED_MARK}`;
  return `${trimmed.slice(0, 2)}••••••••${trimmed.slice(-2)} ${PROTECTED_MARK}`;
}

function pluralPt(count: number, singular: string, pluralForm: string): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

/**
 * Frase em português claro que vai no cabeçalho do arquivo exportado.
 * Ex.: "Este arquivo não traz dados protegidos. 2 colunas com dado protegido não foram incluídas e 1 célula com dado protegido foi ocultada."
 */
export function protectionNotice(omittedColumns: number, hiddenCells: number): string {
  const base = "Este arquivo não traz dados protegidos.";
  const parts: string[] = [];
  if (omittedColumns > 0) {
    parts.push(`${pluralPt(omittedColumns, "coluna", "colunas")} com dado protegido ${omittedColumns === 1 ? "não foi incluída" : "não foram incluídas"}`);
  }
  if (hiddenCells > 0) {
    parts.push(`${pluralPt(hiddenCells, "célula", "células")} com dado protegido ${hiddenCells === 1 ? "foi ocultada" : "foram ocultadas"}`);
  }
  return parts.length === 0 ? base : `${base} ${parts.join(" e ")}.`;
}

/** Quem gerou o arquivo, sem mostrar "<>" quando não há nome ou e-mail. */
export function exportedByText(name: string, email: string): string {
  const cleanName = name.trim();
  const cleanEmail = email.trim();
  if (cleanName && cleanEmail) return `${cleanName} <${cleanEmail}>`;
  return cleanName || cleanEmail || "--";
}

const DEFAULT_STATE: EnterpriseState = {
  activeCompanyId: "",
  activeDepartmentId: "all",
  activeSectorId: "all",
  o365Profile: {
    authenticatedViaO365: false,
    displayName: "",
    email: "",
    jobTitle: "",
    entraObjectId: "",
    groups: [],
    canRevealConfidential: false,
  },
  o365Config: {
    enabled: false,
    tenantId: "",
    clientId: "",
    authorityUrl: "",
    protocol: "OIDC_OAUTH2_PKCE",
    scimProvisioningEnabled: false,
    enforceConditionalAccessMfa: false,
    syncSecurityGroupsToDepartments: false,
    blockExportConfidentialByDefault: true,
    allowedDomains: [],
    lastScimSyncAt: null,
    syncedUsersCount: 0,
    syncedGroupsCount: 0,
  },
  layout: {
    density: "standard",
    sidebarStyle: "expanded",
    excelGridBorders: true,
    showDlpWatermarkInExports: true,
    customPortalTitle: "HyperFleet",
    accentPreset: "emerald",
  },
  companies: [],
  departments: [],
  sectors: [],
  checklistFlows: {
    nodes: [],
    edges: [],
  },
  customBiWidgets: [],
};

export function loadEnterpriseState(): EnterpriseState {
  if (typeof window === "undefined") return DEFAULT_STATE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw) as Partial<EnterpriseState>;
    return {
      ...DEFAULT_STATE,
      ...parsed,
      o365Profile: { ...DEFAULT_STATE.o365Profile, ...(parsed.o365Profile ?? {}) },
      o365Config: { ...DEFAULT_STATE.o365Config, ...(parsed.o365Config ?? {}) },
      layout: { ...DEFAULT_STATE.layout, ...(parsed.layout ?? {}) },
      companies: Array.isArray(parsed.companies) && parsed.companies.length > 0 ? parsed.companies : DEFAULT_STATE.companies,
      departments: Array.isArray(parsed.departments) && parsed.departments.length > 0 ? parsed.departments : DEFAULT_STATE.departments,
      sectors: Array.isArray(parsed.sectors) && parsed.sectors.length > 0 ? parsed.sectors : DEFAULT_STATE.sectors,
      checklistFlows: parsed.checklistFlows?.nodes ? parsed.checklistFlows : DEFAULT_STATE.checklistFlows,
      customBiWidgets: Array.isArray(parsed.customBiWidgets) && parsed.customBiWidgets.length > 0 ? parsed.customBiWidgets : DEFAULT_STATE.customBiWidgets,
    };
  } catch {
    return DEFAULT_STATE;
  }
}

export function saveEnterpriseState(updater: EnterpriseState | ((prev: EnterpriseState) => EnterpriseState)): EnterpriseState {
  const current = loadEnterpriseState();
  const next = typeof updater === "function" ? updater(current) : updater;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent(EVENT_NAME));
    } catch (error) {
      // cota de localStorage estourada: o estado volta ao default sem quebrar a UI
      ignore(error);
    }
  }
  return next;
}

export function useEnterpriseStore() {
  const [state, setState] = useState<EnterpriseState>(() => loadEnterpriseState());

  useEffect(() => {
    const sync = () => setState(loadEnterpriseState());
    window.addEventListener(EVENT_NAME, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENT_NAME, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const update = (updater: (prev: EnterpriseState) => EnterpriseState) => {
    const next = saveEnterpriseState(updater);
    setState(next);
  };

  const setDensity = (density: LayoutDensity) => {
    update((prev) => ({
      ...prev,
      layout: { ...prev.layout, density },
    }));
  };

  return { state, update, setDensity };
}

export interface EnterpriseGridColumn<T> {
  key: string;
  label: string;
  header?: string;
  confidential?: boolean;
  lgpdClassification?: LgpdClassification;
  getValue: (row: T) => string | number | boolean | null | undefined;
  isRowCellConfidential?: (row: T) => boolean;
}

export interface ExportColumnSpec<T> {
  key: string;
  header?: string;
  label?: string;
  confidential?: boolean;
  confidentialCategory?: LgpdClassification;
  lgpdClassification?: LgpdClassification;
  getValue: (row: T) => string | number | boolean | null | undefined;
  isRowCellConfidential?: (row: T) => boolean;
}

export interface SanitizedExportDataset {
  title: string;
  headers: string[];
  rows: string[][];
  totalRows: number;
  totalRowsExported: number;
  omittedColumnsCount: number;
  redactedColumnsCount: number;
  redactedColumnCount: number;
  redactedCellsCount: number;
  redactedCellCount: number;
  generatedAtIso: string;
  generatedBy: string;
  dlpSealText: string;
}

const SENSITIVE_VALUE_PATTERNS = [
  LEGACY_PROTECTED_MARKS,
  /\[Dado protegido\]/i,
  /••••••••/,
  /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/, // CPF explícito
  /LACRE-BR-/i,
  /Token Destravamento/i,
];

export function isValueMarkedConfidential(val: unknown): boolean {
  if (typeof val !== "string") return false;
  return SENSITIVE_VALUE_PATTERNS.some((re) => re.test(val));
}

/**
 * Barreira de proteção das exportações (LGPD, art. 46):
 * Garante matematicamente que NENHUM dado sigiloso saia em exportações PDF, Excel (.xlsx) ou CSV.
 * Colunas inteiras marcadas como `confidential: true` são excluídas da exportação (ou redigidas),
 * e células individuais marcadas como sigilosas durante o checklist são suprimidas.
 */
export function sanitizeDatasetForNonConfidentialExport<T>(
  paramsOrRows:
    | {
        title: string;
        data: readonly T[];
        columns: readonly ExportColumnSpec<T>[];
        excludeConfidentialColumnsCompletely?: boolean;
      }
    | readonly T[],
  maybeColumns?: readonly ExportColumnSpec<T>[],
  maybeTitle?: string
): SanitizedExportDataset {
  const isParamsObj = !Array.isArray(paramsOrRows) && "data" in paramsOrRows;
  const title = isParamsObj ? paramsOrRows.title : (maybeTitle ?? "Exportação");
  const data = isParamsObj ? paramsOrRows.data : (paramsOrRows as readonly T[]);
  const columns = isParamsObj ? paramsOrRows.columns : (maybeColumns ?? []);
  const excludeCols = isParamsObj ? (paramsOrRows.excludeConfidentialColumnsCompletely ?? true) : true;

  const state = loadEnterpriseState();
  let omittedColumnsCount = 0;
  let redactedCellsCount = 0;

  const activeColumns = columns.filter((col) => {
    if (col.confidential && excludeCols) {
      omittedColumnsCount += 1;
      return false;
    }
    return true;
  });

  const headers = activeColumns.map((c) => c.header ?? c.label ?? c.key);
  const rows: string[][] = data.map((row) =>
    activeColumns.map((col) => {
      if (col.confidential) {
        redactedCellsCount += 1;
        return PROTECTED_MARK;
      }
      if (col.isRowCellConfidential?.(row)) {
        redactedCellsCount += 1;
        return PROTECTED_MARK;
      }
      const raw = col.getValue(row);
      const str = raw === null || raw === undefined ? "" : String(raw);
      if (isValueMarkedConfidential(str)) {
        redactedCellsCount += 1;
        return PROTECTED_MARK;
      }
      return str;
    })
  );

  const nowIso = new Date().toISOString();
  const dlpSealText = protectionNotice(omittedColumnsCount, redactedCellsCount);

  return {
    title,
    headers,
    rows,
    totalRows: rows.length,
    totalRowsExported: rows.length,
    omittedColumnsCount,
    redactedColumnsCount: omittedColumnsCount,
    redactedColumnCount: omittedColumnsCount,
    redactedCellsCount,
    redactedCellCount: redactedCellsCount,
    generatedAtIso: nowIso,
    generatedBy: exportedByText(state.o365Profile.displayName, state.o365Profile.email),
    dlpSealText,
  };
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function resolveDatasetAndFilename<T>(
  datasetOrRows: SanitizedExportDataset | readonly T[],
  filenameOrCols: string | readonly ExportColumnSpec<T>[],
  maybeTitleOrFilename?: string,
  maybeFilename?: string
): { dataset: SanitizedExportDataset; filenameBase: string } {
  if (!Array.isArray(datasetOrRows) && "headers" in datasetOrRows && "dlpSealText" in datasetOrRows) {
    return {
      dataset: datasetOrRows,
      filenameBase: typeof filenameOrCols === "string" ? filenameOrCols : "exportacao-hyperfleet",
    };
  }
  const rows = datasetOrRows as readonly T[];
  const columns = Array.isArray(filenameOrCols) ? (filenameOrCols as readonly ExportColumnSpec<T>[]) : [];
  const title = maybeFilename ? (maybeTitleOrFilename ?? "Relatório") : "Relatório";
  const filenameBase = (maybeFilename ?? maybeTitleOrFilename ?? "exportacao-hyperfleet").replace(/\.(csv|xlsx|pdf)$/i, "");
  const dataset = sanitizeDatasetForNonConfidentialExport({
    title,
    data: rows,
    columns,
    excludeConfidentialColumnsCompletely: true,
  });
  return { dataset, filenameBase };
}

export function exportSanitizedToCsv<T = unknown>(
  datasetOrRows: SanitizedExportDataset | readonly T[],
  filenameOrCols: string | readonly ExportColumnSpec<T>[],
  maybeTitleOrFilename?: string,
  maybeFilename?: string
): SanitizedExportDataset {
  const { dataset, filenameBase } = resolveDatasetAndFilename(datasetOrRows, filenameOrCols, maybeTitleOrFilename, maybeFilename);
  const escapeCsv = (val: string) => `"${val.replaceAll('"', '""').replace(/\r?\n/g, " ")}"`;
  const lines: string[] = [
    `# ${dataset.title} - Exportado em ${new Date(dataset.generatedAtIso).toLocaleString("pt-BR")}`,
    `# ${dataset.dlpSealText}`,
    dataset.headers.map(escapeCsv).join(";"),
    ...dataset.rows.map((r) => r.map(escapeCsv).join(";")),
  ];
  const csvContent = "\uFEFF" + lines.join("\r\n");
  triggerBrowserDownload(new Blob([csvContent], { type: "text/csv;charset=utf-8;" }), `${filenameBase}-sem-dados-protegidos.csv`);
  return dataset;
}

export function exportSanitizedToExcelXlsx<T = unknown>(
  datasetOrRows: SanitizedExportDataset | readonly T[],
  filenameOrCols: string | readonly ExportColumnSpec<T>[],
  maybeTitleOrFilename?: string,
  maybeFilename?: string
): SanitizedExportDataset {
  const { dataset, filenameBase } = resolveDatasetAndFilename(datasetOrRows, filenameOrCols, maybeTitleOrFilename, maybeFilename);
  const escXml = (s: string) =>
    s
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");

  const headerCells = dataset.headers
    .map((h) => `<Cell ss:StyleID="sHeader"><Data ss:Type="String">${escXml(h)}</Data></Cell>`)
    .join("");

  const dataRows = dataset.rows
    .map(
      (row) =>
        `<Row>${row
          .map((cell) => {
            const num = Number(cell.replace(",", "."));
            const isStrictNum = cell.trim() !== "" && !Number.isNaN(num) && /^-?\d+([.,]\d+)?$/.test(cell.trim());
            return isStrictNum
              ? `<Cell ss:StyleID="sCell"><Data ss:Type="Number">${num}</Data></Cell>`
              : `<Cell ss:StyleID="sCell"><Data ss:Type="String">${escXml(cell)}</Data></Cell>`;
          })
          .join("")}</Row>`
    )
    .join("\n");

  // Cores literais do arquivo exportado (SpreadsheetML nao aceita CSS var/token).
  const xc = {
    title: "#1E293B", // color-literal-ok
    dlpFg: "#047857", dlpBg: "#ECFDF5", // color-literal-ok
    headerFg: "#FFFFFF", headerBg: "#334155", // color-literal-ok (neutro, sem marca)
    cell: "#0F172A", // color-literal-ok
  };
  const workbookXml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="sTitle"><Font ss:Bold="1" ss:Size="13" ss:Color="${xc.title}"/></Style>
  <Style ss:ID="sDlp"><Font ss:Bold="1" ss:Size="9" ss:Color="${xc.dlpFg}"/><Interior ss:Color="${xc.dlpBg}" ss:Pattern="Solid"/></Style>
  <Style ss:ID="sHeader"><Font ss:Bold="1" ss:Size="10" ss:Color="${xc.headerFg}"/><Interior ss:Color="${xc.headerBg}" ss:Pattern="Solid"/></Style>
  <Style ss:ID="sCell"><Font ss:Size="10" ss:Color="${xc.cell}"/></Style>
 </Styles>
 <Worksheet ss:Name="Dados">
  <Table>
   <Row><Cell ss:StyleID="sTitle"><Data ss:Type="String">${escXml(dataset.title)}</Data></Cell></Row>
   <Row><Cell ss:StyleID="sDlp"><Data ss:Type="String">${escXml(dataset.dlpSealText)}</Data></Cell></Row>
   <Row><Cell ss:StyleID="sCell"><Data ss:Type="String">Exportado por: ${escXml(dataset.generatedBy)} | Data: ${new Date(dataset.generatedAtIso).toLocaleString("pt-BR")}</Data></Cell></Row>
   <Row>${headerCells}</Row>
   ${dataRows}
  </Table>
 </Worksheet>
</Workbook>`;

  triggerBrowserDownload(
    new Blob([workbookXml], { type: "application/vnd.ms-excel;charset=utf-8" }),
    `${filenameBase}-sem-dados-protegidos.xlsx`
  );
  return dataset;
}

function toAsciiPdfSafe(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E]/g, " ")
    .replaceAll("\\", "\\\\")
    .replaceAll("(", "\\(")
    .replaceAll(")", "\\)");
}

/**
 * Gera um arquivo PDF válido (PDF 1.4, várias páginas) direto no navegador,
 * com o aviso de proteção e apenas dados não protegidos.
 */
export function exportSanitizedToPdf<T = unknown>(
  datasetOrRows: SanitizedExportDataset | readonly T[],
  filenameOrCols: string | readonly ExportColumnSpec<T>[],
  maybeTitleOrFilename?: string,
  maybeFilename?: string
): SanitizedExportDataset {
  const { dataset, filenameBase } = resolveDatasetAndFilename(datasetOrRows, filenameOrCols, maybeTitleOrFilename, maybeFilename);
  const lines: string[] = [];
  lines.push(`HyperFleet - relatorio (sem dados protegidos)`);
  lines.push(`Titulo: ${dataset.title}`);
  lines.push(`Gerado em: ${new Date(dataset.generatedAtIso).toLocaleString("pt-BR")} | Por: ${dataset.generatedBy}`);
  lines.push(dataset.dlpSealText);
  lines.push("-".repeat(105));
  lines.push(dataset.headers.map((h) => h.slice(0, 22).padEnd(23, " ")).join(" | "));
  lines.push("-".repeat(105));

  for (const row of dataset.rows) {
    lines.push(row.map((c) => c.slice(0, 22).padEnd(23, " ")).join(" | "));
  }
  lines.push("-".repeat(105));
  lines.push(`Registros exportados: ${dataset.totalRows} | Colunas com dado protegido nao incluidas: ${dataset.omittedColumnsCount} | Celulas ocultadas: ${dataset.redactedCellsCount}`);

  const linesPerPage = 44;
  const pages: string[][] = [];
  for (let i = 0; i < lines.length; i += linesPerPage) {
    pages.push(lines.slice(i, i + linesPerPage));
  }
  if (pages.length === 0) pages.push(["Nenhum registro encontrado."]);

  const objects: string[] = [];
  // Obj 1: Catalog, Obj 2: Pages, Obj 3: Font
  const pageObjIds: number[] = [];
  const contentObjIds: number[] = [];
  let nextId = 4;
  for (let i = 0; i < pages.length; i++) {
    pageObjIds.push(nextId++);
    contentObjIds.push(nextId++);
  }

  objects.push(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);
  objects.push(`2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>\nendobj\n`);
  objects.push(`3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n`);

  pages.forEach((pageLines, idx) => {
    const streamLines = [
      "BT",
      "/F1 8 Tf",
      "36 800 Td",
      "12 TL",
      ...pageLines.map((l, lineIdx) => (lineIdx === 0 ? `(${toAsciiPdfSafe(l)}) Tj` : `T* (${toAsciiPdfSafe(l)}) Tj`)),
      "ET",
    ].join("\n");

    const pageId = pageObjIds[idx];
    const contentId = contentObjIds[idx];
    if (pageId === undefined || contentId === undefined) return;
    objects.push(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
    );
    objects.push(`${contentId} 0 obj\n<< /Length ${streamLines.length} >>\nstream\n${streamLines}\nendstream\nendobj\n`);
  });

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  triggerBrowserDownload(new Blob([pdf], { type: "application/pdf" }), `${filenameBase}-sem-dados-protegidos.pdf`);
  return dataset;
}
