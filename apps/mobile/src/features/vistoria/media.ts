import type { CapturedPhoto, PhotoContentType, TemplateItem } from "../../types";

// Regras puras de mídia por item (SPEC onda 2, seções A e E.5). Tipos de conteúdo e tamanhos
// seguem o que o servidor aceita; conferir ANTES de aceitar o arquivo evita upload condenado.

const MIB = 1024 * 1024;

export const MAX_IMAGE_BYTES = 2 * MIB;
export const MAX_PDF_BYTES = 15 * MIB;
/** Todo documento aceito em anexo (SPEC onda 3 E): 15 MiB, o mesmo do PDF. */
export const MAX_DOCUMENT_BYTES = 15 * MIB;
export const MAX_VIDEO_BYTES = 50 * MIB;
export const MAX_VIDEO_SECONDS = 60;

const IMAGE_TYPES: readonly PhotoContentType[] = ["image/jpeg", "image/webp"];

/** Limite de tamanho do servidor por tipo de conteúdo. */
export function maxBytesFor(contentType: PhotoContentType): number {
  switch (contentType) {
    case "video/mp4":
    case "video/quicktime":
      return MAX_VIDEO_BYTES;
    default:
      return isDocumentType(contentType) ? MAX_DOCUMENT_BYTES : MAX_IMAGE_BYTES;
  }
}

