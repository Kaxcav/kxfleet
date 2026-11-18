import { waivedByAccess, type AppAccess } from "../access/appAccess";
import { answerKey, type CapturedPhoto, type DraftAnswer, type InspectionDraft, type TemplateItem } from "../../types";
import { decimalLength, readAppointments, runeLength } from "./answers";
import { dateWindowError, validIsoDate, validRfc3339 } from "./datetime";
import { flowEntries, isPresentationType } from "./flow";
import { freeObjectBlank } from "./freeObject";
import { isLegacySchema, itemClass } from "./itemTypes";
import { filesOf, mediaLimit, mediaMaxMessage, mediaMin, mediaMinMessage } from "./media";
import { draftPathAnswers } from "./path";
import { validateSectionItem, validEmail } from "./validation";

// Mensagens de validação do fluxo "uma questão por tela": os textos exatos da plataforma anterior
// (referência §4). O que a referência não cobre cai na validação já existente (validateSectionItem).

export const REQUIRED_MESSAGE = "Questão obrigatória, responda para continuar.";
export const EMAIL_MESSAGE = "Campo deve conter um e-mail.";
export const DATE_MESSAGE = "A data informada não é permitida.";
export const DATE_TIME_MESSAGE = "A data/hora informada não é permitida.";
export const minLengthMessage = (min: number) => `Preenchimento inválido. Mínimo ${min} caracteres.`;

const MIN_LENGTH_TYPES = new Set(["text", "long_text", "scan_code", "plate_chassis"]);

function isEmpty(item: TemplateItem, answer: DraftAnswer | undefined, own: readonly CapturedPhoto[]): boolean {
  switch (itemClass(item)) {
    case "conformity":
      return !answer;
    case "numeric":
      return !answer || (answer.valueNumber === null && !answer.numberInput?.trim());
    case "text":
      return !answer?.valueText?.trim();
    case "single_choice":
    case "multiple_choice":
      return (answer?.valueOptions ?? []).length === 0;
    case "appointments":
      return readAppointments(answer).appointments.length === 0;
    case "free_object":
      return freeObjectBlank(item, answer);
    case "media":
      return own.length === 0;
    default:
      return false;
  }
}

/** Erro de uma questão, com as mensagens da plataforma anterior, ou undefined se está válida. */
export function questionError(
  item: TemplateItem,
  answer: DraftAnswer | undefined,
  photos: readonly CapturedPhoto[],
  now: Date = new Date(),
  legacySchema = false,
  access?: AppAccess,
): string | undefined {
  if (isPresentationType(item)) return undefined;
  const cls = itemClass(item);
  if (cls === "display") return undefined;
  const own = filesOf(item, photos);
  // Vídeo desligado pela empresa (app.video): item sem arquivo não bloqueia.
  if (waivedByAccess(item, own, access)) return undefined;
  const required = item.required !== false;

  if (isEmpty(item, answer, own)) {
    if (!required) return undefined;
    if (cls === "media") {
      // Template antigo nunca cobrou foto/assinatura; só com `media_min` a mensagem é a da quantidade exata.
      if (legacySchema) return undefined;
      const min = mediaMin(item);
      return min !== undefined ? mediaMinMessage(item, min) : REQUIRED_MESSAGE;
    }
    return REQUIRED_MESSAGE;
  }

  if (cls === "text" && answer) {
    const value = answer.valueText ?? "";
    const min = item.config?.min_length;
    if (MIN_LENGTH_TYPES.has(item.type) && min !== undefined && runeLength(value) < min) return minLengthMessage(min);
    if (item.type === "email_address" && !validEmail(value)) return EMAIL_MESSAGE;
    if ((item.type === "date_only" && validIsoDate(value)) || (item.type === "date_time" && validRfc3339(value))) {
      if (dateWindowError(value, item.config, now)) return item.type === "date_only" ? DATE_MESSAGE : DATE_TIME_MESSAGE;
    }
  }
  if (cls === "numeric" && answer && item.type === "number" && answer.valueNumber !== null && !answer.numberInvalid) {
    const min = item.config?.min_length;
    if (min !== undefined && decimalLength(answer.valueNumber) < min) return minLengthMessage(min);
  }
  if (cls === "media" || item.type === "plate_chassis") {
    const limit = mediaLimit(item);
    if (limit !== undefined && own.length > limit) return mediaMaxMessage(item);
  }
  // Na plataforma anterior a resposta de atenção de uma escolha (ex.: "Não") não pede
  // observação: ela só marca a atenção e segue; o detalhe, quando o formulário quer, vem
  // de uma questão seguinte. Por isso, no fluxo por questão, a observação de escolha é
  // opcional. Foto obrigatória (photo_required_on_nok) continua valendo quando configurada.
  const noteRequired = cls !== "single_choice" && cls !== "multiple_choice";
  return validateSectionItem(item, answer, photos, now, legacySchema, noteRequired, access);
}

/** Primeira questão do caminho com erro (para a tela final reabri-la), ou undefined se todas estão válidas. */
export function firstQuestionError(draft: InspectionDraft, now: Date = new Date(), access?: AppAccess): { code: string; message: string } | undefined {
  const legacy = isLegacySchema(draft.schema);
  for (const { item, section } of flowEntries(draft.schema, draftPathAnswers(draft.answers))) {
    const message = questionError(item, draft.answers[answerKey(section.code, item.code)], draft.photos, now, legacy, access);
    if (message) return { code: item.code, message };
  }
  return undefined;
}
