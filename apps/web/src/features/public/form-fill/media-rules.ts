import type { FillFile, FormItem, PublicLimits } from "./types";

// Regras puras de mídia por item. Tipos de conteúdo e tamanhos seguem o que o servidor aceita;
// conferir ANTES de enviar evita upload condenado.

const MIB = 1024 * 1024;

export const DEFAULT_LIMITS: PublicLimits = {
  max_files: 30,
  max_image_bytes: 2 * MIB,
  max_document_bytes: 15 * MIB,
  max_video_bytes: 50 * MIB,
  max_items: 2000,
  max_submit_bytes: MIB,
};

type MediaItem = Pick<FormItem, "type" | "config">;

const DOCUMENT_TYPES: readonly string[] = [
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/xml",
  "application/json",
  "application/zip",
];
const IMAGE_TYPES: readonly string[] = ["image/jpeg", "image/webp"];
const VIDEO_TYPES: readonly string[] = ["video/mp4", "video/quicktime", "video/webm"];
const ALL_TYPES: readonly string[] = [...IMAGE_TYPES, "image/png", ...VIDEO_TYPES, ...DOCUMENT_TYPES];

export function isDocumentType(contentType: string): boolean {
  return DOCUMENT_TYPES.includes(contentType);
}

export function isVideoType(contentType: string): boolean {
  return VIDEO_TYPES.includes(contentType);
}

export function isImageType(contentType: string): boolean {
  return IMAGE_TYPES.includes(contentType) || contentType === "image/png";
}

/** Limite de tamanho por tipo de conteúdo, com os limites devolvidos pelo servidor. */
export function maxBytesFor(contentType: string, limits: PublicLimits = DEFAULT_LIMITS): number {
  if (isVideoType(contentType)) return limits.max_video_bytes;
  return isDocumentType(contentType) ? limits.max_document_bytes : limits.max_image_bytes;
}

/** Tipos aceitos pelo servidor para os arquivos de cada tipo de item. */
export function acceptedContentTypes(item: Pick<FormItem, "type">): readonly string[] {
  switch (item.type) {
    case "signature":
      return ["image/png"];
    case "video":
      return VIDEO_TYPES;
    case "attachment":
      return [...DOCUMENT_TYPES, ...IMAGE_TYPES];
    default:
      return IMAGE_TYPES;
  }
}

/** Valor do atributo `accept` do seletor de arquivo do aparelho (no celular oferece a câmera). */
export function acceptAttribute(item: Pick<FormItem, "type">): string {
  switch (item.type) {
    case "video":
      return "video/mp4,video/quicktime,video/webm,video/*";
    case "attachment":
      return ".txt,.xls,.xlsx,.csv,.pdf,.doc,.docx,.xml,.json,.zip,image/jpeg,image/webp,image/*";
    default:
      return "image/*";
  }
}

const EXTENSIONS: Record<string, string> = {
  txt: "text/plain",
  csv: "text/csv",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xml: "application/xml",
  json: "application/json",
  zip: "application/zip",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  png: "image/png",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  pdf: "application/pdf",
};

/** Descobre o content type pelo MIME informado pelo sistema e, na falta dele, pela extensão. */
export function contentTypeFromFile(mimeType: string | null | undefined, name: string | null | undefined): string | undefined {
  const mime = (mimeType ?? "").toLowerCase().split(";")[0]?.trim() ?? "";
  if (mime === "image/jpg" || mime === "image/pjpeg") return "image/jpeg";
  if (mime === "video/x-m4v") return "video/mp4";
  if (mime === "text/xml") return "application/xml";
  if (mime === "application/x-zip-compressed" || mime === "application/x-zip") return "application/zip";
  if (mime === "application/csv" || mime === "text/x-csv") return "text/csv";
  if (ALL_TYPES.includes(mime)) return mime;
  const extension = fileExtension(name);
  return extension ? EXTENSIONS[extension] : mime || undefined;
}

/** Extensão (sem ponto, minúscula) do nome do arquivo, ou "" quando não há. */
export function fileExtension(name: string | null | undefined): string {
  return (name ?? "").toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
}

export const ATTACHMENT_SIZE_MESSAGE = "Tamanho máximo de 15MB por arquivo excedido!";

export function attachmentFormatMessage(name: string | null | undefined): string {
  return `Formato de arquivo .${fileExtension(name) || "desconhecido"} não permitido!`;
}

function formatBytes(bytes: number): string {
  return bytes >= MIB ? `${Math.round(bytes / MIB)} MB` : `${Math.round(bytes / 1024)} KB`;
}

/**
 * Confere tipo e tamanho de um arquivo candidato. Devolve a mensagem de erro (texto exato da plataforma anterior
 * para anexo) ou undefined.
 */
