import type { Schema } from "../shared/api";
import type { EditableSchema, ItemDef } from "../cadastros/template-editor/types";
import { readSettings } from "../cadastros/template-editor/settings";
import { humanizeCode } from "../shared/labels";

type AnySchema = Schema["TemplateSchema"] | EditableSchema;

/** Definições de item da versão do checklist, por "secao/item" (para rótulos de opções e apontamentos). */
export function itemDefsFrom(schema: AnySchema | undefined): Map<string, ItemDef> {
  const defs = new Map<string, ItemDef>();
  for (const section of (schema as EditableSchema | undefined)?.sections ?? []) for (const item of section.items) defs.set(`${section.code}/${item.code}`, item);
  return defs;
}

export interface HeaderEntry {
  code: string;
  label: string;
  value: string;
}

/**
 * Campos de cabeçalho respondidos: rótulo vindo de `settings.header_fields` (na ordem do formulário);
 * respostas de códigos que o schema não conhece aparecem ao final, com o código como rótulo.
 */
export function headerEntries(schema: AnySchema | undefined, values: Record<string, string> | undefined): HeaderEntry[] {
  if (!values) return [];
  const fields = schema ? (readSettings(schema as unknown as Record<string, unknown>).header_fields ?? []) : [];
  const known = fields.filter((field) => values[field.code] !== undefined).map((field) => ({ code: field.code, label: field.label || field.code, value: values[field.code] ?? "" }));
  const knownCodes = new Set(fields.map((field) => field.code));
  const extra = Object.entries(values).filter(([code]) => !knownCodes.has(code)).map(([code, value]) => ({ code, label: code, value }));
  return [...known, ...extra].filter((entry) => entry.value.trim() !== "");
}

const IMAGE_TYPES = new Set(["image/jpeg", "image/webp"]);
const VIDEO_TYPES = new Set(["video/mp4", "video/quicktime", "video/webm"]);

/** Tipos de documento aceitos em itens attachment (além do PDF) e o nome mostrado ao usuário. */
const DOCUMENT_LABELS: Record<string, string> = {
  "application/pdf": "PDF",
  "text/plain": "texto",
  "text/csv": "planilha CSV",
  "application/vnd.ms-excel": "planilha",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "planilha",
  "application/msword": "documento",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "documento",
  "application/xml": "XML",
  "application/json": "JSON",
  "application/zip": "arquivo compactado",
};

export interface MediaGroup<P> {
  code: string;
  label: string;
  files: P[];
}

/**
 * Vídeos, arquivos e assinaturas enviados em questões que só recebem mídia. Essas questões não geram
 * linha em "Respostas" (não há valor a mostrar), então o que foi enviado nelas não aparecia em lugar
 * nenhum do detalhe. Fotos ficam de fora: já estão no carrossel "Fotos". Sai na ordem do formulário,
 * com o enunciado da questão como título.
 */
export function mediaOnlyGroups<P extends { item_code?: string | null; content_type: string }>(
  files: readonly P[], answeredCodes: ReadonlySet<string>, schema: AnySchema | undefined,
): MediaGroup<P>[] {
  const order: string[] = [];
  const labels = new Map<string, string>();
  for (const section of (schema as EditableSchema | undefined)?.sections ?? []) {
    for (const item of section.items) {
      order.push(item.code);
      labels.set(item.code, item.label?.trim() ?? "");
    }
  }
  const groups = new Map<string, P[]>();
  for (const file of files) {
    const code = file.item_code ?? "";
    const kind = mediaKind(file.content_type);
    if (code === "" || answeredCodes.has(code) || kind === undefined || kind === "image") continue;
    groups.set(code, [...(groups.get(code) ?? []), file]);
  }
  const rank = (code: string) => { const index = order.indexOf(code); return index < 0 ? Number.MAX_SAFE_INTEGER : index; };
  return [...groups.entries()]
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([code, grouped]) => ({ code, label: labels.get(code) || humanizeCode(code), files: grouped }));
}

export type MediaKind = "image" | "video" | "pdf" | "document" | "signature";

/** Nome do tipo de documento ("PDF", "planilha", "documento", "texto", "arquivo compactado"…). */
export const documentLabel = (contentType: string): string => DOCUMENT_LABELS[contentType] ?? "arquivo";

/** Como exibir cada evidência: foto (miniatura), vídeo (player), PDF/documento (link) ou assinatura (imagem). */
export function mediaKind(contentType: string): MediaKind | undefined {
  if (IMAGE_TYPES.has(contentType)) return "image";
  if (VIDEO_TYPES.has(contentType)) return "video";
  if (contentType === "application/pdf") return "pdf";
  if (contentType in DOCUMENT_LABELS) return "document";
  if (contentType === "image/png") return "signature";
  return undefined;
}
