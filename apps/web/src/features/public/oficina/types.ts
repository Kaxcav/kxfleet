// Tipos da página pública da oficina (`/v1/public/ext/os_external/{token}/...`).
// Formato conferido contra docs/frentes/relatorios/oficina-servidor.md, seção 4.

export type Phase = "diagnostic" | "regulation" | "execution" | "completed";
export type Outcome = "compliant" | "non_compliant" | "not_performed";
export type BannerKind = "requote_all" | "requote_items" | "awaiting_regulation" | "complementary_pending" | "completed";
export type FilePurpose = "evidence" | "quote" | "execution" | "nf_parts" | "nf_services" | "boleto" | "signature";
/** Arquivo já enviado, guardado no rascunho local até a oficina concluir a etapa. */
export interface StoredFile { id: string; scope: string; purpose: FilePurpose; name: string; contentType: string; bytes: number; uploadId: string }

export interface PublicFile {
  id: string;
  purpose: string;
  content_type: string;
  bytes: number;
  original_name: string;
  created_at: string;
  download_url: string;
}

export interface PublicItem {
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
  decision: "pending" | "accepted" | "refused";
  complementary: boolean;
  flagged: boolean;
  executed: boolean;
  executed_at?: string;
  not_executed?: boolean;
  not_executed_reason?: string;
  execution_evidence?: PublicFile | null;
}

export interface PublicAppointment {
  id: string;
  name: string;
  description: string;
  category: string;
  critical: boolean;
  complementary: boolean;
  status: string;
  outcome: Outcome | null;
  evidence: PublicFile[];
  items: PublicItem[];
}

export interface Banner { kind: BannerKind; title: string; text?: string; message?: string }

export interface ExecutionSummary {
  approved_items: number;
  executed_items: number;
  not_executed_items?: number;
  pending_items?: number;
  nf_parts_required: boolean;
  nf_services_required: boolean;
}

export interface Limits {
  appointments: number;
  items_per_kind: number;
  evidence_per_appointment: number;
  files: number;
  files_per_presign: number;
  chat_text: number;
  description: number;
  brand: number;
  name: number;
  max_unit_price_cents: number;
  max_quantity: number;
}

export interface ChatMessage { id: string; from: "workshop" | "team"; text: string; created_at: string }

/** Corpo do rascunho / envio do diagnóstico (mesmo formato; o rascunho aceita campos incompletos). */
export interface DiagnosticBody {
  client_id?: string;
  discount_percent: number;
  payment_term_days: number;
  external_quote_upload_id: string;
  appointments: {
    appointment_id: string;
    outcome: Outcome | "";
    evidence_upload_ids: string[];
    parts: { description: string; brand: string; quantity: number; unit_price: number; no_charge: boolean }[];
    services: { description: string; unit_price: number; no_charge: boolean }[];
  }[];
}

export interface PublicState {
  order: {
    code: string; title: string; vehicle_plate: string; vehicle_model: string; unit_name: string;
    tenant_name: string; tenant_cnpj: string; opened_at: string;
  };
  link_expires_at: string;
  phase: Phase;
  phase_label: string;
  awaiting_conciliation: boolean;
  banner: Banner | null;
  appointments: PublicAppointment[];
  quote: { version: number; discount_percent: number; payment_term_days: number; external_quote: PublicFile | null; gross_total: number; net_total: number } | null;
  draft: DiagnosticBody | null;
  execution: ExecutionSummary | null;
  finalization: { finalized_at: string; conciliate_now: boolean; title: string; text: string } | null;
  chat: ChatMessage[];
  limits: Limits;
}

export interface Presigned { upload_id: string; sha256: string; upload_url: string; headers: Record<string, string>; expires_at: string }

export interface SubmitResult { accepted: boolean; replay: boolean; version?: number; phase: Phase; phase_label: string; awaiting_conciliation: boolean; submitted_at: string }

export interface ComplementaryBody {
  client_id: string;
  discount_percent: number;
  payment_term_days: number;
  external_quote_upload_id: string;
  appointments: {
    name: string; description: string; category: string; evidence_upload_ids: string[];
    parts: DiagnosticBody["appointments"][number]["parts"];
    services: DiagnosticBody["appointments"][number]["services"];
  }[];
}

export interface FinalizeBody {
  client_id: string;
  signer_name: string;
  signature_upload_id: string;
  nf_parts_upload_ids: string[];
  nf_services_upload_ids: string[];
  boleto_upload_ids: string[];
  conciliate_later: boolean;
  confirm_incomplete: boolean;
}
