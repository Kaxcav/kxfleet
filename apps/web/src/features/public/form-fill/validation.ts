import { decimalLength, deriveAnswer, isBlankAnswer, readAppointments, runeLength } from "./answers";
import { flowEntries } from "./flow";
import { freeObjectBlank, freeObjectError } from "./free-object";
import { isLegacySchema, isPresentationType, isRequired, itemClass } from "./item-types";
import {
  dateWindowError, validContractNumber, validIsoDate, validRfc3339, validTimeOnly,
} from "./masks";
import { DEFAULT_LIMITS, filesOf, mediaLimit, mediaMaxMessage, mediaMin, mediaMinMessage } from "./media-rules";
import { pathAnswersOf } from "./path";
import { plateChassisError, selectPlateError } from "./plate-chassis";
import { validEmail } from "./header";
import type { DraftAnswer, DraftAnswers, FillFile, FormItem, FormSchema, PublicLimits } from "./types";

// Mensagens de validação: os textos exatos da plataforma anterior (referência §4). O que a referência não
// cobre cai nas mensagens por tipo do aplicativo.

export const REQUIRED_MESSAGE = "Questão obrigatória, responda para continuar.";
export const EMAIL_MESSAGE = "Campo deve conter um e-mail.";
export const DATE_MESSAGE = "A data informada não é permitida.";
export const DATE_TIME_MESSAGE = "A data/hora informada não é permitida.";
export const FAILED_FILE_MESSAGE = "Um arquivo não foi enviado. Toque em “Tentar de novo” ou remova o arquivo.";
export const minLengthMessage = (min: number) => `Preenchimento inválido. Mínimo ${min} caracteres.`;

const MIN_LENGTH_TYPES = new Set(["text", "long_text", "scan_code", "plate_chassis"]);

export interface ValidationContext {
  files: readonly FillFile[];
  legacy: boolean;
  now: Date;
  limits?: PublicLimits;
}

function isEmpty(item: FormItem, answer: DraftAnswer | undefined, ownFiles: readonly FillFile[]): boolean {
  switch (itemClass(item)) {
    case "conformity":
      return !answer;
    case "media":
      return ownFiles.length === 0;
    case "display":
      return false;
    default:
      return isBlankAnswer(item, answer);
  }
}

function numberMessage(label: string): string {
  return `Informe um número válido em “${label}”. Use vírgula ou ponto para decimais.`;
}

function integerMessage(label: string): string {
  return `Informe um número inteiro (sem vírgula) em “${label}”.`;
}

function numericError(item: FormItem, answer: DraftAnswer): string | undefined {
  if (item.type === "number") {
    if (!validContractNumber(answer.valueNumber, answer.numberInvalid) || !Number.isInteger(answer.valueNumber)) {
      return integerMessage(item.label);
    }
    const length = decimalLength(answer.valueNumber);
    const { min_length: min, max_length: max } = item.config ?? {};
    if (min !== undefined && length < min) return minLengthMessage(min);
    if (max !== undefined && length > max) return `“${item.label}” aceita no máximo ${max} caracteres.`;
    return undefined;
  }
  if (!validContractNumber(answer.valueNumber, answer.numberInvalid)) return numberMessage(item.label);
  if (item.type === "rating" && (!Number.isInteger(answer.valueNumber) || answer.valueNumber < 1 || answer.valueNumber > 5)) {
    return `Escolha uma nota de 1 a 5 em “${item.label}”.`;
  }
  return undefined;
}

function windowMessage(item: FormItem, value: string, now: Date): string | undefined {
  if (!dateWindowError(value, item.config, now)) return undefined;
  return item.type === "date_only" ? DATE_MESSAGE : DATE_TIME_MESSAGE;
}

function textError(item: FormItem, answer: DraftAnswer, now: Date): string | undefined {
  const value = answer.valueText ?? "";
  if (item.type === "plate_chassis") {
    const problem = plateChassisError(value);
    if (problem) return problem;
  }
  if (item.type === "select_plate") {
    const problem = selectPlateError(value);
    if (problem) return problem;
  }
  if (MIN_LENGTH_TYPES.has(item.type)) {
    const length = runeLength(value);
    const { min_length: min, max_length: max } = item.config ?? {};
    if (min !== undefined && length < min) return minLengthMessage(min);
    if (max !== undefined && length > max) return `“${item.label}” aceita no máximo ${max} caracteres.`;
  }
  if (item.type === "email_address" && !validEmail(value)) return EMAIL_MESSAGE;
  if (item.type === "date_only") {
    return validIsoDate(value) ? windowMessage(item, value, now) : `Informe uma data válida (dd/mm/aaaa) em “${item.label}”.`;
  }
  if (item.type === "date_time") {
    return validRfc3339(value) ? windowMessage(item, value, now) : `Informe data e hora válidas (dd/mm/aaaa hh:mm) em “${item.label}”.`;
  }
  if (item.type === "time_only" && !validTimeOnly(value)) return `Informe uma hora válida (hh:mm) em “${item.label}”.`;
  return undefined;
}

