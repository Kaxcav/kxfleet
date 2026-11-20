import { requestOpsStrict } from "../ops-api";

/** Cliente da Aquisição de Peças (cotações): quadro, detalhe, mapa de cotação, aprovação e pedidos. Todo total vem do servidor. */

export type AcqPhase = "1_regulation" | "2_quoting" | "3_technical_approval" | "4_commercial_approval" | "5_purchase_orders" | "6_completed";
export type AcqOrigin = "os" | "replenishment" | "later";
export type AcqPriority = "normal" | "urgent" | "critical_aog";
export type AcqChannel = "supplier" | "internal" | "approver";
export type ReceiptStatus = "pending" | "received" | "not_received";

export interface AcqPhaseInfo { key: string; label: string }

export interface AcqCard {
  id: string;
  code: string;
  title: string;
  vehicle_id: string;
  vehicle_plate: string;
  vehicle_fleet: string;
  vehicle_model: string;
  unit_id: string;
  unit_name: string;
  origin: AcqOrigin;
  service_order_id: string;
  origin_code: string;
  priority: AcqPriority;
  phase: AcqPhase;
  phase_label: string;
  owner_id: string;
  owner_name: string;
  items_count: number;
  parts_quantity: number;
  suppliers: number;
  responded: number;
  canceled: boolean;
  created_at: string;
  completed_at: string;
}

export interface AcqBoard { items: AcqCard[]; phases: AcqPhaseInfo[] }

export interface AcqItem { id: string; part_id: string; sku: string; name: string; quantity: number; reference_price: number }

export interface AcqSupplierTerms {
  supplier_name: string;
  freight: number;
  discount: number;
  payment_term_code: string;
  payment_term_text: string;
  payment_days: number;
}

export interface AcqSupplier { name: string; invited: boolean; quoted: boolean; terms: AcqSupplierTerms }

export interface AcqMapCell {
  supplier_name: string;
  quoted: boolean;
  available: boolean;
  unavailable: boolean;
  in_stock?: boolean;
  unit_price: number;
  line_total: number;
  lead_days: number;
  brand: string;
  best_price: boolean;
  fastest: boolean;
  selected: boolean;
}

export interface AcqMapRow {
  item_id: string;
  quantity: number;
  reference_price: number;
  selected_supplier: string;
  selected_brand: string;
  cells: AcqMapCell[];
}

export interface AcqSupplierSummary {
  supplier_name: string;
  items: number;
  subtotal: number;
  freight: number;
  discount: number;
  total: number;
  lead_days: number;
  payment_term_code: string;
  payment_term_text: string;
  payment_days: number;
}

export interface AcqSummary {
  total_items: number;
  selected_items: number;
  subtotal: number;
  freight: number;
  discount: number;
  total: number;
  saved: number | null;
  suppliers: AcqSupplierSummary[];
}

export interface AcqApprovalRecord {
  id: string;
  phase: string;
  phase_label: string;
  decision: "approved" | "refused";
  user_name: string;
  level: number;
  amount: number;
  reason: string;
  voided: boolean;
  created_at: string;
}

export interface AcqApprovalState {
  in_approval: boolean;
  mode: "single" | "levels" | "";
  phase: string;
  level: number;
  amount: number;
  approvers: { name: string; email: string }[];
  can_approve: boolean;
  reason: string;
}

export interface AcqOrderItem {
  id: string;
  item_id: string;
  part_id: string;
  sku: string;
  name: string;
  brand: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  status: ReceiptStatus;
  received_qty: number;
  stocked_qty: number;
  no_stock_entry: boolean;
}

export interface AcqOrder {
  id: string;
  code: string;
  supplier_name: string;
  subtotal: number;
  freight: number;
  discount: number;
  total: number;
  payment_term_code: string;
  payment_term_text: string;
  payment_days: number;
  expected_delivery: string;
  nf_number: string;
  nf_key: string;
  status: "open" | "completed";
  completed_at: string;
  pending_items: number;
  items: AcqOrderItem[];
}

export interface AcqChat { id: string; channel: AcqChannel; author: string; message: string; created_at: string }

