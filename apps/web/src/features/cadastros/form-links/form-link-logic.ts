/**
 * Lógica pura da gestão dos links de preenchimento (admin/gestor): tipos do contrato, situação, validação do
 * formulário de criação e montagem do corpo. Contrato: docs/frentes/API-formulario-por-link.md §3.
 */

export type FormLinkStatus = "active" | "answered" | "expired" | "cancelled";

export interface FormLink {
  id: string;
  template_id: string;
  status: FormLinkStatus;
  vehicle_id: string;
  vehicle_plate?: string | null;
  recipient_email?: string | null;
  require_email_code: boolean;
  note?: string | null;
  token_last4: string;
  expires_at: string;
  created_at: string;
  created_by_id?: string | null;
  created_by_name?: string | null;
  first_opened_at?: string | null;
  answered_at?: string | null;
  cancelled_at?: string | null;
  checklist_id?: string | null;
  responder_name?: string | null;
}

/** Resposta da criação: a ÚNICA vez em que o endereço (`url`) aparece. */
export interface CreatedFormLink extends FormLink {
  token: string;
  path: string;
  url: string;
}

export interface CreateFormLinkBody {
  vehicle_id: string;
  recipient_email?: string;
  expires_in_days: number;
  require_email_code?: boolean;
  note?: string;
}

export const DEFAULT_EXPIRY_DAYS = 7;
export const MAX_EXPIRY_DAYS = 90;
export const MAX_NOTE_LENGTH = 500;

export const STATUS_LABELS: Record<FormLinkStatus, string> = {
  active: "Ativo",
  answered: "Respondido",
  expired: "Expirado",
  cancelled: "Cancelado",
};

export function statusLabel(status: string): string {
  return STATUS_LABELS[status as FormLinkStatus] ?? "--";
}

/** Só o link ativo pode ser cancelado (respondido não; os demais já não funcionam). */
export function canCancel(link: Pick<FormLink, "status">): boolean {
  return link.status === "active";
}

/** Final do link, para o admin reconhecer qual é sem ver o endereço: `…VoG4`. */
export function endLabel(last4: string | null | undefined): string {
  return last4 ? `…${last4}` : "--";
}

/** A ação só existe para formulário publicado e com a chave `saida.portais_externos` ligada. */
export function canGenerateLink(template: { status: string; current_version: number }, keyEnabled: boolean): boolean {
  return keyEnabled && template.status === "active" && template.current_version > 0;
}

export interface LinkFormValues {
  vehicleId: string | undefined;
  email: string;
  requireCode: boolean;
  days: string;
  note: string;
}

export const EMPTY_LINK_FORM: LinkFormValues = { vehicleId: undefined, email: "", requireCode: false, days: String(DEFAULT_EXPIRY_DAYS), note: "" };

export function validEmailAddress(value: string): boolean {
  return /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(value);
}

/** "Exigir código por e-mail" só liga com e-mail informado. */
export function codeSwitchEnabled(email: string): boolean {
  return validEmailAddress(email.trim());
}

export function parseDays(text: string): number | undefined {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const value = Number(trimmed);
  return value >= 1 && value <= MAX_EXPIRY_DAYS ? value : undefined;
}

export type LinkFormField = "vehicle" | "email" | "days" | "note";

/** Primeiro erro do formulário de criação, com o campo, em português. */
export function linkFormError(values: LinkFormValues): { field: LinkFormField; message: string } | undefined {
  if (!values.vehicleId) return { field: "vehicle", message: "Escolha o ativo (placa) a que este formulário se refere." };
  const email = values.email.trim();
  if (email && !validEmailAddress(email)) return { field: "email", message: "Esse e-mail não parece certo. Confira ou deixe em branco." };
  if (parseDays(values.days) === undefined) return { field: "days", message: `Informe a validade em dias, de 1 a ${MAX_EXPIRY_DAYS}.` };
  if ([...values.note].length > MAX_NOTE_LENGTH) return { field: "note", message: `A nota pode ter no máximo ${MAX_NOTE_LENGTH} caracteres.` };
  return undefined;
}

/** Corpo de `POST /ops/forms/{id}/links`: só o que foi preenchido; o código por e-mail só com e-mail. */
export function buildCreateBody(values: LinkFormValues): CreateFormLinkBody {
  const email = values.email.trim().toLowerCase();
  const note = values.note.trim();
  return {
    vehicle_id: values.vehicleId ?? "",
    expires_in_days: parseDays(values.days) ?? DEFAULT_EXPIRY_DAYS,
    ...(email ? { recipient_email: email } : {}),
    ...(email && values.requireCode ? { require_email_code: true } : {}),
    ...(note ? { note } : {}),
  };
}

/** Mensagem de erro de campo devolvida pelo servidor (400 `validation_failed`), mapeada para o campo da tela. */
export function fieldFromServer(field: string | undefined): LinkFormField | undefined {
  switch (field) {
    case "vehicle_id": return "vehicle";
    case "recipient_email":
    case "require_email_code": return "email";
    case "expires_in_days": return "days";
    case "note": return "note";
    default: return undefined;
  }
}
