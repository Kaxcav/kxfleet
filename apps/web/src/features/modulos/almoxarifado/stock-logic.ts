import type {
  StockApplication, StockItemDetail, StockItemStatus, StockMovementEntry, StockMovementPresignFile, StockPartKind, StockRequest, StockRequestItem, StockRequestStage,
} from "../../../lib/ops/stock-api";

/** Colunas do quadro de movimentações, com os nomes literais. */
export const KANBAN_COLUMNS: readonly { stage: Extract<StockRequestStage, "pending" | "separation" | "conciliation">; title: string; hint: string }[] = [
  { stage: "pending", title: "SOLICITAÇÕES", hint: "Pedidos novos, esperando triagem." },
  { stage: "separation", title: "AG. OPERAÇÃO", hint: "O almoxarife separa e entrega as peças." },
  { stage: "conciliation", title: "AG. CONCILIAÇÃO", hint: "Entregues: confirme o que foi usado e o que voltou." },
];

export const ITEM_STATUS_LABELS: Record<StockItemStatus, string> = {
  pending: "Em triagem",
  unavailable: "Sem saldo",
  separating: "Em separação",
  dispatched: "Despachado",
  delivered: "Entregue",
  used: "Utilizado",
  partially_used: "Parcialmente utilizado",
  unused: "Não utilizado",
  partially_returned: "Parcialmente devolvido",
  returned: "Devolvido",
  received: "Recebido",
};

export const PART_KIND_LABELS: Record<StockPartKind, string> = {
  new: "Nova", refurbished: "Recondicionada", obsolete: "Obsoleta", scrap: "Sucata",
};
export const APPLICATION_LABELS: Record<StockApplication, string> = {
  fleet: "Frota", operational: "Operacional", both: "Ambos",
};
export const REQUEST_KIND_LABELS = { service_order: "Peças para O.S.", transfer: "Transferência entre unidades" } as const;

export type BadgeTone = "default" | "secondary" | "destructive" | "outline";
export function itemStatusTone(status: StockItemStatus): BadgeTone {
  switch (status) {
    case "unavailable": return "destructive";
    case "pending": return "outline";
    case "used": case "received": case "delivered": return "default";
    default: return "secondary";
  }
}
export function badgeTone(severity: string): BadgeTone {
  switch (severity) {
    case "warning": return "destructive";
    case "success": return "default";
    case "attention": return "secondary";
    default: return "outline";
  }
}

/**
 * Texto das informações do ativo para o cartão e o pedido ("Marca: Volvo · Modelo: FH 540").
 * Mostra no máximo duas, pula as sem valor; lista vazia ou ausente = nada (string vazia).
 */
export function assetInfoText(request: Pick<StockRequest, "asset_info">): string {
  return (request.asset_info ?? [])
    .filter((entry) => entry.value.trim() !== "")
    .slice(0, 2)
    .map((entry) => `${entry.label}: ${entry.value.trim()}`)
    .join(" · ");
}

/** Agrupa as solicitações abertas por coluna; as encerradas não aparecem no quadro. */
export function groupKanban(requests: readonly StockRequest[]): Record<"pending" | "separation" | "conciliation", StockRequest[]> {
  const out = { pending: [] as StockRequest[], separation: [] as StockRequest[], conciliation: [] as StockRequest[] };
  for (const request of requests) {
    if (request.stage === "pending" || request.stage === "separation" || request.stage === "conciliation") out[request.stage].push(request);
  }
  return out;
}

const hasStatus = (request: StockRequest, ...statuses: StockItemStatus[]) => request.items.some((item) => statuses.includes(item.status));

/** O que cada passo pode fazer agora, conforme a situação dos itens. */
export function availableSteps(request: StockRequest) {
  const isOrder = request.kind === "service_order";
  return {
    triage: hasStatus(request, "pending", "unavailable"),
    separate: isOrder && hasStatus(request, "separating"),
    deliver: isOrder && hasStatus(request, "dispatched"),
    send: !isOrder && hasStatus(request, "separating"),
    receive: !isOrder && hasStatus(request, "dispatched"),
    reconcile: isOrder && hasStatus(request, "delivered"),
    cancel: request.stage !== "done" && request.stage !== "cancelled"
      && !hasStatus(request, "delivered", "used", "partially_used", "unused", "received")
      && !(request.kind === "transfer" && hasStatus(request, "dispatched")),
  };
}