export interface AcqDetail extends Omit<AcqCard, "suppliers"> {
  items: AcqItem[];
  suppliers: AcqSupplier[];
  map: AcqMapRow[];
  summary: AcqSummary;
  approvals: AcqApprovalRecord[];
  approval: AcqApprovalState;
  orders: AcqOrder[];
  chats: AcqChat[];
  cancel: { by: string; reason: string; at: string } | null;
}

export interface AcqInvite { id: string; supplier_name: string; distributor_id: string; token: string; revoked: boolean; created_at: string }
export type PortalLinkStatus = "active" | "expired" | "revoked";
export interface PortalLinkView { status: PortalLinkStatus; token_last4: string; expires_at?: string; revoked_at?: string }
export interface IssuedPortalLink { link: PortalLinkView; token: string; path: string; url?: string }
export interface AcqResponsible { user_id: string; name: string; email: string }
export interface AcqOpenOrder { id: string; code: string; title: string; vehicle_id: string; vehicle_plate: string; step: string }
export interface AcqPaymentTerm { id: string; code: string; description: string }

export interface AcqRequestItem { part_id?: string; sku?: string; name?: string; quantity: number; reference_price?: number }
export interface AcqRequestInput {
  origin: AcqOrigin;
  title?: string;
  service_order_id?: string;
  vehicle_id?: string;
  unit_id?: string;
  priority?: AcqPriority;
  items: AcqRequestItem[];
}

export interface AcqQuoteInput { item_id: string; supplier_name: string; unit_price: number; lead_days: number; brand_offered: string; in_stock: boolean }
export interface AcqTermsInput { supplier_name: string; freight: number; discount: number; payment_term_code: string; payment_days: number }
export interface AcqReceiveItem { item_id: string; status: ReceiptStatus; received_qty?: number }

const json = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });
const base = (id: string) => `/ops/acquisitions/${encodeURIComponent(id)}`;
const orderBase = (id: string, orderId: string) => `${base(id)}/orders/${encodeURIComponent(orderId)}`;

export interface BoardQuery {
  q?: string;
  owner?: string;
  origin?: string;
  priority?: string;
  unit_id?: string;
  phase?: string;
  show_canceled?: boolean;
  order?: string;
}

export function boardQueryString(query: BoardQuery): string {
  const params = new URLSearchParams();
  const set = (key: string, value: string | undefined) => { if (value) params.set(key, value); };
  set("q", query.q?.trim());
  set("owner", query.owner);
  set("origin", query.origin);
  set("priority", query.priority);
  set("unit_id", query.unit_id);
  set("phase", query.phase);
  if (query.show_canceled) params.set("show_canceled", "1");
  set("order", query.order);
  const text = params.toString();
  return text ? `?${text}` : "";
}

