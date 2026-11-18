import { isKnownContentType, maxBytesFor } from "../features/vistoria/media";
import type { PhotoQueueEntry } from "../types";

// Decisões puras da fila de upload para os tipos e tamanhos novos (vídeo, PDF, PNG de assinatura).

/** Defesa final antes do presign: tipo conhecido e tamanho dentro do limite do servidor para o tipo. */
export function queueEntryProblem(entry: Pick<PhotoQueueEntry, "contentType" | "bytes">): string | undefined {
  if (!isKnownContentType(entry.contentType)) return `Tipo de arquivo não suportado para envio (${entry.contentType}).`;
  if (!(entry.bytes > 0)) return "O arquivo está vazio.";
  const max = maxBytesFor(entry.contentType);
  if (entry.bytes > max) return `O arquivo excede o limite de ${Math.round(max / (1024 * 1024))} MiB para este tipo.`;
  return undefined;
}

/**
 * Como ler o arquivo no PUT:
 * - `data:` (fotos e assinaturas, já pequenas e em base64 no rascunho): Blob em memória;
 * - qualquer outro URI (file:/content: — vídeo, PDF, imagens escolhidas): envio nativo em streaming
 *   a partir do arquivo, sem carregar os bytes na memória do JS.
 */
export function uploadStrategy(uri: string): "blob" | "file" {
  return uri.startsWith("data:") ? "blob" : "file";
}
