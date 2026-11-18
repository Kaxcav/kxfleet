import { requestOpsStrict } from "../ops-api";

/** Cliente de Financeiro: pendentes de conciliação, conciliação em lote e faturas das O.S. de oficina externa. */

export type NfStatus = "attached" | "pending" | "none";
export type BillStatus = "awaiting_payment" | "paid" | "cancelled";
/** Filtro da aba Faturas: Todos | Pagas | Canceladas. */
export type BillFilter = "all" | "paid" | "cancelled";
export type NfKind = "parts" | "services";

export interface PendingOrder {
  service_order_id: string;
  code: string;
  title: string;
  plate: string;
  model: string;
  opened_at: string;
  finalized_at?: string;
  workshop_id: string;
  workshop_name: string;
  /** "Valor": aprovado na regulação. */
  approved_total: number;
  parts_total: number;
  services_total: number;
  /** "Valor oficina": aprovado e executado; é o que a fatura cobra. */
  workshop_total: number;
  nf_status: NfStatus;
  nf_status_label: string;
  conciliate_later: boolean;
}

export interface PendingTotals { services: number; parts: number; total: number; orders: number }
export interface PendingWorkshop { workshop_id: string; workshop_name: string; totals: PendingTotals; items: PendingOrder[] }
export interface PendingResult { workshops: PendingWorkshop[]; totals: PendingTotals }

export interface ConciliatedOrder {
  service_order_id: string;
  code: string;
  plate: string;
  model: string;
  workshop_id: string;
  workshop_name: string;
  bill_id: string;
  bill_number: number;
  bill_status: BillStatus;
  bill_status_label: string;
  workshop_total: number;
  conciliated_at: string;
}

export interface BillDivergenceLine { category: NfKind; label: string; approved: number; nf_amount: number | null; difference: number | null }
export interface BillDivergence { state: "matches" | "diverges" | "unknown"; label: string; difference: number; lines: BillDivergenceLine[] }

export interface BillRow {
  id: string;
  number: number;
  number_label: string;
  order_number?: string;
  workshop_id: string;
  workshop_name: string;
  order_codes: string[];
  orders_count: number;
  workshop_total: number;
  status: BillStatus;
  status_label: string;
  updated_at: string;
  divergence?: BillDivergence;
}

export interface BillOrder {
  service_order_id: string;
  code: string;
  plate: string;
  model: string;
  approved_total: number;
  parts_total: number;
  services_total: number;
  workshop_total: number;
  released: boolean;
}

export interface FinanceFile {
  id: string;
  purpose: "nf_parts" | "nf_services";
  origin: "lot" | "os";
  os_code?: string;
  content_type: string;
  bytes: number;
  original_name?: string;
  created_at: string;
  download_url?: string;
}

export interface BillEvent { kind: "created" | "paid" | "cancelled"; actor: string; via: "client" | "workshop"; detail?: string; at: string }

export interface BillDetail {
  id: string;
  number: number;
  number_label: string;
  order_number?: string;
  status: BillStatus;
  status_label: string;
  source: "client" | "workshop";
  workshop_id: string;
  workshop_name: string;
  orders: BillOrder[];
  orders_count: number;
  parts_total: number;
  services_total: number;
  workshop_total: number;
  approved_total: number;
  nf: { parts_amount: number | null; services_amount: number | null };
  divergence?: BillDivergence;
  files: FinanceFile[];
  created_at: string;
  created_by?: string;
  paid_at?: string;
  paid_by?: string;
  cancelled_at?: string;
  cancelled_by?: string;
  cancel_reason?: string;
  updated_at: string;
  history?: BillEvent[];
}

export interface PresignedFile { upload_id: string; sha256: string; upload_url: string; headers: Record<string, string>; expires_at: string }

export interface ConciliateNf { type: NfKind; file_ids: string[]; amount?: number }
export interface ConciliateInput {
  client_id: string;
  service_order_ids: string[];
  order_number?: string;
  nfs: ConciliateNf[];
}
export interface ConciliateResult { message: string; number: number; total: number; replay: boolean; bill: BillDetail }

function query(params: Record<string, string | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) search.set(key, value);
  const text = search.toString();
  return text ? `?${text}` : "";
}

export const financeApi = {
  pending: (workshopId?: string, search?: string) =>
    requestOpsStrict<PendingResult>(`/ops/financial/conciliation/pending${query({ workshop_id: workshopId, q: search?.trim() })}`),
  conciliated: (workshopId?: string) =>
    requestOpsStrict<{ items: ConciliatedOrder[] }>(`/ops/financial/conciliation/conciliated${query({ workshop_id: workshopId })}`),
  presign: (serviceCenterId: string, files: { purpose: "nf_parts" | "nf_services"; content_type: string; bytes: number; sha256: string; name: string }[]) =>
    requestOpsStrict<{ files: PresignedFile[] }>("/ops/financial/conciliation/uploads/presign", {
      method: "POST", body: JSON.stringify({ service_center_id: serviceCenterId, files }),
    }),
  conciliate: (input: ConciliateInput) =>
    requestOpsStrict<ConciliateResult>("/ops/financial/conciliation", { method: "POST", body: JSON.stringify(input) }),
  bills: (filter: BillFilter, workshopId?: string) =>
    requestOpsStrict<{ items: BillRow[] }>(`/ops/financial/bills${query({ status: filter === "all" ? undefined : filter, workshop_id: workshopId })}`),
  bill: (id: string) => requestOpsStrict<BillDetail>(`/ops/financial/bills/${id}`),
  pay: (id: string) => requestOpsStrict<BillDetail>(`/ops/financial/bills/${id}/pay`, { method: "POST", body: "{}" }),
  cancel: (id: string, reason: string) =>
    requestOpsStrict<BillDetail>(`/ops/financial/bills/${id}/cancel`, { method: "POST", body: JSON.stringify({ reason }) }),
};