export const acquisitionApi = {
  board: (query: BoardQuery) => requestOpsStrict<AcqBoard>(`/ops/acquisitions/board${boardQueryString(query)}`),
  detail: (id: string) => requestOpsStrict<AcqDetail>(base(id)),
  responsibles: () => requestOpsStrict<{ items: AcqResponsible[] }>("/ops/acquisitions/responsibles"),
  openServiceOrders: (query: { vehicle_id?: string; q?: string } = {}) => {
    const params = new URLSearchParams();
    if (query.vehicle_id) params.set("vehicle_id", query.vehicle_id);
    if (query.q) params.set("q", query.q);
    const text = params.toString();
    return requestOpsStrict<{ items: AcqOpenOrder[] }>(`/ops/acquisitions/open-service-orders${text ? `?${text}` : ""}`);
  },
  paymentTerms: () => requestOpsStrict<{ items: AcqPaymentTerm[] }>("/ops/setup/payment-terms"),
  create: (input: AcqRequestInput) => requestOpsStrict<AcqDetail>("/ops/acquisitions/requests", json("POST", input)),
  assume: (id: string) => requestOpsStrict<AcqDetail>(`${base(id)}/assume`, json("POST")),
  setOwner: (id: string, userId: string) => requestOpsStrict<AcqDetail>(`${base(id)}/owner`, json("PUT", { user_id: userId })),
  linkServiceOrder: (id: string, serviceOrderId: string) => requestOpsStrict<AcqDetail>(`${base(id)}/link-service-order`, json("POST", { service_order_id: serviceOrderId })),
  select: (id: string, selections: { item_id: string; supplier_name: string }[]) => requestOpsStrict<AcqDetail>(`${base(id)}/selection`, json("PUT", { selections })),
  clearSelection: (id: string) => requestOpsStrict<AcqDetail>(`${base(id)}/selection/clear`, json("POST")),
  setTerms: (id: string, input: AcqTermsInput) => requestOpsStrict<AcqDetail>(`${base(id)}/supplier-terms`, json("PUT", input)),
  approve: (id: string) => requestOpsStrict<AcqDetail>(`${base(id)}/approve`, json("POST")),
  refuse: (id: string, reason: string) => requestOpsStrict<AcqDetail>(`${base(id)}/refuse`, json("POST", { reason })),
  cancel: (id: string, reason: string) => requestOpsStrict<AcqDetail>(`${base(id)}/cancel`, json("POST", { reason })),
  receive: (id: string, orderId: string, items: AcqReceiveItem[]) => requestOpsStrict<AcqDetail>(`${orderBase(id, orderId)}/receive`, json("POST", { items })),
  receivePending: (id: string, orderId: string) => requestOpsStrict<AcqDetail>(`${orderBase(id, orderId)}/receive-pending`, json("POST")),
  saveInvoice: (id: string, orderId: string, nfNumber: string, nfKey: string) => requestOpsStrict<AcqDetail>(`${orderBase(id, orderId)}/invoice`, json("PUT", { nf_number: nfNumber, nf_key: nfKey })),
  completeOrder: (id: string, orderId: string) => requestOpsStrict<AcqDetail>(`${orderBase(id, orderId)}/complete`, json("POST")),
  /** Só serve para "Enviar para cotação" e "Enviar para aprovação"; o corpo devolvido é do formato antigo e deve ser ignorado. */
  movePhase: (id: string, phase: AcqPhase) => requestOpsStrict<unknown>(`${base(id)}/phase`, json("POST", { phase })),
  invites: (id: string) => requestOpsStrict<{ items: AcqInvite[] }>(`${base(id)}/invites`),
  createInvite: (id: string, supplierName: string) => requestOpsStrict<AcqInvite>(`${base(id)}/invites`, json("POST", { supplier_name: supplierName })),
  /** Situação do link de cotação do convite (ativo, vencido ou cancelado, com o final do código e a validade). Nunca traz o link inteiro. */
  inviteLink: (inviteId: string) => requestOpsStrict<PortalLinkView>(`/ops/acquisition-invites/${encodeURIComponent(inviteId)}/link`),
  /** Gera outro link para o convite; o anterior deixa de abrir. É a única resposta, além da criação, que traz o link inteiro. */
  reissueInviteLink: (inviteId: string) => requestOpsStrict<IssuedPortalLink>(`/ops/acquisition-invites/${encodeURIComponent(inviteId)}/reissue-link`, json("POST")),
  revokeInvite: (inviteId: string) => requestOpsStrict<unknown>(`/ops/acquisition-invites/${encodeURIComponent(inviteId)}/revoke`, json("POST")),
  /** Situação do link de aprovação de orçamento (ativo, vencido ou cancelado, com o final do código). */
  budgetLink: (budgetId: string) => requestOpsStrict<PortalLinkView>(`/ops/budgets/${encodeURIComponent(budgetId)}/link`),
  /** Gera outro link de aprovação para o orçamento; o anterior deixa de abrir. */
  reissueBudgetLink: (budgetId: string) => requestOpsStrict<IssuedPortalLink>(`/ops/budgets/${encodeURIComponent(budgetId)}/reissue-link`, json("POST")),
  submitQuote: (id: string, input: AcqQuoteInput) => requestOpsStrict<unknown>(`${base(id)}/quotes`, json("POST", input)),
  addItem: (id: string, input: { name: string; sku: string; quantity: number; reference_price: number }) => requestOpsStrict<unknown>(`${base(id)}/items`, json("POST", input)),
  addChat: (id: string, channel: AcqChannel, author: string, message: string) => requestOpsStrict<unknown>(`${base(id)}/chats`, json("POST", { channel, author, message })),
};
