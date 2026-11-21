export const VEHICLE_DOCUMENT_ACCEPT = "application/pdf,image/jpeg,image/png,image/webp";
export const VEHICLE_DOCUMENT_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;
export const VEHICLE_DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
export const VEHICLE_DOCUMENT_MAX_COUNT = 30;
export const VEHICLE_DOCUMENT_TITLE_MAX_LENGTH = 120;

export const VEHICLE_DOCUMENT_LIMIT_MESSAGE =
  "Este ativo já tem 30 documentos. Exclua um para enviar outro.";
export const VEHICLE_DOCUMENT_UPLOAD_SUCCESS_MESSAGE = "Arquivo vinculado!";
export const VEHICLE_DOCUMENT_DELETE_SUCCESS_MESSAGE = "Arquivo deletado com sucesso!";
export const VEHICLE_DOCUMENT_EMPTY_MESSAGE = "Nenhum documento.";
export const VEHICLE_DOCUMENT_FALLBACK_TITLE = "Sem nome";
export const VEHICLE_DOCUMENT_FALLBACK_DATE = "Sem data";
export const VEHICLE_DOCUMENT_DELETE_CONFIRM_WORD = "EXCLUIR";

export interface VehicleDocumentPresignFile {
  title?: string;
  content_type: string;
  bytes: number;
  sha256: string;
  name: string;
}

/**
 * Valida o título do documento (obrigatório, entre 1 e 120 caracteres após remover espaços nas pontas).
 * Devolve mensagem em português simples ou string vazia quando válido.
 */
export function validateVehicleDocumentTitle(rawTitle: string): string {
  const trimmed = rawTitle.trim();
  if (!trimmed) {
    return "Informe o título do arquivo.";
  }
  if (trimmed.length > VEHICLE_DOCUMENT_TITLE_MAX_LENGTH) {
    return `O título do arquivo deve ter no máximo ${VEHICLE_DOCUMENT_TITLE_MAX_LENGTH} caracteres.`;
  }
  return "";
}

/**
 * Valida um arquivo escolhido para documento do ativo antes do envio.
 * Devolve mensagem em português simples ou string vazia quando válido.
 */
export function vehicleDocumentFileProblem(
  file: { type: string; size: number; name?: string } | null | undefined,
  existingCount: number,
): string {
  if (existingCount >= VEHICLE_DOCUMENT_MAX_COUNT) {
    return VEHICLE_DOCUMENT_LIMIT_MESSAGE;
  }
  if (!file) {
    return "Escolha um arquivo para enviar.";
  }
  if (!(VEHICLE_DOCUMENT_TYPES as readonly string[]).includes(file.type)) {
    return "Envie uma imagem (JPG, PNG ou WebP) ou um PDF.";
  }
  if (file.size <= 0) {
    return "O arquivo está vazio.";
  }
  if (file.size > VEHICLE_DOCUMENT_MAX_BYTES) {
    return "O arquivo passa de 10 MB. Envie um arquivo menor.";
  }
  return "";
}

/**
 * Formata o título de exibição de um documento na tabela, usando "Sem nome" quando ausente.
 */
export function formatVehicleDocumentTitle(doc: {
  title?: string | null;
  original_name?: string | null;
}): string {
  const title = doc.title?.trim();
  if (title) return title;
  const original = doc.original_name?.trim();
  if (original) return original;
  return VEHICLE_DOCUMENT_FALLBACK_TITLE;
}

/**
 * Formata a data de anexo do documento na tabela, usando "Sem data" quando ausente ou inválida.
 */
export function formatVehicleDocumentDate(createdAt: string | null | undefined): string {
  if (!createdAt || !createdAt.trim()) {
    return VEHICLE_DOCUMENT_FALLBACK_DATE;
  }
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) {
    return VEHICLE_DOCUMENT_FALLBACK_DATE;
  }
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function formatVehicleDocumentSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

/**
 * Monta o texto de aviso da janela de confirmação para excluir um documento do ativo.
 */
export function vehicleDocumentDeleteConfirmDescription(title?: string | null): string {
  const label = title?.trim() || VEHICLE_DOCUMENT_FALLBACK_TITLE;
  return `Atenção! Por favor, esteja ciente de que você está prestes a excluir o seguinte arquivo: ${label}. Digite EXCLUIR para confirmar:`;
}

/**
 * Confere se o texto digitado libera a exclusão do documento ("EXCLUIR").
 */
export function canConfirmVehicleDocumentDelete(typed: string, pending = false): boolean {
  if (pending) return false;
  return typed.trim() === VEHICLE_DOCUMENT_DELETE_CONFIRM_WORD;
}

export function buildVehicleDocumentPresignRequest(
  title: string,
  entry: { file: { type: string; size: number; name: string }; sha256: string },
): { title: string; files: VehicleDocumentPresignFile[] } {
  const cleanedTitle = title.trim();
  return {
    title: cleanedTitle,
    files: [
      {
        title: cleanedTitle,
        content_type: entry.file.type,
        bytes: entry.file.size,
        sha256: entry.sha256,
        name: entry.file.name.slice(0, 120),
      },
    ],
  };
}

export async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
