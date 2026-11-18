import type { PartCatalogItem, PartListInput, PartListKind, PartRequestRow, PartUsage } from "../../../lib/ops/parts-api";

// ---------- Busca ----------

function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Busca por nome, SKU, marca e categoria; ignora acento e maiúscula. Vazio devolve tudo. */
export function filterParts(parts: readonly PartCatalogItem[], term: string): PartCatalogItem[] {
  const needle = fold(term.trim());
  if (!needle) return [...parts];
  return parts.filter((part) => [part.name, part.sku, part.brand, part.category].some((field) => fold(field ?? "").includes(needle)));
}

export function filterByTitle<T extends { title: string }>(items: readonly T[], term: string): T[] {
  const needle = fold(term.trim());
  if (!needle) return [...items];
  return items.filter((item) => fold(item.title).includes(needle));
}

// ---------- Colunas ----------

export type ColumnId = "sku" | "name" | "category" | "brand" | "unit_cost" | "sla_hours" | "supplier_name" | "abc_curve" | "nc_category_code";

export const PART_COLUMNS: readonly { id: ColumnId; label: string }[] = [
  { id: "sku", label: "Código (SKU)" },
  { id: "name", label: "Nome" },
  { id: "category", label: "Categoria" },
  { id: "brand", label: "Marca" },
  { id: "unit_cost", label: "Custo unitário" },
  { id: "sla_hours", label: "Prazo (horas)" },
  { id: "supplier_name", label: "Fornecedor" },
  { id: "abc_curve", label: "Curva" },
  { id: "nc_category_code", label: "Categoria de problema" },
];

export const DEFAULT_COLUMNS: readonly ColumnId[] = ["sku", "name", "category", "brand", "unit_cost", "supplier_name", "abc_curve"];

const COLUMN_IDS = PART_COLUMNS.map((column) => column.id);

/** Mantém só colunas conhecidas, sem repetir, na ordem do cadastro. Nenhuma válida: volta ao padrão. */
export function normalizeColumns(value: unknown): ColumnId[] {
  const list: unknown[] = Array.isArray(value) ? value : [];
  const chosen = COLUMN_IDS.filter((id) => list.includes(id));
  return chosen.length > 0 ? chosen : [...DEFAULT_COLUMNS];
}

export function toggleColumn(current: readonly ColumnId[], id: ColumnId): ColumnId[] {
  return COLUMN_IDS.filter((column) => (column === id ? !current.includes(column) : current.includes(column)));
}

export const selectAllColumns = (): ColumnId[] => [...COLUMN_IDS];

export function canSaveColumns(selected: readonly ColumnId[]): boolean {
  return selected.length >= 1;
}

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function columnsStorageKey(tenantId: string, userId: string): string {
  return `kxfleet:pecas:colunas:v1:${tenantId}:${userId}`;
}

export function loadColumns(storage: KeyValueStorage | undefined, key: string): ColumnId[] {
  try {
    const raw = storage?.getItem(key);
    return normalizeColumns(raw ? JSON.parse(raw) : undefined);
  } catch {
    return [...DEFAULT_COLUMNS];
  }
}

export function saveColumns(storage: KeyValueStorage | undefined, key: string, columns: readonly ColumnId[]): boolean {
  try {
    if (!storage || !canSaveColumns(columns)) return false;
    storage.setItem(key, JSON.stringify(normalizeColumns(columns)));
    return true;
  } catch {
    return false;
  }
}

// ---------- Peça: formulário ----------

export interface PartForm {
  sku: string;
  name: string;
  category: string;
  brand: string;
  unit_cost: string;
  sla_hours: string;
  supplier_name: string;
  abc_curve: "A" | "B" | "C";
  nc_category_code: string;
}

export const emptyPartForm = (): PartForm => ({
  sku: "", name: "", category: "", brand: "", unit_cost: "0", sla_hours: "0", supplier_name: "", abc_curve: "C", nc_category_code: "",
});

export function partToForm(part: PartCatalogItem): PartForm {
  return {
    sku: part.sku, name: part.name, category: part.category, brand: part.brand,
    unit_cost: String(part.unit_cost), sla_hours: String(part.sla_hours), supplier_name: part.supplier_name,
    abc_curve: part.abc_curve, nc_category_code: part.nc_category_code,
  };
}

function parseNumber(text: string): number {
  return Number(text.trim().replace(",", "."));
}

export function validatePartForm(form: PartForm): string | undefined {
  if (!form.sku.trim()) return "Informe o código (SKU) da peça.";
  if (!form.name.trim()) return "Informe o nome da peça.";
  const cost = parseNumber(form.unit_cost || "0");
  if (!Number.isFinite(cost) || cost < 0) return "O custo unitário deve ser zero ou mais.";
  const sla = parseNumber(form.sla_hours || "0");
  if (!Number.isFinite(sla) || sla < 0 || !Number.isInteger(sla)) return "O prazo deve ser um número inteiro de horas, zero ou mais.";
  return undefined;
}

