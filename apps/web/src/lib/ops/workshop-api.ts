/**
 * Cliente interno do fluxo da oficina externa (`/v1/ops/service-orders/{id}/...` e `/service-centers/{id}`).
 * Formato conferido contra docs/frentes/relatorios/oficina-servidor.md, seções 3.1 a 3.6.
 * Ler: consulta, gestor e administrador. Gravar: gestor e administrador.
 */
import { OpsHttpError, requestOpsStrict } from "../ops-api";

export type WorkshopPhase = "" | "diagnostic" | "regulation" | "execution" | "completed";
export type LinkStatus = "active" | "expired" | "cancelled";
export type ItemDecision = "pending" | "accepted" | "refused" | "requote";
export type AppointmentOutcome = "compliant" | "non_compliant" | "not_performed" | null;

export interface WorkshopFile {
  id: string;
  purpose: string;
  content_type: string;
  bytes: number;
  original_name: string;
  created_at: string;
  download_url: string;
}

export interface WorkshopLinkInfo {
  id: string;
  status: LinkStatus;
  token_last4: string;
  workshop_id: string;
  workshop_name: string;
  recipient_emails: string[];
  expires_at: string;
  created_at: string;
  sent_at?: string;
  first_opened_at?: string;
  answered_at?: string;
  cancelled_at?: string;
}

export interface WorkshopLinkRow {
  link_id: string;
  workshop_name: string;
  status: LinkStatus;
  status_label: string;
  token_last4: string;
  created_at: string;
  sent_at?: string;
  answered_at?: string;
}

/** `GET /service-orders/{id}/workshop-link`: situação do envio (nunca traz o token). */
export interface WorkshopLinkState {
  service_order_id: string;
  workshop_id: string;
  workshop_name: string;
  phase: WorkshopPhase;
  phase_label: string;
  headline: string;
  subline: string;
  current: WorkshopLinkInfo | null;
  rows: WorkshopLinkRow[];
}

export interface WorkshopLinkInput {
  service_center_id?: string;
  emails?: string[];
  expires_in_days?: number;
  send_email?: boolean;
}

/** Resposta de gerar/reenviar: o `token`/`url` só existem aqui. */
export interface WorkshopLinkIssued {
  link: WorkshopLinkInfo;
  token: string;
  path: string;
  url: string;
  email: { requested: boolean; sent_to?: string[]; skipped_reason?: string };
}

export interface WorkshopItem {
  id: string;
  appointment_id: string;
  version: number;
  kind: "part" | "service";
  description: string;
  brand?: string;
  quantity: number;
  unit_price: number;
  no_charge: boolean;
  total: number;
  net_total: number;
  decision: ItemDecision;
  decision_reason?: string;
  complementary: boolean;
  flagged: boolean;
  executed: boolean;
  executed_at?: string;
  execution_evidence?: WorkshopFile | null;
}

export interface WorkshopAppointment {
  id: string;
  name: string;
  description: string;
  category: string;
  critical: boolean;
  complementary: boolean;
  status: string;
  outcome: AppointmentOutcome;
  evidence: WorkshopFile[];
  items: WorkshopItem[];
}

export interface WorkshopVersion {
  version: number;
  kind: "diagnostic" | "requote" | "complementary";
  submitted_at: string;
  discount_percent: number;
  payment_term_days: number;
  external_quote: WorkshopFile | null;
  items_count: number;
  gross_total: number;
  net_total: number;
  items: WorkshopItem[];
}

export interface WorkshopChatMessage {
  id: string;
  sender: string;
  role: "Equipe" | "Oficina" | string;
  text: string;
  from_workshop: boolean;
  visible_to_workshop: boolean;
  created_at: string;
}

export interface WorkshopFinalization {
  finalized_at: string;
  signer_name: string;
  conciliate_now: boolean;
  nf_parts: WorkshopFile[];
  nf_services: WorkshopFile[];
  boletos: WorkshopFile[];
  signature: WorkshopFile | null;
}

export interface WorkshopFeedback { stars: number; comment?: string; created_at: string }