const DOCUMENT_TYPES: readonly PhotoContentType[] = [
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

/** Documento (anexo que não é imagem nem vídeo): limite de 15 MiB no servidor. */
export function isDocumentType(contentType: string): boolean {
  return (DOCUMENT_TYPES as readonly string[]).includes(contentType);
}

export function isVideoType(contentType: string): boolean {
  return contentType === "video/mp4" || contentType === "video/quicktime";
}

export function isImageType(contentType: string): boolean {
  return contentType === "image/jpeg" || contentType === "image/webp" || contentType === "image/png";
}

const ALL_TYPES: readonly PhotoContentType[] = ["image/jpeg", "image/webp", "image/png", "video/mp4", "video/quicktime", ...DOCUMENT_TYPES];

export function isKnownContentType(value: string): value is PhotoContentType {
  return (ALL_TYPES as readonly string[]).includes(value);
}

/** Tipos aceitos para os arquivos ligados a um item (tabela da SPEC A). */
export function allowedContentTypes(item: Pick<TemplateItem, "type">): readonly PhotoContentType[] {
  switch (item.type) {
    case "signature":
      return ["image/png"];
    case "video":
      return ["video/mp4", "video/quicktime"];
    case "attachment":
      return ["application/pdf", "image/jpeg", "image/webp"];
    default:
      return IMAGE_TYPES;
  }
}

/**
 * Tipos aceitos no item `attachment` (SPEC onda 3 E): documentos + jpeg/webp. Fica separado de
 * `allowedContentTypes` (que continua com a lista da onda 2) para não mudar quem já a consome.
 */
export const ATTACHMENT_CONTENT_TYPES: readonly PhotoContentType[] = [...DOCUMENT_TYPES, "image/jpeg", "image/webp"];

/** Tipos que o servidor aceita para o item (para `attachment`, a lista ampliada da onda 3). */
export function acceptedContentTypes(item: Pick<TemplateItem, "type">): readonly PhotoContentType[] {
  return item.type === "attachment" ? ATTACHMENT_CONTENT_TYPES : allowedContentTypes(item);
}

const EXTENSIONS: Record<string, PhotoContentType> = {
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
  pdf: "application/pdf",
};

/** Descobre o content type pelo MIME informado pelo sistema e, na falta dele, pela extensão. */
export function contentTypeFromFile(mimeType: string | null | undefined, name: string | null | undefined): PhotoContentType | undefined {
  const mime = (mimeType ?? "").toLowerCase().split(";")[0]?.trim() ?? "";
  if (mime === "image/jpg" || mime === "image/pjpeg") return "image/jpeg";
  if (mime === "video/x-m4v") return "video/mp4";
  if (mime === "text/xml") return "application/xml";
  if (mime === "application/x-zip-compressed" || mime === "application/x-zip") return "application/zip";
  if (mime === "application/csv" || mime === "text/x-csv") return "text/csv";
  if (isKnownContentType(mime)) return mime;
  const extension = (name ?? "").toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  return extension ? EXTENSIONS[extension] : undefined;
}

/** Extensão (sem ponto, minúscula) do nome do arquivo, ou "" quando não há. */
export function fileExtension(name: string | null | undefined): string {
  return (name ?? "").toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
}

/** Mensagem exata da plataforma anterior para anexo de formato recusado (`.xxx` = extensão do arquivo). */
export function attachmentFormatMessage(name: string | null | undefined): string {
  return `Formato de arquivo .${fileExtension(name) || "desconhecido"} não permitido!`;
}

/** Mensagem exata da plataforma anterior para anexo acima de 15 MiB. */
export const ATTACHMENT_SIZE_MESSAGE = "Tamanho máximo de 15MB por arquivo excedido!";

/** Extensão de arquivo para o content type (nome do arquivo copiado para o app). */
export function extensionFor(contentType: PhotoContentType): string {
  switch (contentType) {
    case "text/plain": return "txt";
    case "text/csv": return "csv";
    case "application/vnd.ms-excel": return "xls";
    case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": return "xlsx";
    case "application/msword": return "doc";
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document": return "docx";
    case "application/xml": return "xml";
    case "application/json": return "json";
    case "application/zip": return "zip";
    case "image/jpeg": return "jpg";
    case "image/webp": return "webp";
    case "image/png": return "png";
    case "video/mp4": return "mp4";
    case "video/quicktime": return "mov";
    default: return "pdf";
  }
}

function formatBytes(bytes: number): string {
  return bytes >= MIB ? `${Math.round(bytes / MIB)} MiB` : `${Math.round(bytes / 1024)} KiB`;
}

/**
 * Confere tipo e tamanho de um arquivo candidato a evidência do item. Devolve a mensagem de erro ou undefined.
 * Com `fileName` e item `attachment`, a recusa de formato usa o texto exato da plataforma anterior
 * (`Formato de arquivo .xxx não permitido!`); o excesso de 15 MiB em documento, `Tamanho máximo de 15MB por arquivo excedido!`.
 * Sem `fileName` valem as mensagens da onda 2.
 */
export function checkMediaFile(
  item: Pick<TemplateItem, "type" | "label">,
  file: { contentType: PhotoContentType | undefined; bytes: number; fileName?: string },
): string | undefined {
  if (!file.contentType || !acceptedContentTypes(item).includes(file.contentType)) {
    if (item.type === "attachment" && file.fileName) return attachmentFormatMessage(file.fileName);
    const accepted = item.type === "attachment" ? "documento (PDF, planilha, texto, ZIP etc.) ou imagem (JPEG/WebP)" : item.type === "video" ? "vídeo MP4 ou MOV" : item.type === "signature" ? "assinatura em PNG" : "imagem JPEG ou WebP";
    return `Formato não aceito em “${item.label}”. Envie ${accepted}.`;
  }
  if (!(file.bytes > 0)) return "O arquivo está vazio.";
  const max = maxBytesFor(file.contentType);
  if (file.bytes > max) {
    if (item.type === "attachment" && file.fileName && isDocumentType(file.contentType)) return ATTACHMENT_SIZE_MESSAGE;
    const kind = isVideoType(file.contentType) ? "O vídeo" : file.contentType === "application/pdf" ? "O PDF" : file.contentType === "image/png" ? "A assinatura" : "A foto";
    return `${kind} tem ${formatBytes(file.bytes)} e excede o limite de ${formatBytes(max)}.`;
  }
  return undefined;
}

/** Limite de arquivos do item (`media_limit`); undefined = ilimitado. */
export function mediaLimit(item: Pick<TemplateItem, "type" | "config">): number | undefined {
  const limit = item.config?.media_limit;
  if (typeof limit === "number" && limit >= 1) return limit;
  // Assinatura é sempre um único quadro; o limite do contrato não vale para ela.
  return item.type === "signature" ? 1 : undefined;
}

/** Mínimo de arquivos do item (`media_min`); undefined = sem mínimo. Assinatura não tem mínimo. */
export function mediaMin(item: Pick<TemplateItem, "type" | "config">): number | undefined {
  if (item.type === "signature") return undefined;
  const min = item.config?.media_min;
  return typeof min === "number" && min >= 1 ? Math.floor(min) : undefined;
}

/** `1 foto` / `N fotos`, `1 vídeo` / `N vídeos`, `1 arquivo` / `N arquivos`. */
export function mediaCountLabel(item: Pick<TemplateItem, "type">, count: number): string {
  const [one, many] = item.type === "video" ? ["vídeo", "vídeos"] : item.type === "attachment" ? ["arquivo", "arquivos"] : ["foto", "fotos"];
  return `${count} ${count === 1 ? one : many}`;
}

/** Quantidade mínima (textos da referência: fotos = "anexar", arquivos = "enviar"; vídeo segue "enviar"). */
export function mediaMinMessage(item: Pick<TemplateItem, "type">, min: number): string {
  const verb = item.type === "attachment" || item.type === "video" ? "enviar" : "anexar";
  return `Para prosseguir, você precisa ${verb} ${mediaCountLabel(item, min)}.`;
}

/** Ao tentar passar do limite (diálogo `Ok` na plataforma anterior). */
export function mediaMaxMessage(item: Pick<TemplateItem, "type">): string {
  if (item.type === "video") return "Você atingiu o número máximo de vídeos. Exclua um ou mais vídeos para anexar novamente.";
  if (item.type === "attachment") return "Você atingiu o número máximo de arquivos. Exclua um ou mais arquivos para anexar novamente.";
  return "Você atingiu o número máximo de fotos. Exclua uma ou mais fotos para anexar novamente.";
}

export function canAddMore(item: Pick<TemplateItem, "type" | "config">, current: number): boolean {
  const limit = mediaLimit(item);
  return limit === undefined || current < limit;
}

/** Arquivos de um item entre os arquivos do rascunho. */
export function filesOf(item: Pick<TemplateItem, "code">, files: readonly CapturedPhoto[]): CapturedPhoto[] {
  return files.filter((file) => file.itemCode === item.code);
}

/** Itens de mídia que exigem evidência na sequência (o cartão do item pede o arquivo). */
export function isMediaItem(item: Pick<TemplateItem, "type">): boolean {
  return item.type === "photo" || item.type === "video" || item.type === "attachment" || item.type === "signature";
}

/** Erro de validação de mídia: obrigatório exige >=1 arquivo; `media_limit` vale também em plate_chassis. */
export function mediaError(item: TemplateItem, files: readonly CapturedPhoto[]): string | undefined {
  const own = filesOf(item, files);
  const min = mediaMin(item);
  if (min !== undefined && (isMediaItem(item) || item.type === "plate_chassis")) {
    // Obrigatório: precisa de >= media_min. Opcional: sem arquivo passa; com algum e menos que o mínimo, erro.
    const required = isMediaItem(item) && item.required !== false;
    if ((required || own.length > 0) && own.length < min) return mediaMinMessage(item, min);
  }
  if (isMediaItem(item) && item.required !== false && own.length === 0) {
    if (item.type === "signature") return `Colete a assinatura em “${item.label}”.`;
    if (item.type === "video") return `Grave o vídeo de “${item.label}”.`;
    if (item.type === "attachment") return `Anexe um arquivo em “${item.label}”.`;
    return `Tire ao menos uma foto de “${item.label}”.`;
  }
  const limit = mediaLimit(item);
  if (limit !== undefined && own.length > limit) return `“${item.label}” aceita no máximo ${limit} arquivo(s).`;
  for (const file of own) {
    const problem = checkMediaFile(item, file);
    // Foto de evidência (NOK) em item que não é de mídia segue a regra de imagem; só confere item de mídia/plate_chassis.
    if (problem && (isMediaItem(item) || item.type === "plate_chassis")) return problem;
  }
  return undefined;
}

/** Guias de enquadramento (`photo_guide`): legenda em pt-BR e proporção do contorno. */
export const PHOTO_GUIDES: Readonly<Record<string, { caption: string; aspect: number }>> = {
  key: { caption: "Chave do veículo", aspect: 1.2 },
  document: { caption: "Documento do veículo", aspect: 0.72 },
  light_spare_tire: { caption: "Estepe (veículo leve)", aspect: 1 },
  heavy_spare_tire: { caption: "Estepe (veículo pesado)", aspect: 1 },
  heavy_front_cabin: { caption: "Frente da cabine", aspect: 1.5 },
  light_front: { caption: "Frente do veículo", aspect: 1.6 },
  heavy_right_cabin: { caption: "Lateral direita da cabine", aspect: 1.5 },
  heavy_left_cabin: { caption: "Lateral esquerda da cabine", aspect: 1.5 },
  light_right_side: { caption: "Lateral direita do veículo", aspect: 2.2 },
  light_left_side: { caption: "Lateral esquerda do veículo", aspect: 2.2 },
  heavy_trailer_bumper: { caption: "Para-choque da carreta", aspect: 2.4 },
  light_tire: { caption: "Pneu", aspect: 1 },
  heavy_back: { caption: "Traseira do veículo", aspect: 1.5 },
  light_back: { caption: "Traseira do veículo", aspect: 1.6 },
};

/** Guia da câmera do item; undefined quando não há guia (`none`, ausente ou valor desconhecido). */
export function photoGuideFor(item: Pick<TemplateItem, "config">): { code: string; caption: string; aspect: number } | undefined {
  const code = item.config?.photo_guide;
  if (!code || code === "none") return undefined;
  const guide = PHOTO_GUIDES[code];
  return guide ? { code, ...guide } : undefined;
}
