import { requestOpsStrict } from "../ops-api";

/** Cliente do Almoxarifado: solicitações, movimentações, inventário e reposição. */

export type StockRequestKind = "service_order" | "transfer";
export type StockRequestStage = "pending" | "separation" | "conciliation" | "done" | "cancelled";
export type StockItemStatus =
  | "pending" | "unavailable" | "separating" | "dispatched" | "delivered" | "used"
  | "partially_used" | "unused" | "partially_returned" | "returned" | "received";
export type StockPartKind = "new" | "refurbished" | "obsolete" | "scrap";
export type StockApplication = "fleet" | "operational" | "both";

export interface StockBadge { label: string; severity: "attention" | "info" | "warning" | "success" }

export interface StockRequestItem {
  id: string;
  part_id: string;
  sku: string;
  name: string;
  stock_item_id?: string;
  quantity: number;
  qty_reserved: number;
  qty_delivered: number;
  qty_returned: number;
  qty_received: number;
  status: StockItemStatus;
  status_label: string;
}

/** Uma informação do ativo da O.S., escolhida em Configurações > Almoxarifado. */
export interface StockAssetValue { key: string; label: string; value: string }

export interface StockRequest {
  id: string;
  code: string;
  kind: StockRequestKind;
  stage: StockRequestStage;
  unit_id: string;
  unit_name: string;
  dest_unit_id?: string;
  dest_unit_name?: string;
  service_order_id?: string;
  service_order_code?: string;
  vehicle_plate?: string;
  /** Até duas informações do ativo da O.S.; o servidor manda lista vazia quando não há (transferência, por exemplo). */
  asset_info?: StockAssetValue[];
  /** Identificadores das movimentações geradas pela última operação sobre a solicitação. */
  last_movement_ids?: string[];
  notes: string;
  created_by_name: string;
  created_at: string;
  items: StockRequestItem[];
  badges: StockBadge[];
}

export interface StockRequestInput {
  kind: StockRequestKind;
  unit_id?: string;
  dest_unit_id?: string;
  service_order_id?: string;
  notes?: string;
  items: { part_id: string; quantity: number }[];
}

export interface StockItemDetail {
  id: string;
  part_id: string;
  sku: string;
  name: string;
  unit_id: string;
  unit_name: string;
  aisle: string;
  shelf: string;
  bin: string;
  abc_curve: "A" | "B" | "C";
  balance: number;
  reserved: number;
  minimum: number;
  reorder_point: number;
  unit_cost: number;
  qr_code: string;
  label_printed_at?: string;
  client_code: string;
  kind: StockPartKind;
  application: StockApplication;
  brand: string;
  category: string;
  available: number;
  total_value: number;
  deletable: boolean;
  movement_id?: string;
}

export interface NewStockItemInput {
  part_id: string;
  unit_id: string;
  aisle?: string;
  shelf?: string;
  bin?: string;
  minimum?: number;
  reorder_point?: number;
  client_code?: string;
  kind?: StockPartKind;
  application?: StockApplication;
  initial_balance?: number;
}

export interface StockItemPatch {
  aisle?: string;
  shelf?: string;
  bin?: string;
  minimum?: number;
  reorder_point?: number;
  client_code?: string;
  kind?: StockPartKind;
  application?: StockApplication;
  category?: string;
}

export interface StockMovementFile {
  id: string;
  content_type: string;
  bytes: number;
  original_name: string;
  created_at: string;
  download_url?: string;
}

export interface StockMovementPresignFile {
  content_type: string;
  bytes: number;
  sha256: string;
  name: string;
}

export interface StockMovementUploadTarget {
  upload_id: string;
  sha256: string;
  upload_url: string;
  headers: Record<string, string>;
}

export interface StockMovementEntry {
  id: string;
  stock_item_id: string;
  part_name: string;
  sku: string;
  unit_name: string;
  kind: "in" | "out" | "reserve" | "release" | "transfer" | "adjust" | "return";
  stage: string;
  quantity: number;
  delta: number;
  reserved_delta: number;
  balance_after: number | null;
  request_code?: string;
  work_order_code?: string;
  vehicle_plate?: string;
  origin?: string;
  reason?: string;
  actor_name: string;
  occurred_at: string;
  files?: StockMovementFile[];
}

export interface StockLookups {
  units: { id: string; name: string }[];
  parts: { id: string; sku: string; name: string; brand: string }[];
  service_orders: { id: string; code: string; title: string; vehicle_plate: string; unit_id: string }[];
}

export interface AbcChange {
  part_id: string;
  sku: string;
  name: string;
  moved_value: number;
  from: "A" | "B" | "C";
  to: "A" | "B" | "C";
  changed: boolean;
  share_pct: number;
}
export interface AbcResult {
  rule: string;
  applied: boolean;
  counts: Record<"A" | "B" | "C", number>;
  changed: number;
  items: AbcChange[];
}

export interface ReplenishmentRow {
  stock_item_id: string;
  part_id: string;
  sku: string;
  client_code: string;
  location: string;
  name: string;
  curve: "A" | "B" | "C";
  minimum: number;
  balance: number;
  suggestion: number;
  unit_cost: number;
}

