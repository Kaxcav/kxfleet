/**
 * "Adicionar várias questões": transforma o texto colado (uma questão por linha, de planilha ou Word)
 * em questões do editor. Tudo aqui é função pura.
 */
import { slugifyCode } from "./codes";
import { canResultNok, isConformity } from "./item-type-meta";
import { changeItemType, editorId, flatItems, newItem } from "./schema";
import type { EditorItem, EditorSection, ItemDef, ItemType } from "./types";

export const MAX_BULK_LINES = 200;
/** Limite de tamanho do nome de uma questão (bem abaixo do limite do servidor). */
export const MAX_BULK_LABEL_LENGTH = 500;

/** Tipos oferecidos na caixa (os que não pedem configuração extra para ficarem prontos). */
export const BULK_TYPES: { value: ItemType; label: string }[] = [
  { value: "single_choice", label: "Sim – Não" },
  { value: "ok_nok", label: "OK / Não OK" },
  { value: "ok_nok_na", label: "OK / Não OK / N/A" },
  { value: "text", label: "Resposta curta" },
  { value: "long_text", label: "Texto longo" },
  { value: "number", label: "Numérico" },
  { value: "decimal", label: "Valores decimais" },
  { value: "photo", label: "Foto" },
  { value: "video", label: "Vídeo" },
  { value: "attachment", label: "Arquivo" },
  { value: "signature", label: "Assinatura" },
  { value: "date_only", label: "Data" },
  { value: "date_time", label: "Data e hora" },
  { value: "time_only", label: "Hora" },
  { value: "rating", label: "Avaliação" },
];

export type AttentionChoice = "none" | "no" | "yes";

export interface BulkModel {
  type: ItemType;
  required: boolean;
  /** Só vale em "Sim – Não": qual opção marca atenção. */
  attention: AttentionChoice;
  /** "Exigir foto se reprovado" (Sim – Não com atenção, OK / Não OK). */
  photoOnFail: boolean;
}

export const DEFAULT_BULK_MODEL: BulkModel = { type: "single_choice", required: true, attention: "none", photoOnFail: false };

/** O tipo tem as opções "Sim" e "Não" (e portanto escolhe qual delas marca atenção)? */
export const hasYesNoOptions = (type: ItemType): boolean => type === "single_choice";
/** "Exigir foto se reprovado" faz sentido para este tipo? */
export const canRequirePhotoOnFail = (type: ItemType): boolean => hasYesNoOptions(type) || isConformity(type);

// Número + "." ou ")", letra + ")", traço, asterisco ou bolinha, sempre seguidos de espaço ou do fim da linha (bolinha dispensa o espaço).
const LIST_MARKER = /^(?:(?:\d{1,3}[.)]|[a-zA-Z]\)|[-–—*])(?:\s+|$)|[•·▪●◦]\s*)/u;

/** Tira o marcador de lista do começo da linha (`1.`, `1)`, `-`, `•`, `a)`). */
export function stripListMarker(line: string): string {
  let text = line.trim();
  for (let pass = 0; pass < 2; pass += 1) {
    const next = text.replace(LIST_MARKER, "").trim();
    if (next === text) break;
    text = next;
  }
  return text;
}

export interface BulkParse {
  /** Nomes das questões, na ordem em que foram coladas. */
  labels: string[];
  /** Mensagem clara quando o texto não pode ser usado (limite de linhas, linha grande demais). */
  error?: string;
}

/** Uma questão por linha: ignora linhas vazias, apara espaços, tira marcadores e respeita o limite de 200. */
export function parseBulkText(text: string): BulkParse {
  const labels = text
    .split(/\r\n|\r|\n/u)
    .map((line) => stripListMarker(line).replace(/\s+/gu, " "))
    .filter((line) => line !== "");
  if (labels.length > MAX_BULK_LINES) {
    return { labels: [], error: `São ${labels.length} linhas e o limite é ${MAX_BULK_LINES} por vez. Divida o texto em partes menores e adicione uma de cada vez.` };
  }
  const tooLong = labels.findIndex((label) => label.length > MAX_BULK_LABEL_LENGTH);
  if (tooLong >= 0) return { labels: [], error: `A questão ${tooLong + 1} passa de ${MAX_BULK_LABEL_LENGTH} caracteres. Encurte o texto dessa linha.` };
  return { labels };
}

/** Uma questão pronta (como a que o editor cria) para cada nome, com código único entre `takenCodes`. */
export function buildBulkItems(labels: string[], model: BulkModel, takenCodes: readonly string[]): EditorItem[] {
  const taken = [...takenCodes];
  return labels.map((label): EditorItem => {
    const code = slugifyCode(label, taken);
    if (code) taken.push(code);
    const base: ItemDef = { ...newItem().def, code, label, required: model.required };
    let def = changeItemType(base, model.type);
    if (!canResultNok(model.type)) {
      delete def.photo_required_on_nok;
    } else if (hasYesNoOptions(model.type)) {
      const flagged = model.attention === "none" ? undefined : model.attention === "yes" ? "sim" : "nao";
      def = { ...def, options: def.options?.map((option) => (option.code === flagged ? { ...option, attention: true } : option)) };
      def.photo_required_on_nok = model.photoOnFail && flagged !== undefined;
    } else def.photo_required_on_nok = model.photoOnFail && isConformity(model.type);
    return { id: editorId("item"), def };
  });
}

const isUntouched = (def: ItemDef): boolean => def.label.trim() === "" && def.code.trim() === "" && !def.help_text && (def.options?.length ?? 0) === 0 && !def.config && !def.next_item_code;

export interface BulkAddResult {
  sections: EditorSection[];
  /** Primeira questão criada (para dar foco). */
  firstItemId: string | undefined;
  created: number;
}

/**
 * Coloca as questões ao fim da seção. Se a seção só tem a questão vazia que nasce com ela, essa questão
 * vazia sai (senão o usuário ficaria com uma questão sobrando para apagar).
 */
export function addBulkItems(sections: EditorSection[], sectionId: string, labels: string[], model: BulkModel): BulkAddResult | undefined {
  const section = sections.find((entry) => entry.id === sectionId);
  if (!section || labels.length === 0) return undefined;
  const created = buildBulkItems(labels, model, flatItems(sections).map((item) => item.def.code));
  const kept = section.items.every((item) => isUntouched(item.def)) ? [] : section.items;
  return {
    sections: sections.map((entry) => (entry.id === sectionId ? { ...entry, items: [...kept, ...created] } : entry)),
    firstItemId: created[0]?.id,
    created: created.length,
  };
}
