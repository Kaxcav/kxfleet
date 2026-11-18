import type { FormItem, FormSchema } from "./types";

/** Classes de tipo de item (SPEC de paridade §1). */
export type ItemClass =
  | "conformity"
  | "numeric"
  | "text"
  | "single_choice"
  | "multiple_choice"
  | "appointments"
  | "free_object"
  | "media"
  | "display";

type TypedItem = Pick<FormItem, "type" | "config">;

const NUMERIC = new Set(["number", "decimal", "currency", "hour_meter", "rating"]);
const TEXT = new Set([
  "text", "long_text", "email_address", "scan_code", "plate_chassis", "select_plate", "date_only", "date_time", "time_only",
]);
const MEDIA = new Set(["photo", "signature", "video", "attachment"]);

export function isBlockCategory(item: TypedItem): boolean {
  return item.type === "os_category" && item.config?.use_as_block === true;
}

export function itemClass(item: TypedItem): ItemClass {
  const type = item.type;
  if (type === "ok_nok" || type === "ok_nok_na") return "conformity";
  if (NUMERIC.has(type)) return "numeric";
  if (TEXT.has(type)) return "text";
  if (type === "multiple_choice") return "multiple_choice";
  if (type === "single_choice" || type === "dropdown") return "single_choice";
  if (type === "os_category") return isBlockCategory(item) ? "display" : "single_choice";
  if (type === "os_appointment") return "appointments";
  if (type === "part_items" || type === "change_operation") return "free_object";
  if (MEDIA.has(type)) return "media";
  return "display";
}

/** Item que recebe resposta em `items` (não é mídia nem exibição). */
export function isAnswerable(item: TypedItem): boolean {
  const cls = itemClass(item);
  return cls !== "media" && cls !== "display";
}

/** Tipos de apresentação, sem resposta: viram tela própria. */
export function isPresentationType(item: Pick<FormItem, "type">): boolean {
  return item.type === "intro" || item.type === "conclusion" || item.type === "preview";
}

/** O item vira tela? Pergunta ou apresentação; categoria em bloco e tipos desconhecidos ficam de fora. */
export function isFlowItem(item: TypedItem): boolean {
  if (isPresentationType(item)) return true;
  if (isBlockCategory(item)) return false;
  return itemClass(item) !== "display";
}

export const isRequired = (item: Pick<FormItem, "required">): boolean => item.required !== false;

const ORIGINAL_TYPES = new Set(["ok_nok", "ok_nok_na", "number", "text", "photo", "signature"]);

/**
 * Formulário "antigo": só os 6 tipos originais, sem settings nem campo novo. Nesses, foto/assinatura
 * nunca foi cobrada como obrigatória (mesma regra do aplicativo).
 */
export function isLegacySchema(schema: FormSchema): boolean {
  if (schema.settings !== undefined && schema.settings !== null) return false;
  return schema.sections.every((section) => section.items.every((item) =>
    ORIGINAL_TYPES.has(item.type)
    && item.options === undefined
    && item.next_item_code === undefined
    && item.config === undefined
    && item.help_text === undefined
    && item.update_custom_field_code === undefined
    && item.source_key === undefined));
}

/** Assinatura final: ausente = obrigatória (comportamento antigo); só `false` a dispensa. */
export function requiresFinalSignature(schema: FormSchema): boolean {
  return schema.settings?.require_final_signature !== false;
}
