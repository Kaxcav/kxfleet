import type { components } from "contracts/gen/ts/types";

// Tipos da tela pública de preenchimento por link. O schema do formulário é o MESMO do aplicativo
// (contrato do OpenAPI); as respostas da API pública (fora do OpenAPI) são tipadas à mão aqui,
// seguindo docs/frentes/API-formulario-por-link.md.

type Schemas = components["schemas"];

export type FormSchema = Schemas["TemplateSchema"];
export type FormSection = Schemas["TemplateSectionDef"];
export type FormItem = Schemas["TemplateItemDef"];
export type FormOption = Schemas["TemplateOptionDef"];
export type HeaderField = Schemas["TemplateHeaderFieldDef"];
export type FormItemConfig = Schemas["TemplateItemConfig"];

export type AnswerCode = "ok" | "nok" | "na";

/** Resposta em edição de uma questão (a chave é o código do item). */
export interface DraftAnswer {
  answer: AnswerCode;
  valueNumber: number | null;
  valueText: string | null;
  valueOptions?: string[];
  valueJson?: Record<string, unknown>;
  /** Texto como foi digitado (máscara de moeda, vírgula decimal) para não perder a digitação. */
  numberInput?: string;
  numberInvalid?: boolean;
}

export type DraftAnswers = Readonly<Record<string, DraftAnswer>>;

export type FileStatus = "hashing" | "uploading" | "done" | "error";

/** Arquivo anexado (foto, vídeo, anexo ou assinatura). `itemCode` nulo = assinatura final do formulário. */
export interface FillFile {
  id: string;
  itemCode: string | null;
  name: string;
  contentType: string;
  bytes: number;
  sha256?: string;
  status: FileStatus;
  /** 0 a 100 durante o envio. */
  progress: number;
  error?: string;
  takenAt?: string;
}

export interface Responder {
  name: string;
  email: string;
  phone: string;
}

export interface PublicLimits {
  max_files: number;
  max_image_bytes: number;
  max_document_bytes: number;
  max_video_bytes: number;
  max_items: number;
  max_submit_bytes: number;
}

export interface PublicCompany {
  name: string;
  logo_url?: string;
  primary_oklch?: string;
  primary_dark_oklch?: string;
}

export interface PublicReadyForm {
  situation: "ready";
  message: string;
  expires_at: string;
  require_email_code: boolean;
  company: PublicCompany;
  form: { name: string; version_id: string; version: number; schema: FormSchema };
  asset: { plate: string; description?: string };
  /** Placas sugeridas quando disponíveis na sessão pública (ausente por padrão para não expor a frota). */
  fleet_plates?: string[];
  header_fields: HeaderField[];
  limits: PublicLimits;
}

export type TerminalSituation = "answered" | "expired" | "cancelled" | "disabled" | "unavailable";

export type OpenResponse =
  | PublicReadyForm
  | { situation: "code_required"; message: string; recipient_hint: string }
  | { situation: TerminalSituation; message: string };

export interface PresignRequestFile {
  sha256: string;
  bytes: number;
  content_type: string;
  item_code?: string;
  purpose?: "signature";
}

export interface PresignUpload {
  sha256: string;
  object_key: string;
  upload_url: string;
  headers: Record<string, string>;
  expires_at: string;
}

export interface SubmitItem {
  section_code: string;
  item_code: string;
  answer: AnswerCode;
  value_number?: number;
  value_text?: string;
  value_options?: string[];
  value_json?: Record<string, unknown>;
}

export interface SubmitFileRef {
  sha256: string;
  bytes: number;
  content_type: string;
}

export interface SubmitPhoto extends SubmitFileRef {
  client_photo_id: string;
  item_code: string;
  taken_at?: string;
}

export interface SubmitBody {
  client_id: string;
  version_id: string;
  responder: { name: string; email?: string; phone?: string };
  started_at: string;
  completed_at: string;
  items: SubmitItem[];
  photos: SubmitPhoto[];
  header_values?: Record<string, string>;
  signature?: SubmitFileRef;
}

export interface SubmitResult {
  accepted: boolean;
  replay: boolean;
  result: "approved" | "approved_with_restrictions" | "rejected";
  protocol: string;
  answered_at: string;
}

export function blankAnswer(): DraftAnswer {
  return { answer: "ok", valueNumber: null, valueText: null };
}