export function buildPartBody(form: PartForm): Omit<PartCatalogItem, "id"> {
  return {
    sku: form.sku.trim(),
    name: form.name.trim(),
    category: form.category.trim() || "Geral",
    brand: form.brand.trim(),
    unit_cost: parseNumber(form.unit_cost || "0"),
    sla_hours: parseNumber(form.sla_hours || "0"),
    supplier_name: form.supplier_name.trim(),
    abc_curve: form.abc_curve,
    nc_category_code: form.nc_category_code.trim(),
  };
}

/** O que usa a peça, em frases curtas; vazio quando nada usa. */
export function describeUsage(usage: PartUsage): string[] {
  const lines: string[] = [];
  const add = (count: number, one: string, many: string) => { if (count > 0) lines.push(`${count} ${count === 1 ? one : many}`); };
  add(usage.requests, "pedido de peça", "pedidos de peça");
  add(usage.stock_items, "item de estoque", "itens de estoque");
  add(usage.acquisition_items, "item de aquisição", "itens de aquisição");
  add(usage.part_lists, "lista de peças", "listas de peças");
  add(usage.plan_items, "item de plano de preventiva", "itens de planos de preventiva");
  return lines;
}

export function canOfferPartDelete(usage: PartUsage | undefined): boolean {
  return usage !== undefined && !usage.in_use;
}

// ---------- Listas de peças ----------

export const LIST_KINDS: readonly { value: PartListKind; label: string }[] = [
  { value: "cavalo", label: "Cavalo" },
  { value: "carreta", label: "Carreta" },
];

export function listKindLabel(kind: string): string {
  return LIST_KINDS.find((item) => item.value === kind)?.label ?? kind;
}

export interface ListLineDraft { part_id: string; quantity: string }
export interface ListForm { title: string; kind: PartListKind; lines: ListLineDraft[] }

export const emptyListForm = (): ListForm => ({ title: "", kind: "cavalo", lines: [] });

export function validateTitle(title: string): string | undefined {
  return title.trim() ? undefined : "Informe o título da lista.";
}

export function validateListForm(form: ListForm): string | undefined {
  const titleError = validateTitle(form.title);
  if (titleError) return titleError;
  const seen = new Set<string>();
  for (const line of form.lines) {
    if (!line.part_id) return "Escolha a peça em todas as linhas.";
    if (seen.has(line.part_id)) return "A mesma peça aparece mais de uma vez na lista.";
    seen.add(line.part_id);
    const quantity = Number(line.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) return "A quantidade de cada peça deve ser um número inteiro de 1 ou mais.";
  }
  return undefined;
}

export function buildListBody(form: ListForm): PartListInput {
  return {
    title: form.title.trim(),
    kind: form.kind,
    items: form.lines.map((line) => ({ part_id: line.part_id, quantity: Number(line.quantity) })),
  };
}

export function addListLine(lines: readonly ListLineDraft[], partId: string): ListLineDraft[] {
  if (!partId || lines.some((line) => line.part_id === partId)) return [...lines];
  return [...lines, { part_id: partId, quantity: "1" }];
}

export function removeListLine(lines: readonly ListLineDraft[], partId: string): ListLineDraft[] {
  return lines.filter((line) => line.part_id !== partId);
}

export function setListLineQuantity(lines: readonly ListLineDraft[], partId: string, quantity: string): ListLineDraft[] {
  return lines.map((line) => (line.part_id === partId ? { ...line, quantity } : line));
}

// ---------- Pedidos ----------

export type RequestStatus = PartRequestRow["status"];
export type RequestAction = "approve" | "reject" | "receive";

export const REQUEST_STATUSES: readonly { value: RequestStatus; label: string }[] = [
  { value: "pending", label: "Pendente" },
  { value: "approved", label: "Aprovada" },
  { value: "rejected", label: "Rejeitada" },
  { value: "received", label: "Recebida" },
];

export function requestStatusLabel(status: string): string {
  return REQUEST_STATUSES.find((item) => item.value === status)?.label ?? status;
}

/** Ações permitidas por situação: pendente aprova ou rejeita; aprovada é recebida; o resto só consulta. */
export function allowedRequestActions(status: RequestStatus): RequestAction[] {
  if (status === "pending") return ["approve", "reject"];
  if (status === "approved") return ["receive"];
  return [];
}

export function filterRequests(requests: readonly PartRequestRow[], status: RequestStatus | undefined): PartRequestRow[] {
  return status ? requests.filter((request) => request.status === status) : [...requests];
}

export function validateRejectReason(reason: string): string | undefined {
  return reason.trim() ? undefined : "Informe o motivo da rejeição.";
}

export function buildRejectBody(reason: string): { reason: string } {
  return { reason: reason.trim() };
}

/** Linhas "quem e quando" do pedido, na ordem em que aconteceram; vazio quando nada foi decidido. */
export function requestHistory(request: PartRequestRow): { verb: string; by: string; at: string }[] {
  const rows: { verb: string; by: string; at: string }[] = [];
  if (request.approved_at) rows.push({ verb: "Aprovada", by: request.approved_by_name, at: request.approved_at });
  if (request.rejected_at) rows.push({ verb: "Rejeitada", by: request.rejected_by_name, at: request.rejected_at });
  if (request.received_at) rows.push({ verb: "Recebida", by: request.received_by_name, at: request.received_at });
  return rows;
}
