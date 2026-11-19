/**
 * Lógica pura de cadastro e edição de oficina credenciada (Item 21):
 * mesmos campos e validações no cadastro e na edição.
 */
import { validateBrPhone, validateCnpj, validateUf } from "../../../lib/br-validators";
import type { ServiceCenter } from "../../../lib/ops-api";
import type { WorkshopCenter } from "../../../lib/ops/workshop-api";
import { emailsProblem, normalizeEmails } from "./os-workshop-logic";

export interface CenterFormState {
  name: string;
  cnpj: string;
  city: string;
  state: string;
  phone: string;
  segments: string;
  capacityBoxes: number;
  emails: string[];
  whatsapp: string;
}

export interface ServiceCenterUpsertPayload {
  name: string;
  cnpj: string;
  city: string;
  state: string;
  phone: string;
  segments: string[];
  capacity_boxes: number;
  contact_emails: string[];
  whatsapp: string;
}

export function emptyCenterForm(): CenterFormState {
  return {
    name: "",
    cnpj: "",
    city: "",
    state: "",
    phone: "",
    segments: "",
    capacityBoxes: 1,
    emails: [""],
    whatsapp: "",
  };
}

/** Preenche o formulário a partir do cartão da oficina e, quando carregado, dos contatos completos. */
export function centerToForm(
  center: Pick<ServiceCenter, "name" | "cnpj" | "city" | "state" | "phone" | "segments" | "capacity_boxes">,
  contacts?: Pick<WorkshopCenter, "contact_emails" | "whatsapp">,
): CenterFormState {
  const emails = contacts?.contact_emails && contacts.contact_emails.length > 0
    ? [...contacts.contact_emails]
    : [""];
  return {
    name: center.name,
    cnpj: center.cnpj ?? "",
    city: center.city ?? "",
    state: center.state ?? "",
    phone: center.phone ?? "",
    segments: (center.segments ?? []).join(", "),
    capacityBoxes: center.capacity_boxes > 0 ? center.capacity_boxes : 1,
    emails,
    whatsapp: contacts?.whatsapp ?? "",
  };
}

/** Valida os campos do cadastro/edição da oficina e devolve o primeiro motivo em português, se houver. */
export function validateCenterForm(form: CenterFormState): string | undefined {
  if (!form.name.trim()) return "Informe o nome da oficina.";
  const cnpjProblem = validateCnpj(form.cnpj);
  if (cnpjProblem) return cnpjProblem;
  const phoneProblem = validateBrPhone(form.phone);
  if (phoneProblem) return phoneProblem;
  const ufProblem = validateUf(form.state);
  if (ufProblem) return ufProblem;
  const whatsappProblem = validateBrPhone(form.whatsapp);
  if (whatsappProblem) return whatsappProblem;
  const emailProblem = emailsProblem(form.emails);
  if (emailProblem) return emailProblem;
  if (!Number.isInteger(form.capacityBoxes) || form.capacityBoxes < 1) {
    return "Informe ao menos 1 box de atendimento.";
  }
  return undefined;
}

/** Monta o corpo normalizado para criar ou editar uma oficina. */
export function toCenterPayload(form: CenterFormState): ServiceCenterUpsertPayload {
  const segments = form.segments
    .split(",")
    .map((segment) => segment.trim())
    .filter(Boolean);
  return {
    name: form.name.trim(),
    cnpj: form.cnpj.trim(),
    city: form.city.trim(),
    state: form.state.trim().toUpperCase(),
    phone: form.phone.trim(),
    segments: segments.length > 0 ? segments : ["Geral"],
    capacity_boxes: Math.max(1, Math.trunc(form.capacityBoxes)),
    contact_emails: normalizeEmails(form.emails),
    whatsapp: form.whatsapp.trim(),
  };
}
