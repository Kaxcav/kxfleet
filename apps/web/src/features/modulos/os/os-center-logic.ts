/**
 * Lógica pura de cadastro e edição de oficina credenciada (Item 21):
 * mesmos campos e validações no cadastro e na edição.
 */
import { validateBrPhone, validateCnpj, validateUf } from "../../../lib/br-validators";
import type { ServiceCenter } from "../../../lib/ops-api";
import type { WorkshopCenter } from "../../../lib/ops/workshop-api";
import { emailsProblem, normalizeEmails } from "./os-workshop-logic";

const MAX_SQL_INT = 2_147_483_647;

export const CENTER_BOXES_MESSAGE = "Informe ao menos 1 box de atendimento.";

export interface CenterFormState {
  name: string;
  cnpj: string;
  city: string;
  state: string;
  phone: string;
  segments: string;
  capacityBoxes: number;
  boxesInput?: string;
  badBoxes?: boolean;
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

/** Converte o que foi digitado no campo Boxes sem trocar valores inválidos por 1 em silêncio. */
export function applyCenterBoxesInput(
  raw: string,
  badInput = false,
): Pick<CenterFormState, "capacityBoxes" | "boxesInput" | "badBoxes"> {
  const trimmed = raw.trim();
  const parsed = badInput || trimmed === "" ? Number.NaN : Number(trimmed.replace(",", "."));
  return {
    boxesInput: raw,
    badBoxes: badInput,
    capacityBoxes: parsed,
  };
}

/** Valida exclusivamente a quantidade de boxes de atendimento (inteiro >= 1). */
export function validateCenterBoxes(
  form: Pick<CenterFormState, "capacityBoxes" | "boxesInput" | "badBoxes">,
): string | undefined {
  if (form.badBoxes) return CENTER_BOXES_MESSAGE;
  if (form.boxesInput !== undefined) {
    const trimmed = form.boxesInput.trim();
    if (trimmed === "" || trimmed.startsWith("-")) return CENTER_BOXES_MESSAGE;
    const parsed = Number(trimmed.replace(",", "."));
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 1 || parsed > MAX_SQL_INT) {
      return CENTER_BOXES_MESSAGE;
    }
    return undefined;
  }
  if (
    !Number.isFinite(form.capacityBoxes) ||
    !Number.isInteger(form.capacityBoxes) ||
    form.capacityBoxes < 1 ||
    form.capacityBoxes > MAX_SQL_INT
  ) {
    return CENTER_BOXES_MESSAGE;
  }
  return undefined;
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
    capacityBoxes: center.capacity_boxes,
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
  const boxesProblem = validateCenterBoxes(form);
  if (boxesProblem) return boxesProblem;
  return undefined;
}

/** Monta o corpo normalizado para criar ou editar uma oficina. */
export function toCenterPayload(form: CenterFormState): ServiceCenterUpsertPayload {
  const segments = form.segments
    .split(",")
    .map((segment) => segment.trim())
    .filter(Boolean);
  const rawBoxes = form.boxesInput !== undefined
    ? Number(form.boxesInput.trim().replace(",", "."))
    : form.capacityBoxes;
  return {
    name: form.name.trim(),
    cnpj: form.cnpj.trim(),
    city: form.city.trim(),
    state: form.state.trim().toUpperCase(),
    phone: form.phone.trim(),
    segments: segments.length > 0 ? segments : ["Geral"],
    capacity_boxes: Number.isFinite(rawBoxes) ? Math.trunc(rawBoxes) : 0,
    contact_emails: normalizeEmails(form.emails),
    whatsapp: form.whatsapp.trim(),
  };
}
