import { waivedByAccess, type AppAccess } from "../access/appAccess";
import { answerKey, type CapturedPhoto, type DraftAnswer, type InspectionDraft, type TemplateItem } from "../../types";
import { decimalLength, deriveAnswer, hasAnswer, isBlankAnswer, readAppointments, runeLength } from "./answers";
import { freeObjectError } from "./freeObject";
import { headerError } from "./header";
import { dateWindowError, validIsoDate, validRfc3339, validTimeOnly } from "./datetime";
import { isAnswerable, isLegacySchema, isOnePerScreen, itemClass, requiresFinalSignature } from "./itemTypes";
import { mediaError } from "./media";
import { validContractNumber } from "./number";
import { draftPathAnswers, reachableItems } from "./path";

/** Códigos dos itens alcançáveis no caminho atual do rascunho (SPEC §3). */
export function draftReachable(draft: InspectionDraft): Set<string> {
  return new Set(reachableItems(draft.schema, draftPathAnswers(draft.answers)));
}

export function inspectionProgress(draft: InspectionDraft): { answered: number; total: number } {
  const reachable = draftReachable(draft);
  let answered = 0;
  let total = 0;
  for (const section of draft.schema.sections) {
    for (const item of section.items) {
      if (!reachable.has(item.code) || !isAnswerable(item)) continue;
      total += 1;
      if (hasAnswer(item, draft.answers[answerKey(section.code, item.code)])) answered += 1;
    }
  }
  return { answered, total };
}

const TEXT_LENGTH_TYPES = new Set(["text", "long_text", "scan_code", "plate_chassis"]);
const numberMessage = (label: string) => `Informe um número finito válido em “${label}”. Use vírgula ou ponto para decimais.`;

export function validEmail(value: string): boolean {
  if (/\s/.test(value)) return false;
  const parts = value.split("@");
  return parts.length === 2 && Boolean(parts[0]) && Boolean(parts[1]);
}

function attentionError(item: TemplateItem, answer: DraftAnswer, photos: readonly CapturedPhoto[], noteRequired = true): string | undefined {
  if (deriveAnswer(item, answer) !== "nok") return undefined;
  // Em os_appointment a nota é por apontamento; nos demais é a observação do item.
  if (noteRequired && itemClass(item) !== "appointments" && !answer.valueText?.trim()) return `Descreva a não conformidade em “${item.label}”.`;
  if (item.photo_required_on_nok && !photos.some((photo) => photo.itemCode === item.code)) return `Tire uma foto de “${item.label}”.`;
  return undefined;
}

function windowMessage(item: TemplateItem, value: string, now: Date): string | undefined {
  const problem = dateWindowError(value, item.config, now);
  if (problem === "past") return `“${item.label}” não pode ser uma data passada.`;
  if (problem === "limit") return `“${item.label}” excede o limite de ${item.config?.limit_days} dias a partir de hoje.`;
  return undefined;
}

function appointmentsError(item: TemplateItem, answer: DraftAnswer, required: boolean): string | undefined {
  const { appointments } = readAppointments(answer);
  const configured = item.config?.appointments ?? [];
  const configuredCodes = new Set(configured.map((entry) => entry.code));
  for (const entry of appointments) {
    const isConfigured = configuredCodes.has(entry.code);
    if (!isConfigured && !item.config?.allow_dynamic_appointments) return `Apontamento desconhecido em “${item.label}”.`;
    if (!isConfigured && !entry.label?.trim()) return `Informe o nome do apontamento adicionado em “${item.label}”.`;
    if (!entry.ok && item.config?.note_required_on_nok && !entry.note?.trim()) {
      const name = entry.label ?? configured.find((candidate) => candidate.code === entry.code)?.label ?? entry.code;
      return `Descreva o apontamento não OK “${name}” em “${item.label}”.`;
    }
  }
  if (required) {
    const evaluated = new Set(appointments.map((entry) => entry.code));
    const missing = configured.find((entry) => !evaluated.has(entry.code));
    if (missing) return `Avalie o apontamento “${missing.label}” em “${item.label}”.`;
  }
  return undefined;
}

function numericError(item: TemplateItem, answer: DraftAnswer): string | undefined {
  if (!validContractNumber(answer.valueNumber, answer.numberInvalid)) return numberMessage(item.label);
  if (item.type === "rating" && (!Number.isInteger(answer.valueNumber) || answer.valueNumber < 1 || answer.valueNumber > 5)) {
    return `Escolha uma nota de 1 a 5 em “${item.label}”.`;
  }
  if (item.type === "number") {
    const length = decimalLength(answer.valueNumber);
    const { min_length: min, max_length: max } = item.config ?? {};
    if (min !== undefined && length < min) return `“${item.label}” precisa ter ao menos ${min} caracteres.`;
    if (max !== undefined && length > max) return `“${item.label}” aceita no máximo ${max} caracteres.`;
  }
  return undefined;
}

function textError(item: TemplateItem, answer: DraftAnswer, required: boolean, now: Date): string | undefined {
  const value = answer.valueText ?? "";
  if (item.type === "text") {
    if (required && !value.trim()) return `Informe o texto em “${item.label}”.`;
  } else if (!value.trim()) return `Informe “${item.label}”.`;
  if (TEXT_LENGTH_TYPES.has(item.type)) {
    const length = runeLength(value);
    const { min_length: min, max_length: max } = item.config ?? {};
    if (min !== undefined && length < min) return `“${item.label}” precisa ter ao menos ${min} caracteres.`;
    if (max !== undefined && length > max) return `“${item.label}” aceita no máximo ${max} caracteres.`;
  }
  if (item.type === "email_address" && !validEmail(value)) return `Informe um e-mail válido em “${item.label}”.`;
  if (item.type === "date_only") {
    return validIsoDate(value) ? windowMessage(item, value, now) : `Informe uma data válida (dd/mm/aaaa) em “${item.label}”.`;
  }
  if (item.type === "date_time") {
    return validRfc3339(value) ? windowMessage(item, value, now) : `Informe data e hora válidas (dd/mm/aaaa hh:mm) em “${item.label}”.`;
  }
  if (item.type === "time_only" && !validTimeOnly(value)) return `Informe uma hora válida (hh:mm) em “${item.label}”.`;
  return undefined;
}

