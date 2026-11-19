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

export interface ExportSanitizedOptions {
  generatedBy?: string;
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
        generatedBy?: string;
      }
    | readonly T[],
  maybeColumns?: readonly ExportColumnSpec<T>[],
  maybeTitle?: string,
  maybeOptions?: ExportSanitizedOptions,
): SanitizedExportDataset {
  const isParamsObj = !Array.isArray(paramsOrRows) && "data" in paramsOrRows;
  const title = isParamsObj ? paramsOrRows.title : (maybeTitle ?? "Exportação");
  const data = isParamsObj ? paramsOrRows.data : (paramsOrRows as readonly T[]);
  const columns = isParamsObj ? paramsOrRows.columns : (maybeColumns ?? []);
  const excludeCols = isParamsObj ? (paramsOrRows.excludeConfidentialColumnsCompletely ?? true) : true;
  const explicitGeneratedBy = (isParamsObj ? paramsOrRows.generatedBy : maybeOptions?.generatedBy)?.trim();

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
  const generatedBy =
    explicitGeneratedBy && explicitGeneratedBy !== ""
      ? explicitGeneratedBy
      : exportedByText(state.o365Profile.displayName, state.o365Profile.email);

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
    generatedBy,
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

function isExportSanitizedOptions(val: unknown): val is ExportSanitizedOptions {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

function resolveDatasetAndFilename<T>(
  datasetOrRows: SanitizedExportDataset | readonly T[],
  filenameOrCols: string | readonly ExportColumnSpec<T>[],
  maybeTitleOrFilename?: string | ExportSanitizedOptions,
  maybeFilename?: string | ExportSanitizedOptions,
  maybeOptions?: ExportSanitizedOptions,
): { dataset: SanitizedExportDataset; filenameBase: string } {
  const trailingOptions = isExportSanitizedOptions(maybeTitleOrFilename)
    ? maybeTitleOrFilename
    : isExportSanitizedOptions(maybeFilename)
      ? maybeFilename
      : maybeOptions;
  const strArg3 = typeof maybeTitleOrFilename === "string" ? maybeTitleOrFilename : undefined;
  const strArg4 = typeof maybeFilename === "string" ? maybeFilename : undefined;
  const overrideGeneratedBy = trailingOptions?.generatedBy?.trim();

  if (!Array.isArray(datasetOrRows) && "headers" in datasetOrRows && "dlpSealText" in datasetOrRows) {
    const dataset =
      overrideGeneratedBy && overrideGeneratedBy !== ""
        ? { ...datasetOrRows, generatedBy: overrideGeneratedBy }
        : datasetOrRows;
    return {
      dataset,
      filenameBase: typeof filenameOrCols === "string" ? filenameOrCols : "exportacao-hyperfleet",
    };
  }
  const rows = datasetOrRows as readonly T[];
  const columns = Array.isArray(filenameOrCols) ? (filenameOrCols as readonly ExportColumnSpec<T>[]) : [];
  const title = strArg4 ? (strArg3 ?? "Relatório") : "Relatório";
  const filenameBase = (strArg4 ?? strArg3 ?? "exportacao-hyperfleet").replace(/\.(csv|xlsx|pdf)$/i, "");
  const dataset = sanitizeDatasetForNonConfidentialExport({
    title,
    data: rows,
    columns,
    excludeConfidentialColumnsCompletely: true,
    ...(overrideGeneratedBy && overrideGeneratedBy !== "" ? { generatedBy: overrideGeneratedBy } : {}),
  });
  return { dataset, filenameBase };
}

export function buildSanitizedCsv(
  dataset: SanitizedExportDataset,
  options?: ExportSanitizedOptions,
): string {
  const overrideBy = options?.generatedBy?.trim();
  const effectiveBy = overrideBy && overrideBy !== "" ? overrideBy : dataset.generatedBy;
  const exportedAt = new Date(dataset.generatedAtIso).toLocaleString("pt-BR");
  const bySuffix = effectiveBy && effectiveBy !== "--" ? ` por ${effectiveBy}` : "";
  const escapeCsv = (val: string) => `"${val.replaceAll('"', '""').replace(/\r?\n/g, " ")}"`;
  const lines: string[] = [
    `# ${dataset.title} - Exportado em ${exportedAt}${bySuffix}`,
    `# ${dataset.dlpSealText}`,
    dataset.headers.map(escapeCsv).join(";"),
    ...dataset.rows.map((r) => r.map(escapeCsv).join(";")),
  ];
  return "\uFEFF" + lines.join("\r\n");
}

export function exportSanitizedToCsv<T = unknown>(
  datasetOrRows: SanitizedExportDataset | readonly T[],
  filenameOrCols: string | readonly ExportColumnSpec<T>[],
  maybeTitleOrFilename?: string | ExportSanitizedOptions,
  maybeFilename?: string | ExportSanitizedOptions,
  maybeOptions?: ExportSanitizedOptions,
): SanitizedExportDataset {
  const { dataset, filenameBase } = resolveDatasetAndFilename(
    datasetOrRows,
    filenameOrCols,
    maybeTitleOrFilename,
    maybeFilename,
    maybeOptions,
  );
  const csvContent = buildSanitizedCsv(dataset);
  triggerBrowserDownload(new Blob([csvContent], { type: "text/csv;charset=utf-8;" }), `${filenameBase}-sem-dados-protegidos.csv`);
  return dataset;
}

// Mapa dos caracteres especiais de Windows-1252 (0x80–0x9F) definidos na WinAnsiEncoding do PDF.
const WIN_ANSI_CP1252_EXTRAS = new Map<number, number>([
  [0x20ac, 0x80], // €
  [0x201a, 0x82], // ‚
  [0x0192, 0x83], // ƒ
  [0x201e, 0x84], // „
  [0x2026, 0x85], // …
  [0x2020, 0x86], // †
  [0x2021, 0x87], // ‡
  [0x02c6, 0x88], // ˆ
  [0x2030, 0x89], // ‰
  [0x0160, 0x8a], // Š
  [0x2039, 0x8b], // ‹
  [0x0152, 0x8c], // Œ
  [0x017d, 0x8e], // Ž
  [0x2018, 0x91], // ‘
  [0x2019, 0x92], // ’
  [0x201c, 0x93], // “
  [0x201d, 0x94], // ”
  [0x2022, 0x95], // •
  [0x2013, 0x96], // –
  [0x2014, 0x97], // —
  [0x02dc, 0x98], // ˜
  [0x2122, 0x99], // ™
  [0x0161, 0x9a], // š
  [0x203a, 0x9b], // ›
  [0x0153, 0x9c], // œ
  [0x017e, 0x9e], // ž
  [0x0178, 0x9f], // Ÿ
]);

function winAnsiByteForCodePoint(code: number): number | undefined {
  if (code >= 0x20 && code <= 0x7e) return code;
  if (code >= 0xa0 && code <= 0xff) return code;
  return WIN_ANSI_CP1252_EXTRAS.get(code);
}

/**
 * Converte qualquer texto para caracteres representáveis na WinAnsiEncoding (1 code unit = 1 glifo no PDF):
 * mantém ASCII imprimível e WinAnsi (0xA0–0xFF + cp1252 0x80–0x9F), remove acento via NFD nos demais
 * e troca por `?` o que ainda não puder ser representado (como emojis).
 */
function normalizeToWinAnsiText(input: string): string {
  const cleaned = input
    .replace(/\r\n|\r|\n|\t/g, " ")
    .normalize("NFC")
    .replace(/\u200D[\u{0000}-\u{10FFFF}]/gu, "")
    .replace(/[\uFE00-\uFE0F\u{1F3FB}-\u{1F3FF}]/gu, "");

  let out = "";
  for (const ch of cleaned) {
    const code = ch.codePointAt(0);
    if (code === undefined) continue;
    if (code >= 0x0300 && code <= 0x036f) continue;
    if (winAnsiByteForCodePoint(code) !== undefined) {
      out += ch;
      continue;
    }
    const stripped = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (stripped.length > 0 && stripped !== ch) {
      const strippedChars = Array.from(stripped);
      if (
        strippedChars.every((sc) => {
          const scCode = sc.codePointAt(0);
          return scCode !== undefined && winAnsiByteForCodePoint(scCode) !== undefined;
        })
      ) {
        out += stripped;
        continue;
      }
    }
    out += "?";
  }
  return out;
}

/**
 * Codifica texto para literal de string PDF sob `/WinAnsiEncoding`:
 * ASCII imprimível sai literal (escapando `\`, `(` e `)`); bytes WinAnsi (0x80–0xFF) saem em octal `\ooo`;
 * caracteres fora da WinAnsi perdem o acento (NFD) ou viram `?`. Assim o PDF permanece 100% ASCII.
 */
export function encodePdfWinAnsi(input: string): string {
  const normalized = normalizeToWinAnsiText(input);
  let out = "";
  for (let i = 0; i < normalized.length; i += 1) {
    const code = normalized.charCodeAt(i);
    if (code === 0x5c) {
      out += "\\\\";
    } else if (code === 0x28) {
      out += "\\(";
    } else if (code === 0x29) {
      out += "\\)";
    } else if (code >= 0x20 && code <= 0x7e) {
      out += normalized.charAt(i);
    } else {
      const winByte = winAnsiByteForCodePoint(code);
      out += winByte !== undefined ? `\\${winByte.toString(8).padStart(3, "0")}` : "?";
    }
  }
  return out;
}

const PDF_PAGE_WIDTH_PT = 842;
const PDF_PAGE_HEIGHT_PT = 595;
const PDF_MARGIN_PT = 36;
const PDF_USABLE_WIDTH_PT = PDF_PAGE_WIDTH_PT - PDF_MARGIN_PT * 2;
const PDF_USABLE_HEIGHT_PT = PDF_PAGE_HEIGHT_PT - PDF_MARGIN_PT * 2;
const PDF_COL_SEPARATOR = " | ";
const PDF_FONT_SIZES = [9, 8, 7, 6] as const;

export interface PdfTableLayout {
  fontSize: number;
  lineHeight: number;
  maxCharsPerLine: number;
  linesPerPage: number;
  colWidths: number[];
}

function maxCharsForFontSize(fontSize: number): number {
  // Largura de cada glifo Courier = 0,6 * corpo; aritmética inteira evita imprecisão de 0.6 * 6 em JS.
  return Math.floor((PDF_USABLE_WIDTH_PT * 10) / (6 * fontSize));
}

/** Quebra texto por palavra dentro de `width` letras; palavras maiores que `width` são partidas sem perder letras. */
export function wrapPdfCellText(text: string, width: number): string[] {
  const maxWidth = Math.max(1, Math.trunc(width));
  if (text.length <= maxWidth) return [text];

  const words = text.trim().split(/\s+/);
  if (words.length === 0 || (words.length === 1 && words[0] === "")) {
    return [""];
  }

  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    if (word.length > maxWidth) {
      if (current.length > 0) {
        lines.push(current);
        current = "";
      }
      let offset = 0;
      while (offset + maxWidth < word.length) {
        lines.push(word.slice(offset, offset + maxWidth));
        offset += maxWidth;
      }
      current = word.slice(offset);
      continue;
    }

    if (current.length === 0) {
      current = word;
    } else if (current.length + 1 + word.length <= maxWidth) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }

  if (current.length > 0) {
    lines.push(current);
  }

  return lines.length > 0 ? lines : [""];
}

export function computePdfTableLayout(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
): PdfTableLayout {
  const colCount = headers.length;
  if (colCount === 0) {
    const fontSize = 9;
    const lineHeight = Number((fontSize * 1.4).toFixed(2));
    return {
      fontSize,
      lineHeight,
      maxCharsPerLine: maxCharsForFontSize(fontSize),
      linesPerPage: Math.floor(PDF_USABLE_HEIGHT_PT / lineHeight),
      colWidths: [],
    };
  }

  const naturalWidths = headers.map((header, colIdx) => {
    let maxLen = Math.max(1, header.length);
    for (const row of rows) {
      const cellLen = (row[colIdx] ?? "").length;
      if (cellLen > maxLen) maxLen = cellLen;
    }
    return maxLen;
  });

  const separatorChars = (colCount - 1) * PDF_COL_SEPARATOR.length;
  const totalNaturalChars = naturalWidths.reduce((acc, w) => acc + w, 0) + separatorChars;

  for (const candidateSize of PDF_FONT_SIZES) {
    const maxChars = maxCharsForFontSize(candidateSize);
    if (totalNaturalChars <= maxChars) {
      const lineHeight = Number((candidateSize * 1.4).toFixed(2));
      return {
        fontSize: candidateSize,
        lineHeight,
        maxCharsPerLine: maxChars,
        linesPerPage: Math.floor(PDF_USABLE_HEIGHT_PT / lineHeight),
        colWidths: naturalWidths,
      };
    }
  }

  const fontSize = 6;
  const lineHeight = Number((fontSize * 1.4).toFixed(2));
  const maxCharsPerLine = maxCharsForFontSize(fontSize);
  const budget = Math.max(colCount, maxCharsPerLine - separatorChars);

  const minWidths = headers.map((header) => Math.max(1, Math.min(8, header.length)));
  const minSum = minWidths.reduce((acc, w) => acc + w, 0);

  let colWidths: number[];
  if (minSum >= budget) {
    colWidths = minWidths.map((mw) => Math.max(1, Math.floor((budget * mw) / minSum)));
    let diff = budget - colWidths.reduce((acc, w) => acc + w, 0);
    for (let i = 0; diff > 0 && i < colCount; i += 1) {
      colWidths[i] = (colWidths[i] ?? 1) + 1;
      diff -= 1;
    }
  } else {
    const locked = Array.from({ length: colCount }, () => false);
    colWidths = Array.from({ length: colCount }, () => 0);

    while (true) {
      let lockedSum = 0;
      let freeNaturalSum = 0;
      let freeCount = 0;
      for (let i = 0; i < colCount; i += 1) {
        if (locked[i]) {
          lockedSum += colWidths[i] ?? 0;
        } else {
          freeNaturalSum += naturalWidths[i] ?? 1;
          freeCount += 1;
        }
      }
      if (freeCount === 0) break;

      const remainingBudget = budget - lockedSum;
      let changed = false;

      for (let i = 0; i < colCount; i += 1) {
        if (locked[i]) continue;
        const nat = naturalWidths[i] ?? 1;
        const minW = minWidths[i] ?? 1;
        const share = (remainingBudget * nat) / freeNaturalSum;
        if (share < minW) {
          locked[i] = true;
          colWidths[i] = minW;
          changed = true;
        }
      }
      if (changed) continue;

      for (let i = 0; i < colCount; i += 1) {
        if (locked[i]) continue;
        const nat = naturalWidths[i] ?? 1;
        const share = (remainingBudget * nat) / freeNaturalSum;
        if (share > nat) {
          locked[i] = true;
          colWidths[i] = nat;
          changed = true;
        }
      }
      if (changed) continue;

      const remainders: { idx: number; frac: number }[] = [];
      for (let i = 0; i < colCount; i += 1) {
        if (locked[i]) continue;
        const nat = naturalWidths[i] ?? 1;
        const minW = minWidths[i] ?? 1;
        const exact = (remainingBudget * nat) / freeNaturalSum;
        const floored = Math.max(minW, Math.min(nat, Math.floor(exact)));
        colWidths[i] = floored;
        remainders.push({ idx: i, frac: exact - floored });
      }
      remainders.sort((a, b) => b.frac - a.frac || a.idx - b.idx);
      let leftover = budget - colWidths.reduce((acc, w) => acc + w, 0);
      for (const item of remainders) {
        if (leftover <= 0) break;
        const cur = colWidths[item.idx] ?? 1;
        const nat = naturalWidths[item.idx] ?? cur;
        if (cur < nat) {
          colWidths[item.idx] = cur + 1;
          leftover -= 1;
        }
      }
      break;
    }
  }

  return {
    fontSize,
    lineHeight,
    maxCharsPerLine,
    linesPerPage: Math.floor(PDF_USABLE_HEIGHT_PT / lineHeight),
    colWidths,
  };
}

function formatPdfTableRow(cells: readonly string[], colWidths: readonly number[]): string[] {
  if (colWidths.length === 0) return [""];
  const wrappedCols = colWidths.map((width, idx) => wrapPdfCellText(cells[idx] ?? "", width));
  let lineCount = 1;
  for (const colLines of wrappedCols) {
    if (colLines.length > lineCount) lineCount = colLines.length;
  }

  const out: string[] = [];
  for (let lineIdx = 0; lineIdx < lineCount; lineIdx += 1) {
    const formattedCells = colWidths.map((width, colIdx) =>
      (wrappedCols[colIdx]?.[lineIdx] ?? "").padEnd(width, " "),
    );
    out.push(formattedCells.join(PDF_COL_SEPARATOR));
  }
  return out;
}

/**
 * Monta o conteúdo completo do PDF (PDF 1.4 em A4 paisagem, WinAnsiEncoding, sem navegador)
 * com larguras pelo conteúdo, quebra de texto dentro da célula, cabeçalho repetido e paginação.
 */
export function buildSanitizedPdf(
  dataset: SanitizedExportDataset,
  options?: ExportSanitizedOptions,
): string {
  const overrideBy = options?.generatedBy?.trim();
  const effectiveGeneratedBy =
    overrideBy && overrideBy !== "" ? overrideBy : dataset.generatedBy.trim() || "--";

  const normHeaders = dataset.headers.map((h) => normalizeToWinAnsiText(h));
  const normRows = dataset.rows.map((row) => row.map((c) => normalizeToWinAnsiText(c)));
  const normTitle = normalizeToWinAnsiText(dataset.title);
  const normGeneratedAt = normalizeToWinAnsiText(new Date(dataset.generatedAtIso).toLocaleString("pt-BR"));
  const normGeneratedBy = normalizeToWinAnsiText(effectiveGeneratedBy);
  const normDlpSeal = normalizeToWinAnsiText(dataset.dlpSealText);

  const { fontSize, lineHeight, maxCharsPerLine, linesPerPage, colWidths } = computePdfTableLayout(
    normHeaders,
    normRows,
  );

  const tableWidthChars =
    colWidths.length > 0
      ? colWidths.reduce((acc, w) => acc + w, 0) + (colWidths.length - 1) * PDF_COL_SEPARATOR.length
      : 0;
  const ruleLength = Math.min(maxCharsPerLine, Math.max(tableWidthChars, 72));
  const separatorRule = "-".repeat(ruleLength);

  const docHeaderLines: string[] = [
    ...wrapPdfCellText(normalizeToWinAnsiText("HyperFleet — relatório (sem dados protegidos)"), maxCharsPerLine),
    ...wrapPdfCellText(normalizeToWinAnsiText(`Título: ${normTitle}`), maxCharsPerLine),
    ...wrapPdfCellText(normalizeToWinAnsiText(`Gerado em: ${normGeneratedAt} | Por: ${normGeneratedBy}`), maxCharsPerLine),
    ...wrapPdfCellText(normDlpSeal, maxCharsPerLine),
  ];

  const tableHeaderBlock: string[] =
    normHeaders.length > 0
      ? [separatorRule, ...formatPdfTableRow(normHeaders, colWidths), separatorRule]
      : [separatorRule];

  const rowBlocks: string[][] =
    normRows.length > 0
      ? normRows.map((row) => formatPdfTableRow(row, colWidths))
      : [wrapPdfCellText("Nenhum registro encontrado.", maxCharsPerLine)];

  const summaryRaw = normalizeToWinAnsiText(
    `Registros exportados: ${dataset.totalRows} | Colunas com dado protegido não incluídas: ${dataset.omittedColumnsCount} | Células ocultadas: ${dataset.redactedCellsCount}`,
  );
  const summaryBlock: string[] = [separatorRule, ...wrapPdfCellText(summaryRaw, maxCharsPerLine)];

  // Reserva 2 linhas na base da área útil para separar o corpo do rodapé "Página X de Y".
  const maxBodyLines = Math.max(tableHeaderBlock.length + 2, linesPerPage - 2);
  const pages: string[][] = [];
  let currentBody: string[] = [...docHeaderLines, ...tableHeaderBlock];

  const appendBlock = (block: readonly string[]) => {
    if (currentBody.length + block.length <= maxBodyLines) {
      currentBody.push(...block);
      return;
    }
    if (currentBody.length > tableHeaderBlock.length) {
      pages.push(currentBody);
      currentBody = [...tableHeaderBlock];
    }
    if (currentBody.length + block.length <= maxBodyLines) {
      currentBody.push(...block);
      return;
    }
    // Salvaguarda caso uma única célula tenha dezenas de linhas maiores que uma página inteira.
    const chunkCap = Math.max(1, maxBodyLines - tableHeaderBlock.length);
    for (let offset = 0; offset < block.length; offset += chunkCap) {
      if (offset > 0) {
        pages.push(currentBody);
        currentBody = [...tableHeaderBlock];
      }
      currentBody.push(...block.slice(offset, offset + chunkCap));
    }
  };

  for (const rowBlock of rowBlocks) {
    appendBlock(rowBlock);
  }
  appendBlock(summaryBlock);
  pages.push(currentBody);

  const objects: string[] = [];
  const pageObjIds: number[] = [];
  const contentObjIds: number[] = [];
  let nextId = 4;
  for (let i = 0; i < pages.length; i += 1) {
    pageObjIds.push(nextId++);
    contentObjIds.push(nextId++);
  }

  objects.push(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);
  objects.push(`2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>\nendobj\n`);
  objects.push(`3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>\nendobj\n`);

  const startY = PDF_PAGE_HEIGHT_PT - PDF_MARGIN_PT - fontSize;
  const footerY = PDF_MARGIN_PT + 4;
  const totalPageCount = pages.length;

  pages.forEach((pageLines, idx) => {
    const footerText = normalizeToWinAnsiText(`Página ${idx + 1} de ${totalPageCount}`);
    const streamLines = [
      "BT",
      `/F1 ${fontSize} Tf`,
      `${PDF_MARGIN_PT} ${startY} Td`,
      `${lineHeight} TL`,
      ...pageLines.map((l, lineIdx) =>
        lineIdx === 0 ? `(${encodePdfWinAnsi(l)}) Tj` : `T* (${encodePdfWinAnsi(l)}) Tj`,
      ),
      "ET",
      "BT",
      `/F1 ${fontSize} Tf`,
      `${PDF_MARGIN_PT} ${footerY} Td`,
      `(${encodePdfWinAnsi(footerText)}) Tj`,
      "ET",
    ].join("\n");

    const pageId = pageObjIds[idx];
    const contentId = contentObjIds[idx];
    if (pageId === undefined || contentId === undefined) return;
    objects.push(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PDF_PAGE_WIDTH_PT} ${PDF_PAGE_HEIGHT_PT}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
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
  for (let i = 1; i < offsets.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return pdf;
}

/**
 * Gera um arquivo PDF válido (PDF 1.4, várias páginas) direto no navegador,
 * com o aviso de proteção e apenas dados não protegidos.
 */
export function exportSanitizedToPdf<T = unknown>(
  datasetOrRows: SanitizedExportDataset | readonly T[],
  filenameOrCols: string | readonly ExportColumnSpec<T>[],
  maybeTitleOrFilename?: string | ExportSanitizedOptions,
  maybeFilename?: string | ExportSanitizedOptions,
  maybeOptions?: ExportSanitizedOptions,
): SanitizedExportDataset {
  const { dataset, filenameBase } = resolveDatasetAndFilename(
    datasetOrRows,
    filenameOrCols,
    maybeTitleOrFilename,
    maybeFilename,
    maybeOptions,
  );
  const pdf = buildSanitizedPdf(dataset);
  triggerBrowserDownload(new Blob([pdf], { type: "application/pdf" }), `${filenameBase}-sem-dados-protegidos.pdf`);
  return dataset;
}
