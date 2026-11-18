import type { ItemType } from "./types";

export interface ItemTypeGroup {
  label: string;
  types: { value: ItemType; label: string }[];
}

export const ITEM_TYPE_GROUPS: ItemTypeGroup[] = [
  { label: "Conformidade", types: [{ value: "ok_nok", label: "OK / Não OK" }, { value: "ok_nok_na", label: "OK / Não OK / N.A." }] },
  { label: "Escolha", types: [{ value: "single_choice", label: "Sim – Não / escolha única" }, { value: "dropdown", label: "Lista" }, { value: "multiple_choice", label: "Múltipla escolha" }] },
  {
    label: "Texto",
    types: [
      { value: "text", label: "Resposta curta" }, { value: "long_text", label: "Texto longo" }, { value: "email_address", label: "E-mail" },
      { value: "scan_code", label: "Ler etiqueta" }, { value: "plate_chassis", label: "Ler placa/chassi" }, { value: "select_plate", label: "Selecionar placa" },
    ],
  },
  {
    label: "Números",
    types: [
      { value: "number", label: "Numérico" }, { value: "decimal", label: "Valores decimais" }, { value: "currency", label: "Moeda" },
      { value: "hour_meter", label: "Horímetro" }, { value: "rating", label: "Avaliação" },
    ],
  },
  { label: "Data", types: [{ value: "date_only", label: "Data" }, { value: "date_time", label: "Data e hora" }, { value: "time_only", label: "Hora" }] },
  { label: "Mídia", types: [{ value: "photo", label: "Foto" }, { value: "video", label: "Vídeo" }, { value: "attachment", label: "Arquivo" }, { value: "signature", label: "Assinatura" }] },
  { label: "Ordem de serviço", types: [{ value: "os_category", label: "Categorias da O.S." }, { value: "os_appointment", label: "Apontamentos da O.S." }] },
  {
    label: "Estrutura",
    types: [
      { value: "intro", label: "Introdução" }, { value: "conclusion", label: "Conclusão" }, { value: "preview", label: "Pré-visualização" },
      { value: "part_items", label: "Itens/peças" }, { value: "change_operation", label: "Mudar operação" },
    ],
  },
];

export const ITEM_TYPE_LABELS: Record<string, string> = Object.fromEntries(ITEM_TYPE_GROUPS.flatMap((group) => group.types.map((t) => [t.value, t.label])));

export const PHOTO_GUIDES: { value: string; label: string }[] = [
  { value: "none", label: "Sem guia" },
  { value: "key", label: "Chave" },
  { value: "document", label: "Documento" },
  { value: "light_spare_tire", label: "Leve – estepe" },
  { value: "heavy_spare_tire", label: "Pesado – estepe" },
  { value: "heavy_front_cabin", label: "Pesado – frente da cabine" },
  { value: "light_front", label: "Leve – frente" },
  { value: "heavy_right_cabin", label: "Pesado – cabine lado direito" },
  { value: "heavy_left_cabin", label: "Pesado – cabine lado esquerdo" },
  { value: "light_right_side", label: "Leve – lado direito" },
  { value: "light_left_side", label: "Leve – lado esquerdo" },
  { value: "heavy_trailer_bumper", label: "Pesado – para-choque da carreta" },
  { value: "light_tire", label: "Leve – pneu" },
  { value: "heavy_back", label: "Pesado – traseira" },
  { value: "light_back", label: "Leve – traseira" },
];

export const RATING_FORMATS: { value: string; label: string }[] = [
  { value: "stars", label: "Estrelas" },
  { value: "heart", label: "Corações" },
  { value: "thumbs_up", label: "Joinha" },
  { value: "numeric_scale", label: "Escala numérica" },
  { value: "emoji", label: "Emojis" },
];

const CONFORMITY: ItemType[] = ["ok_nok", "ok_nok_na"];
const OPTION_TYPES: ItemType[] = ["single_choice", "dropdown", "multiple_choice", "os_category"];
const NUMERIC: ItemType[] = ["number", "decimal", "currency", "hour_meter", "rating"];
const TEXTUAL: ItemType[] = ["text", "long_text", "email_address", "scan_code", "plate_chassis", "select_plate", "date_only", "date_time", "time_only"];

export const isConformity = (t: ItemType): boolean => CONFORMITY.includes(t);
/** Tipos cujas respostas vêm de `options`. */
export const usesOptions = (t: ItemType): boolean => OPTION_TYPES.includes(t);
export const isNumericType = (t: ItemType): boolean => NUMERIC.includes(t);
export const isTextType = (t: ItemType): boolean => TEXTUAL.includes(t);
/** LGPD: só texto, número, foto e assinatura. */
export const supportsConfidential = (t: ItemType): boolean => isNumericType(t) || isTextType(t) || t === "photo" || t === "signature";
/** "Ir para" por opção: só nos tipos de escolha única (a SPEC não permite em múltipla escolha). */
export const supportsOptionJump = (t: ItemType): boolean => t === "single_choice" || t === "dropdown" || t === "os_category";
export const supportsCustomField = (t: ItemType, config?: { use_as_block?: boolean }): boolean =>
  isNumericType(t) || isTextType(t) || t === "single_choice" || t === "dropdown" || (t === "os_category" && !config?.use_as_block);
/** Itens de exibição: não recebem resposta. */
export const isDisplayOnly = (t: ItemType, config?: { use_as_block?: boolean }): boolean =>
  t === "intro" || t === "conclusion" || t === "preview" || (t === "os_category" && config?.use_as_block === true);
/** Tipos que, em alguma configuração, podem resultar em Não OK. */
export const canResultNok = (t: ItemType): boolean => isConformity(t) || usesOptions(t) || t === "os_appointment";
/** Mostra severidade/NC só quando há como virar nok agora (escolha exige opção de atenção). */
export function canResultNokNow(t: ItemType, options: { attention?: boolean }[] | undefined, config?: { use_as_block?: boolean }): boolean {
  if (isConformity(t) || t === "os_appointment") return true;
  if (!usesOptions(t) || (t === "os_category" && config?.use_as_block)) return false;
  return (options ?? []).some((o) => o.attention === true);
}

/** Tipos que aceitam imagem de referência (`guide_image_url`). */
export const supportsGuideImage = (t: ItemType): boolean => t === "photo" || t === "video" || t === "plate_chassis" || t === "intro" || t === "conclusion";

/** Chaves de `config` que pertencem a cada tipo. */
export function configKeysFor(t: ItemType): string[] {
  const keys: string[] = [];
  if (t === "text" || t === "long_text" || t === "scan_code" || t === "plate_chassis" || t === "number") keys.push("min_length", "max_length");
  if (t === "date_only" || t === "date_time") keys.push("block_past_date", "limit_days");
  if (t === "photo" || t === "video" || t === "attachment" || t === "plate_chassis") keys.push("media_limit", "media_min");
  if (t === "photo" || t === "video" || t === "plate_chassis") keys.push("photo_guide");
  if (supportsGuideImage(t)) keys.push("guide_image_url");
  if (t === "rating") keys.push("rating_format", "rating_left_label", "rating_right_label");
  if (t === "dropdown") keys.push("link_label", "link_url");
  if (t === "os_category") keys.push("use_as_block", "fixed_category_code", "resolution", "asset_ref_item_code");
  if (t === "os_appointment") keys.push("appointments", "allow_dynamic_appointments", "note_required_on_nok", "description_enabled");
  if (t === "part_items") keys.push("part_list_code", "part_search");
  return keys;
}

export function slugify(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}