function choiceError(item: TemplateItem, answer: DraftAnswer, single: boolean): string | undefined {
  const chosen = answer.valueOptions ?? [];
  if (single && chosen.length !== 1) return `Escolha uma única opção em “${item.label}”.`;
  if (new Set(chosen).size !== chosen.length) return `Há opções repetidas em “${item.label}”.`;
  const known = new Set((item.options ?? []).map((option) => option.code));
  if (chosen.some((code) => !known.has(code))) return `A opção escolhida em “${item.label}” não existe mais. Escolha de novo.`;
  return undefined;
}

/**
 * Validação de um item na tela/finalização: além de validateItem, cobra a mídia (photo/video/attachment/signature):
 * obrigatório exige >=1 arquivo do próprio item; respeita media_limit e tipo/tamanho.
 */
export function validateSectionItem(
  item: TemplateItem,
  answer: DraftAnswer | undefined,
  photos: readonly CapturedPhoto[],
  now: Date = new Date(),
  legacySchema = false,
  noteRequired = true,
  access?: AppAccess,
): string | undefined {
  if (itemClass(item) !== "media") return validateItem(item, answer, photos, now, noteRequired);
  // Vídeo desligado pela empresa (app.video): item sem arquivo não bloqueia o envio.
  if (waivedByAccess(item, photos, access)) return undefined;
  // Template antigo: item photo/signature nunca foi cobrado. A captura é oferecida, mas
  // sem arquivo o item passa; com arquivo valem limite, tipo e tamanho.
  if (legacySchema && !photos.some((photo) => photo.itemCode === item.code)) return undefined;
  return mediaError(item, photos);
}

/**
 * Validação ÚNICA de um item (usada no botão "próxima" e na finalização).
 * Retorna a mensagem de erro em pt-BR ou undefined se o item está válido.
 */
export function validateItem(
  item: TemplateItem,
  answer: DraftAnswer | undefined,
  photos: readonly CapturedPhoto[],
  now: Date = new Date(),
  noteRequired = true,
): string | undefined {
  if (!isAnswerable(item)) return undefined;
  const required = item.required !== false;
  const cls = itemClass(item);
  if (!answer) return required ? `Responda “${item.label}”.` : undefined;
  if (isBlankAnswer(item, answer)) {
    if (!required) return undefined;
    if (cls === "single_choice" || cls === "multiple_choice") return `Escolha uma opção em “${item.label}”.`;
    if (cls === "appointments") return `Avalie os apontamentos de “${item.label}”.`;
    return `Responda “${item.label}”.`;
  }

  if (cls === "numeric") return numericError(item, answer);
  if (cls === "text") {
    const message = textError(item, answer, required, now);
    if (message) return message;
    // plate_chassis: a foto é evidência; só o limite e o formato dela são conferidos.
    return item.type === "plate_chassis" ? mediaError(item, photos) : undefined;
  }
  if (cls === "free_object") return freeObjectError(item, answer);

  if (cls === "single_choice" || cls === "multiple_choice") {
    const message = choiceError(item, answer, cls === "single_choice");
    if (message) return message;
  }
  if (cls === "appointments") {
    const message = appointmentsError(item, answer, required);
    if (message) return message;
  }
  return attentionError(item, answer, photos, noteRequired);
}

export function validateInspection(draft: InspectionDraft, now: Date = new Date(), access?: AppAccess): string | undefined {
  const reachable = draftReachable(draft);
  const legacy = isLegacySchema(draft.schema);
  // No fluxo "uma questão por tela" a observação de uma escolha de atenção é opcional
  // (igual à plataforma anterior); no fluxo por seções ela continua obrigatória.
  const onePerScreen = isOnePerScreen(draft.schema);
  for (const section of draft.schema.sections) {
    for (const item of section.items) {
      if (!reachable.has(item.code)) continue;
      const cls = itemClass(item);
      const noteRequired = !(onePerScreen && (cls === "single_choice" || cls === "multiple_choice"));
      const message = validateSectionItem(item, draft.answers[answerKey(section.code, item.code)], draft.photos, now, legacy, noteRequired, access);
      if (message) return message;
    }
  }
  const headerMessage = headerError(draft.schema, draft.headerValues);
  if (headerMessage) return headerMessage;
  if (requiresFinalSignature(draft.schema) && !draft.signature) return "Assine o checklist antes de enviar.";
  return undefined;
}

/** Contagens do resumo final, só sobre o caminho alcançável (o que de fato será enviado). */
export function inspectionSummary(draft: InspectionDraft): { photos: number; nonConformities: number } {
  const reachable = draftReachable(draft);
  let nonConformities = 0;
  for (const section of draft.schema.sections) {
    for (const item of section.items) {
      const answer = draft.answers[answerKey(section.code, item.code)];
      if (reachable.has(item.code) && isAnswerable(item) && answer && !isBlankAnswer(item, answer) && deriveAnswer(item, answer) === "nok") nonConformities += 1;
    }
  }
  const known = new Set(draft.schema.sections.flatMap((section) => section.items.map((item) => item.code)));
  const photos = draft.photos.filter((photo) => !known.has(photo.itemCode) || reachable.has(photo.itemCode)).length;
  return { photos, nonConformities };
}