/** Aquisição criada pela reposição (só o que a tela usa). */
export interface ReplenishmentAcquisition { id: string; code: string; items: unknown[] }

const json = (method: string, body?: unknown): RequestInit => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

export const stockApi = {
  kanban: () => requestOpsStrict<{ requests: StockRequest[] }>("/ops/stock/kanban"),
  lookups: () => requestOpsStrict<StockLookups>("/ops/stock/lookups"),
  createRequest: (input: StockRequestInput) => requestOpsStrict<StockRequest>("/ops/stock/requests", json("POST", input)),
  triage: (id: string, itemIds?: string[]) => requestOpsStrict<StockRequest>(`/ops/stock/requests/${id}/triage`, json("POST", itemIds ? { item_ids: itemIds } : {})),
  separate: (id: string, itemIds: string[]) => requestOpsStrict<StockRequest>(`/ops/stock/requests/${id}/separate`, json("POST", { item_ids: itemIds })),
  deliver: (id: string, itemIds: string[]) => requestOpsStrict<StockRequest>(`/ops/stock/requests/${id}/deliver`, json("POST", { item_ids: itemIds })),
  send: (id: string, itemIds: string[]) => requestOpsStrict<StockRequest>(`/ops/stock/requests/${id}/send`, json("POST", { item_ids: itemIds })),
  receive: (id: string, itemIds: string[]) => requestOpsStrict<StockRequest>(`/ops/stock/requests/${id}/receive`, json("POST", { item_ids: itemIds })),
  reconcile: (id: string, items: { item_id: string; returned_qty: number }[]) => requestOpsStrict<StockRequest>(`/ops/stock/requests/${id}/reconcile`, json("POST", { items })),
  cancel: (id: string) => requestOpsStrict<StockRequest>(`/ops/stock/requests/${id}/cancel`, json("POST", {})),
  movements: (filter: { itemId?: string; requestId?: string; limit?: number } = {}) => {
    const q = new URLSearchParams();
    if (filter.itemId) q.set("item_id", filter.itemId);
    if (filter.requestId) q.set("request_id", filter.requestId);
    if (filter.limit) q.set("limit", String(filter.limit));
    const qs = q.toString();
    return requestOpsStrict<{ movements: StockMovementEntry[] }>(`/ops/stock/movements${qs ? `?${qs}` : ""}`);
  },
  inventory: () => requestOpsStrict<{ items: StockItemDetail[] }>("/ops/stock/inventory"),
  createItem: (input: NewStockItemInput) => requestOpsStrict<StockItemDetail>("/ops/stock/items", json("POST", input)),
  updateItem: (id: string, patch: StockItemPatch) => requestOpsStrict<StockItemDetail>(`/ops/stock/items/${id}`, json("PATCH", patch)),
  deleteItem: (id: string) => requestOpsStrict<{ deleted: boolean }>(`/ops/stock/items/${id}`, json("DELETE")),
  bulkLocation: (itemIds: string[], location: { aisle: string; shelf: string; bin: string }) =>
    requestOpsStrict<{ updated: number }>("/ops/stock/items/bulk-location", json("POST", { item_ids: itemIds, ...location })),
  bulkCategory: (itemIds: string[], category: string) =>
    requestOpsStrict<{ updated: number }>("/ops/stock/items/bulk-category", json("POST", { item_ids: itemIds, category })),
  manualEntry: (input: { unit_id: string; part_id: string; quantity: number; reason: string }) =>
    requestOpsStrict<{ id: string; movement_id?: string }>("/ops/stock/entries", json("POST", input)),
  listMovementFiles: (movementId: string) =>
    requestOpsStrict<{ files: StockMovementFile[] }>(`/ops/stock/movements/${encodeURIComponent(movementId)}/files`),
  presignMovementFiles: (movementId: string, body: { files: StockMovementPresignFile[] }) =>
    requestOpsStrict<{ files: StockMovementUploadTarget[] }>(
      `/ops/stock/movements/${encodeURIComponent(movementId)}/files/presign`,
      json("POST", body),
    ),
  confirmMovementFiles: (movementId: string, uploadIds: string[]) =>
    requestOpsStrict<{ files: StockMovementFile[] }>(
      `/ops/stock/movements/${encodeURIComponent(movementId)}/files/confirm`,
      json("POST", { upload_ids: uploadIds }),
    ),
  removeMovementFile: (movementId: string, fileId: string) =>
    requestOpsStrict<{ ok: boolean }>(
      `/ops/stock/movements/${encodeURIComponent(movementId)}/files/${encodeURIComponent(fileId)}`,
      json("DELETE"),
    ),
  classify: (apply: boolean) => requestOpsStrict<AbcResult>("/ops/stock/classify", json("POST", { apply })),
  replenishmentSuggestions: (unitId: string) =>
    requestOpsStrict<{ rule: string; items: ReplenishmentRow[] }>(`/ops/stock/replenishment/suggestions?unit_id=${encodeURIComponent(unitId)}`),
  confirmReplenishment: (unitId: string, items: { part_id: string; quantity: number }[]) =>
    requestOpsStrict<ReplenishmentAcquisition>("/ops/stock/replenishment/confirm", json("POST", { unit_id: unitId, items })),
};
