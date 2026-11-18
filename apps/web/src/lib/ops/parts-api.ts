import { requestOpsStrict, type PartCatalogItem, type PartRequestItem } from "../ops-api";

export type { PartCatalogItem };

export type PartListKind = "cavalo" | "carreta";

export interface PartUsage {
  requests: number;
  stock_items: number;
  acquisition_items: number;
  part_lists: number;
  plan_items: number;
  in_use: boolean;
}

export interface PartListSummary {
  id: string;
  title: string;
  kind: PartListKind;
  items_count: number;
  created_by_name: string;
  updated_by_name: string;
  created_at: string;
  updated_at: string;
}

export interface PartListLine {
  part_id: string;
  sku: string;
  name: string;
  quantity: number;
}

export interface PartListDetail extends Omit<PartListSummary, "items_count"> {
  items: PartListLine[];
}

export interface PartListInput {
  title: string;
  kind: PartListKind;
  items: { part_id: string; quantity: number }[];
}

export interface PartRequestRow extends PartRequestItem {
  approved_by_name: string;
  approved_at: string;
  rejected_by_name: string;
  rejected_at: string;
  rejection_reason: string;
  received_by_name: string;
  received_at: string;
}

export type PartCatalogPatch = Partial<Omit<PartCatalogItem, "id">>;

const enc = encodeURIComponent;

export const partsApi = {
  listCatalog: () => requestOpsStrict<{ catalog: PartCatalogItem[]; requests: PartRequestItem[] }>("/ops/parts"),
  createPart: (body: Partial<PartCatalogItem>) =>
    requestOpsStrict<PartCatalogItem>("/ops/parts-catalog", { method: "POST", body: JSON.stringify(body) }),
  updatePart: (id: string, body: PartCatalogPatch) =>
    requestOpsStrict<PartCatalogItem>(`/ops/parts-catalog/${enc(id)}`, { method: "PATCH", body: JSON.stringify(body) }),
  partUsage: (id: string) => requestOpsStrict<PartUsage>(`/ops/parts-catalog/${enc(id)}/usage`),
  deletePart: (id: string) =>
    requestOpsStrict<{ deleted: boolean }>(`/ops/parts-catalog/${enc(id)}`, { method: "DELETE" }),

  listLists: () => requestOpsStrict<{ items: PartListSummary[] }>("/ops/part-lists"),
  getList: (id: string) => requestOpsStrict<PartListDetail>(`/ops/part-lists/${enc(id)}`),
  createList: (body: PartListInput) =>
    requestOpsStrict<PartListDetail>("/ops/part-lists", { method: "POST", body: JSON.stringify(body) }),
  updateList: (id: string, body: Partial<PartListInput>) =>
    requestOpsStrict<PartListDetail>(`/ops/part-lists/${enc(id)}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteList: (id: string) =>
    requestOpsStrict<{ deleted: boolean }>(`/ops/part-lists/${enc(id)}`, { method: "DELETE" }),

  listRequests: () => requestOpsStrict<{ items: PartRequestRow[] }>("/ops/parts-catalog/requests"),
  createRequest: (body: { part_id: string; vehicle_id: string; vehicle_plate: string; unit_id?: string; quantity: number }) =>
    requestOpsStrict<PartRequestItem>("/ops/parts/requests", { method: "POST", body: JSON.stringify(body) }),
  approveRequest: (id: string) =>
    requestOpsStrict<PartRequestRow>(`/ops/parts/requests/${enc(id)}/approve`, { method: "POST" }),
  rejectRequest: (id: string, reason: string) =>
    requestOpsStrict<PartRequestRow>(`/ops/parts/requests/${enc(id)}/reject`, { method: "POST", body: JSON.stringify({ reason }) }),
  receiveRequest: (id: string) =>
    requestOpsStrict<PartRequestRow>(`/ops/parts/requests/${enc(id)}/receive`, { method: "POST" }),
};