export interface QuoteRequest { scope: "all" | "items"; message: string; requested_at: string }

/** `GET /service-orders/{id}/workshop` (também é a resposta das ações de regulação). */
export interface WorkshopView {
  service_order_id: string;
  code: string;
  step: string;
  workshop_id: string;
  workshop_name: string;
  has_flow: boolean;
  phase: WorkshopPhase;
  phase_label: string;
  awaiting_conciliation: boolean;
  regulation_is_complementary: boolean;
  quote_request: QuoteRequest | null;
  link: WorkshopLinkState;
  appointments: WorkshopAppointment[];
  versions: WorkshopVersion[];
  totals: { proposed: number; accepted: number; refused: number; pending: number };
  pending_decisions: number;
  files: WorkshopFile[];
  finalization: WorkshopFinalization | null;
  chat: WorkshopChatMessage[];
  feedback: WorkshopFeedback | null;
}

export interface WorkshopCenter {
  id: string;
  name: string;
  cnpj: string;
  city: string;
  state: string;
  phone: string;
  whatsapp: string;
  contact_emails: string[];
  segments: string[];
  homologated: boolean;
  rating: number;
  rating_count: number;
}

const send = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });
const base = (orderId: string) => `/ops/service-orders/${orderId}`;

export const workshopApi = {
  linkState: (orderId: string) => requestOpsStrict<WorkshopLinkState>(`${base(orderId)}/workshop-link`),
  issueLink: (orderId: string, input: WorkshopLinkInput) => requestOpsStrict<WorkshopLinkIssued>(`${base(orderId)}/workshop-link`, send("POST", input)),
  resendLink: (orderId: string, input: WorkshopLinkInput) => requestOpsStrict<WorkshopLinkIssued>(`${base(orderId)}/workshop-link/resend`, send("POST", input)),
  cancelLink: (orderId: string) => requestOpsStrict<WorkshopLinkState>(`${base(orderId)}/workshop-link/cancel`, send("POST")),

  view: (orderId: string) => requestOpsStrict<WorkshopView>(`${base(orderId)}/workshop`),
  decideItem: (orderId: string, itemId: string, decision: "accepted" | "refused" | "pending") =>
    requestOpsStrict<WorkshopView>(`${base(orderId)}/regulation/items/${itemId}`, send("PUT", { decision })),
  acceptAll: (orderId: string) => requestOpsStrict<WorkshopView>(`${base(orderId)}/regulation/accept-all`, send("POST")),
  confirmRegulation: (orderId: string) => requestOpsStrict<WorkshopView>(`${base(orderId)}/regulation/confirm`, send("POST")),
  requote: (orderId: string, input: { scope: "all" | "items"; item_ids?: string[]; message: string }) =>
    requestOpsStrict<WorkshopView>(`${base(orderId)}/regulation/requote`, send("POST", input)),

  chat: (orderId: string) => requestOpsStrict<{ messages: WorkshopChatMessage[] }>(`${base(orderId)}/chat`),
  sendChat: (orderId: string, text: string, visibleToWorkshop: boolean) =>
    requestOpsStrict<WorkshopChatMessage>(`${base(orderId)}/chat`, send("POST", { text, visible_to_workshop: visibleToWorkshop })),

  sendFeedback: (orderId: string, stars: number, comment: string) =>
    requestOpsStrict<{ feedback: WorkshopFeedback; workshop_rating: { average: number; count: number } }>(
      `${base(orderId)}/workshop-feedback`, send("POST", { stars, comment: comment || undefined })),

  center: (id: string) => requestOpsStrict<WorkshopCenter>(`/ops/service-centers/${id}`),
  updateCenterContacts: (id: string, input: { contact_emails?: string[]; whatsapp?: string }) =>
    requestOpsStrict<WorkshopCenter>(`/ops/service-centers/${id}`, send("PATCH", input)),
};

/** A ação não vale mais na fase atual da O.S. (409): a tela recarrega a visão. */
export function isWrongPhase(error: unknown): boolean {
  return error instanceof OpsHttpError && error.status === 409;
}