export const itemsWithStatus = (request: StockRequest, status: StockItemStatus): StockRequestItem[] => request.items.filter((item) => item.status === status);

/** Linhas da conciliação: cada peça entregue com a quantidade devolvida (começa em zero = tudo consumido). */
export function reconcileDefaults(request: StockRequest): Record<string, number> {
  const out: Record<string, number> = {};
  for (const item of itemsWithStatus(request, "delivered")) out[item.id] = 0;
  return out;
}

export function clampQuantity(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(Math.max(0, Math.trunc(value)), max);
}

/** Resumo da conciliação: quantas peças voltam ao saldo e quantas viram baixa definitiva. */
export function reconcileSummary(request: StockRequest, returned: Record<string, number>): { back: number; used: number } {
  let back = 0;
  let used = 0;
  for (const item of itemsWithStatus(request, "delivered")) {
    const r = clampQuantity(returned[item.id] ?? 0, item.qty_delivered);
    back += r;
    used += item.qty_delivered - r;
  }
  return { back, used };
}

// ---- Inventário -----------------------------------------------------------------------

export const hasLocation = (item: Pick<StockItemDetail, "aisle" | "shelf" | "bin">) => Boolean(item.aisle || item.shelf || item.bin);
export const locationText = (item: Pick<StockItemDetail, "aisle" | "shelf" | "bin">) => [item.aisle, item.shelf, item.bin].filter(Boolean).join(" · ");

export interface InventoryFilters {
  search?: string;
  unitId?: string;
  kind?: StockPartKind;
  application?: StockApplication;
  street?: string;
  label?: "never" | "printed";
}

const normalize = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function filterInventory(items: readonly StockItemDetail[], filters: InventoryFilters): StockItemDetail[] {
  const term = normalize(filters.search?.trim() ?? "");
  return items.filter((item) => {
    if (filters.unitId && item.unit_id !== filters.unitId) return false;
    if (filters.kind && item.kind !== filters.kind) return false;
    if (filters.application && item.application !== filters.application) return false;
    if (filters.street !== undefined && filters.street !== "" && (item.aisle || "") !== filters.street) return false;
    if (filters.label === "never" && item.label_printed_at) return false;
    if (filters.label === "printed" && !item.label_printed_at) return false;
    if (term) {
      const haystack = normalize([item.sku, item.name, item.client_code, item.brand, item.category, locationText(item)].join(" "));
      if (!haystack.includes(term)) return false;
    }
    return true;
  });
}

/** Ruas (corredores) existentes no recorte, para o filtro `Rua`. */
export function streetOptions(items: readonly StockItemDetail[]): string[] {
  return Array.from(new Set(items.map((item) => item.aisle).filter(Boolean))).sort((a, b) => a.localeCompare(b, "pt-BR"));
}

/** Indicadores do topo do inventário: tudo calculado do recorte, nada fixo. */
export function inventorySummary(items: readonly StockItemDetail[]) {
  return {
    total: items.length,
    value: items.reduce((sum, item) => sum + item.total_value, 0),
    withoutLocation: items.filter((item) => !hasLocation(item)).length,
    withoutLabel: items.filter((item) => !item.label_printed_at).length,
  };
}

export function stockLevel(item: Pick<StockItemDetail, "balance" | "minimum" | "reorder_point">): "below" | "reorder" | "safe" {
  if (item.minimum > 0 && item.balance <= item.minimum) return "below";
  if (item.reorder_point > 0 && item.balance <= item.reorder_point) return "reorder";
  return "safe";
}

export const BULK_NO_SELECTION_REASON = "Marque pelo menos um item";

/** Mantém apenas itens marcados que estão visíveis no recorte atual da tabela. */
export function selectedInventoryItems(visibleItems: readonly StockItemDetail[], selectedIds: readonly string[]): StockItemDetail[] {
  if (selectedIds.length === 0 || visibleItems.length === 0) return [];
  const marked = new Set(selectedIds);
  return visibleItems.filter((item) => marked.has(item.id));
}

export function canBulkActOnInventory(markedCount: number): boolean {
  return markedCount >= 1;
}

/** Valida campo inteiro não negativo do cadastro de estoque, sem transformar negativo em zero. */
export function validateStockWholeField(raw: string, fieldLabel: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return `Informe ${fieldLabel.toLowerCase()} (zero ou mais).`;
  if (!/^-?\d+$/.test(trimmed)) return `${fieldLabel} deve ser um número inteiro.`;
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < 0) return `${fieldLabel} não pode ser negativo.`;
  return undefined;
}