function choiceError(item: FormItem, answer: DraftAnswer, single: boolean): string | undefined {
  const chosen = answer.valueOptions ?? [];
  if (single && chosen.length !== 1) return `Escolha uma única opção em “${item.label}”.`;
  if (new Set(chosen).size !== chosen.length) return `Há opções repetidas em “${item.label}”.`;
  const known = new Set((item.options ?? []).map((option) => option.code));
  if (chosen.some((code) => !known.has(code))) return `A opção escolhida em “${item.label}” não existe mais. Escolha de novo.`;
  return undefined;
}

function appointmentsError(item: FormItem, answer: DraftAnswer, required: boolean): string | undefined {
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

/** Resposta de atenção (não OK): observação (só em Sim/Não/N/A) e foto de evidência, quando o formulário pede. */
function attentionError(item: FormItem, answer: DraftAnswer, ownFiles: readonly FillFile[]): string | undefined {
  if (deriveAnswer(item, answer) !== "nok") return undefined;
  if (itemClass(item) === "conformity" && !answer.valueText?.trim()) return `Descreva a não conformidade em “${item.label}”.`;
  if (item.photo_required_on_nok && ownFiles.length === 0) return `Tire uma foto de “${item.label}”.`;
  return undefined;
}

function mediaQuestionError(item: FormItem, ownFiles: readonly FillFile[], required: boolean, legacy: boolean): string | undefined {
  const min = mediaMin(item);
  if (ownFiles.length === 0) {
    if (!required || legacy) return undefined;
    return min !== undefined ? mediaMinMessage(item, min) : REQUIRED_MESSAGE;
  }
  if (min !== undefined && ownFiles.length < min) return mediaMinMessage(item, min);
  const limit = mediaLimit(item);
  if (limit !== undefined && ownFiles.length > limit) return mediaMaxMessage(item);
  return undefined;
}

/** Erro de uma questão (texto exato da plataforma anterior quando existe), ou undefined se está válida. */
export function questionError(item: FormItem, answer: DraftAnswer | undefined, context: ValidationContext): string | undefined {
  if (isPresentationType(item)) return undefined;
  const cls = itemClass(item);
  if (cls === "display") return undefined;
  const required = isRequired(item);
  const own = filesOf(item, context.files);
  const failed = context.files.some((file) => file.itemCode === item.code && file.status === "error");
  if (failed) return FAILED_FILE_MESSAGE;

  if (cls === "media") return mediaQuestionError(item, own, required, context.legacy);
  if (isEmpty(item, answer, own)) {
    if (!required) {
      // Placa/etiqueta com foto de evidência opcional: o mínimo vale se algum arquivo foi anexado.
      return item.type === "plate_chassis" && own.length > 0 ? mediaQuestionError(item, own, false, context.legacy) : undefined;
    }
    return REQUIRED_MESSAGE;
  }
  if (!answer) return undefined;

  if (cls === "numeric") return numericError(item, answer);
  if (cls === "text") {
    const message = textError(item, answer, context.now);
    if (message) return message;
    return item.type === "plate_chassis" && own.length > 0 ? mediaQuestionError(item, own, false, context.legacy) : undefined;
  }
  if (cls === "free_object") return freeObjectBlank(item, answer) ? undefined : freeObjectError(item, answer);
  if (cls === "single_choice" || cls === "multiple_choice") {
    const message = choiceError(item, answer, cls === "single_choice");
    if (message) return message;
  }
  if (cls === "appointments") {
    const message = appointmentsError(item, answer, required);
    if (message) return message;
  }
  return attentionError(item, answer, own);
}

export interface FirstError {
  code: string;
  message: string;
}

/** Primeira questão do caminho com erro (a tela final a reabre), ou undefined se todas estão válidas. */
export function firstQuestionError(schema: FormSchema, answers: DraftAnswers, files: readonly FillFile[], now: Date = new Date(), limits: PublicLimits = DEFAULT_LIMITS): FirstError | undefined {
  const legacy = isLegacySchema(schema);
  for (const { item } of flowEntries(schema, pathAnswersOf(answers))) {
    const message = questionError(item, answers[item.code], { files, legacy, now, limits });
    if (message) return { code: item.code, message };
  }
  return undefined;
}

/** Erros de todas as questões alcançáveis de uma seção no modo "Por seções" (chave = código da questão). */
export function sectionQuestionErrors(
  schema: FormSchema,
  sectionCode: string,
  answers: DraftAnswers,
  files: readonly FillFile[],
  now: Date = new Date(),
  limits: PublicLimits = DEFAULT_LIMITS,
): Record<string, string> {
  const legacy = isLegacySchema(schema);
  const errors: Record<string, string> = {};
  for (const entry of flowEntries(schema, pathAnswersOf(answers))) {
    if (entry.section.code !== sectionCode) continue;
    const message = questionError(entry.item, answers[entry.item.code], { files, legacy, now, limits });
    if (message) errors[entry.item.code] = message;
  }
  return errors;
}
