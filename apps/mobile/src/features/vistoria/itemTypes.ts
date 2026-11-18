import type { TemplateItem } from "../../types";

/** Classes de tipo de item (SPEC §1). */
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

const NUMERIC = new Set(["number", "decimal", "currency", "hour_meter", "rating"]);
const TEXT = new Set([
  "text", "long_text", "email_address", "scan_code", "plate_chassis", "select_plate", "date_only", "date_time", "time_only",
]);
const MEDIA = new Set(["photo", "signature", "video", "attachment"]);

export function isBlockCategory(item: TemplateItem): boolean {
  return item.type === "os_category" && item.config?.use_as_block === true;
}

export function itemClass(item: TemplateItem): ItemClass {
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
export function isAnswerable(item: TemplateItem): boolean {
  const cls = itemClass(item);
  return cls !== "media" && cls !== "display";
}

/** Tipos que já existiam antes da paridade: o payload deles não pode mudar. */
export function isLegacyType(item: TemplateItem): boolean {
  return item.type === "ok_nok" || item.type === "ok_nok_na" || item.type === "number" || item.type === "text";
}

const ORIGINAL_TYPES = new Set(["ok_nok", "ok_nok_na", "number", "text", "photo", "signature"]);

/**
 * Template "antigo": só os 6 tipos originais, sem settings e sem nenhum campo novo
 * (opções, salto, config, ajuda, gatilho, origem). Para esses, o comportamento do app
 * não pode mudar — em especial, item photo/signature nunca foi cobrado como obrigatório.
 */
export function isLegacySchema(schema: { settings?: unknown; sections: readonly { items: readonly TemplateItem[] }[] }): boolean {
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

/** Assinatura final do checklist: ausente = obrigatória (comportamento antigo); só `false` a dispensa (SPEC onda 3 C). */
export function requiresFinalSignature(schema: { settings?: { require_final_signature?: boolean } | null }): boolean {
  return schema.settings?.require_final_signature !== false;
}

/** Apresentação uma-questão-por-tela (SPEC onda 3 B); ausente ou `sections` = telas por seção como sempre. */
export function isOnePerScreen(schema: { settings?: { presentation?: string } | null }): boolean {
  return schema.settings?.presentation === "one_per_screen";
}