export function checkMediaFile(
  item: Pick<FormItem, "type" | "label">,
  file: { contentType: string | undefined; bytes: number; name: string },
  limits: PublicLimits = DEFAULT_LIMITS,
): string | undefined {
  if (!file.contentType || !acceptedContentTypes(item).includes(file.contentType)) {
    if (item.type === "attachment") return attachmentFormatMessage(file.name);
    const accepted = item.type === "video" ? "vídeo MP4, MOV ou WebM" : item.type === "signature" ? "assinatura em PNG" : "imagem JPEG ou WebP";
    return `Esse arquivo não é aceito em “${item.label}”. Envie ${accepted}.`;
  }
  if (!(file.bytes > 0)) return "O arquivo está vazio. Escolha outro.";
  const max = maxBytesFor(file.contentType, limits);
  if (file.bytes > max) {
    if (item.type === "attachment" && isDocumentType(file.contentType)) return ATTACHMENT_SIZE_MESSAGE;
    const kind = isVideoType(file.contentType) ? "O vídeo" : "A foto";
    return `${kind} tem ${formatBytes(file.bytes)} e passa do limite de ${formatBytes(max)}.`;
  }
  return undefined;
}

/** Limite de arquivos do item (`media_limit`); undefined = ilimitado. Assinatura é sempre um único quadro. */
export function mediaLimit(item: MediaItem): number | undefined {
  const limit = item.config?.media_limit;
  if (typeof limit === "number" && limit >= 1) return limit;
  return item.type === "signature" ? 1 : undefined;
}

/** Mínimo de arquivos do item (`media_min`); undefined = sem mínimo. Assinatura não tem mínimo. */
export function mediaMin(item: MediaItem): number | undefined {
  if (item.type === "signature") return undefined;
  const min = item.config?.media_min;
  return typeof min === "number" && min >= 1 ? Math.floor(min) : undefined;
}

/** `1 foto` / `N fotos`, `1 vídeo` / `N vídeos`, `1 arquivo` / `N arquivos`. */
export function mediaCountLabel(item: Pick<FormItem, "type">, count: number): string {
  const [one, many] = item.type === "video" ? ["vídeo", "vídeos"] : item.type === "attachment" ? ["arquivo", "arquivos"] : ["foto", "fotos"];
  return `${count} ${count === 1 ? one : many}`;
}

/** "1 foto anexada", "2 vídeos anexados": a contagem com a concordância certa. */
export function mediaAttachedLabel(item: Pick<FormItem, "type">, count: number): string {
  const feminine = item.type !== "video" && item.type !== "attachment";
  return `${mediaCountLabel(item, count)} ${feminine ? "anexada" : "anexado"}${count === 1 ? "" : "s"}`;
}

/** Quantidade mínima (textos da referência: fotos = "anexar", arquivos e vídeos = "enviar"). */
export function mediaMinMessage(item: Pick<FormItem, "type">, min: number): string {
  const verb = item.type === "attachment" || item.type === "video" ? "enviar" : "anexar";
  return `Para prosseguir, você precisa ${verb} ${mediaCountLabel(item, min)}.`;
}

/** Ao tentar passar do limite. */
export function mediaMaxMessage(item: Pick<FormItem, "type">): string {
  if (item.type === "video") return "Você atingiu o número máximo de vídeos. Exclua um ou mais vídeos para anexar novamente.";
  if (item.type === "attachment") return "Você atingiu o número máximo de arquivos. Exclua um ou mais arquivos para anexar novamente.";
  return "Você atingiu o número máximo de fotos. Exclua uma ou mais fotos para anexar novamente.";
}

export function canAddMore(item: MediaItem, current: number): boolean {
  const limit = mediaLimit(item);
  return limit === undefined || current < limit;
}

/** Arquivos do item que contam como anexados (os que falharam no envio não contam). */
export function filesOf(item: Pick<FormItem, "code">, files: readonly FillFile[]): FillFile[] {
  return files.filter((file) => file.itemCode === item.code && file.status !== "error");
}

/** Itens de mídia que exigem arquivo na sequência. */
export function isMediaItem(item: Pick<FormItem, "type">): boolean {
  return item.type === "photo" || item.type === "video" || item.type === "attachment" || item.type === "signature";
}

/** Rótulo curto do que está sendo enviado, para o item. */
export function uploadingLabel(item: Pick<FormItem, "type">): string {
  return item.type === "video" ? "Enviando vídeo..." : item.type === "attachment" ? "Enviando arquivo..." : "Enviando foto...";
}

/** Tipos de arquivo que a compressão no navegador consegue refazer em JPEG. */
export function canRecompress(contentType: string | undefined, item: Pick<FormItem, "type">): boolean {
  if (item.type === "video" || item.type === "signature") return false;
  if (item.type === "attachment" && contentType !== undefined && !contentType.startsWith("image/")) return false;
  return contentType === undefined || contentType.startsWith("image/");
}

export interface ScalePlan {
  width: number;
  height: number;
}

/** Reduz proporcionalmente para que o maior lado caiba em `maxEdge` (não amplia). */
export function planScale(width: number, height: number, maxEdge: number): ScalePlan {
  const longest = Math.max(width, height);
  if (longest <= maxEdge || longest === 0) return { width, height };
  const ratio = maxEdge / longest;
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) };
}

/** Sequência de tentativas (lado maior, qualidade) para a foto caber no limite. */
export const COMPRESSION_STEPS: readonly { maxEdge: number; quality: number }[] = [
  { maxEdge: 2048, quality: 0.85 },
  { maxEdge: 1600, quality: 0.75 },
  { maxEdge: 1280, quality: 0.65 },
  { maxEdge: 1024, quality: 0.55 },
  { maxEdge: 800, quality: 0.5 },
];