export function validateNewStockItemNumbers(fields: { minimum: string; reorder: string; initial: string }): string[] {
  return [
    validateStockWholeField(fields.initial, "O saldo inicial"),
    validateStockWholeField(fields.minimum, "O estoque mínimo"),
    validateStockWholeField(fields.reorder, "O ponto de reposição"),
  ].filter((msg): msg is string => msg !== undefined);
}

export function validateEditStockItemNumbers(fields: { minimum: string; reorder: string }): string[] {
  return [
    validateStockWholeField(fields.minimum, "O estoque mínimo"),
    validateStockWholeField(fields.reorder, "O ponto de reposição"),
  ].filter((msg): msg is string => msg !== undefined);
}

export function parseWholeNonNegative(raw: string): number {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return Number.NaN;
  return Number(trimmed);
}

// ---- Reposição ------------------------------------------------------------------------

/** Quantidade digitada vira inteiro maior ou igual a zero. */
export function parseQuantity(text: string): number {
  const n = Number.parseInt(text, 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Linhas da reposição que vão para a compra: quantidade maior que zero. */
export function replenishmentPayload(rows: readonly { part_id: string; quantity: number }[]): { part_id: string; quantity: number }[] {
  const byPart = new Map<string, number>();
  for (const row of rows) if (row.quantity > 0) byPart.set(row.part_id, (byPart.get(row.part_id) ?? 0) + row.quantity);
  return Array.from(byPart, ([part_id, quantity]) => ({ part_id, quantity }));
}

// ---- Histórico ------------------------------------------------------------------------

const MOVEMENT_LABELS: Record<string, string> = {
  "reserve/reserved": "Reserva na triagem",
  "reserve/separated": "Separação",
  "out/delivered": "Entrega",
  "return/returned": "Devolução ao saldo (estorno)",
  "release/cancelled": "Reserva liberada (cancelamento)",
  "transfer/dispatched": "Envio da transferência",
  "transfer/received": "Recebimento da transferência",
  "in/received": "Entrada de peças recebidas",
  "adjust/entry": "Ajuste de inventário",
};
export function movementLabel(movement: Pick<StockMovementEntry, "kind" | "stage">): string {
  return MOVEMENT_LABELS[`${movement.kind}/${movement.stage}`] ?? `${movement.kind} / ${movement.stage}`;
}
export function formatDelta(delta: number): string {
  return delta > 0 ? `+${delta}` : String(delta);
}

// ---- Anexos das movimentações ---------------------------------------------------------

/** Anexos de movimentação de estoque: imagem ou PDF, até 10 MB, no máximo 4 por movimentação. */
export const STOCK_FILE_MAX_COUNT = 4;
export const STOCK_FILE_MAX_BYTES = 10 * 1024 * 1024;
export const STOCK_FILE_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export const STOCK_FILE_ACCEPT = STOCK_FILE_TYPES.join(",");

export interface StockFileLike {
  type: string;
  size: number;
}

/** Confere um arquivo antes do envio; `existing` é quantos anexos a movimentação já tem ou já foram escolhidos. */
export function stockMovementFileProblem(file: StockFileLike, existing: number): string | undefined {
  if (existing >= STOCK_FILE_MAX_COUNT) {
    return `Cada movimentação aceita até ${STOCK_FILE_MAX_COUNT} arquivos. Remova um para enviar outro.`;
  }
  if (!(STOCK_FILE_TYPES as readonly string[]).includes(file.type)) {
    return "Envie uma imagem (JPG, PNG ou WebP) ou um PDF.";
  }
  if (file.size <= 0) return "O arquivo está vazio.";
  if (file.size > STOCK_FILE_MAX_BYTES) return "O arquivo passa de 10 MB. Envie um menor.";
  return undefined;
}

export function formatStockFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Monta o pedido de URL assinada para anexos da movimentação (nome limitado a 120 caracteres). */
export function buildStockMovementPresignRequest(
  items: ReadonlyArray<{ file: StockFileLike & { name: string }; sha256: string }>,
): { files: StockMovementPresignFile[] } {
  return {
    files: items.map(({ file, sha256 }) => ({
      content_type: file.type,
      bytes: file.size,
      sha256,
      name: file.name.slice(0, 120),
    })),
  };
}

/** SHA-256 em hexadecimal (Web Crypto). */
export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
