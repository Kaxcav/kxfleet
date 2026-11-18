import type { DraftStatus, InspectionDraft } from "../../types";
import { DESCARTAR } from "../../ui/textos";

// Descartar um checklist em andamento e limpar a mídia órfã. Módulo PURO (sem react-native, banco ou disco):
// decide "pode descartar?", "quais arquivos apagar" e "quais arquivos são órfãos"; a operação fica em database.ts
// e a camada de aparelho em lib/mediaFiles.ts.

/** Resultado de "pode descartar?". `reason` já vem em português para mostrar ao usuário. */
export type DiscardDecision = { allowed: true } | { allowed: false; reason: string };

/**
 * Só rascunho que NUNCA foi enfileirado para envio pode ser descartado. Esperando para enviar, enviando,
 * enviado ou recusado ficam de fora (o recusado tem "Corrigir e enviar de novo"). Existir linha na fila de
 * envio já basta para recusar, mesmo que o estado do rascunho esteja desatualizado.
 */
export function discardDecision(status: DraftStatus | undefined, hasOutboxEntry: boolean): DiscardDecision {
  if (status === undefined) return { allowed: false, reason: DESCARTAR.jaNaoExiste };
  if (status === "synced") return { allowed: false, reason: DESCARTAR.recusaEnviado };
  if (status === "rejected") return { allowed: false, reason: DESCARTAR.recusaRecusado };
  if (hasOutboxEntry || status === "queued" || status === "syncing" || status === "failed") {
    return { allowed: false, reason: DESCARTAR.recusaNaFila };
  }
  return { allowed: true };
}

/** Normaliza o endereço para comparar (ignora `file://`, `%20` e barra duplicada). */
export function normalizeUri(uri: string): string {
  const value = decodeOrKeep(uri.trim());
  return value.replace(/^file:\/\//i, "").replace(/\/{2,}/g, "/");
}

/** Decodifica `%20` e afins; endereço com `%` solto é devolvido como veio. */
function decodeOrKeep(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Arquivo gravado no aparelho (não é imagem embutida `data:` nem endereço remoto). */
export function isLocalFileUri(uri: string): boolean {
  const value = uri.trim().toLowerCase();
  if (!value) return false;
  return value.startsWith("file:") || value.startsWith("/");
}

/** Endereços dos arquivos locais que o rascunho usa (fotos, vídeos, anexos e assinatura), sem repetição. */
export function localMediaUris(draft: Pick<InspectionDraft, "photos" | "signature">): string[] {
  const found = new Set<string>();
  for (const photo of draft.photos) if (isLocalFileUri(photo.uri)) found.add(photo.uri);
  if (draft.signature && isLocalFileUri(draft.signature.uri)) found.add(draft.signature.uri);
  return [...found];
}

/**
 * Arquivos que podem ser apagados junto com o rascunho: os dele que nenhum outro registro referencia
 * (checklists gerados por "replicar por placa", correções de recusados e a fila de envio compartilham o mesmo arquivo).
 */
export function filesToDeleteOnDiscard(draft: Pick<InspectionDraft, "photos" | "signature">, referencedElsewhere: Iterable<string>): string[] {
  const keep = new Set<string>();
  for (const uri of referencedElsewhere) keep.add(normalizeUri(uri));
  return localMediaUris(draft).filter((uri) => !keep.has(normalizeUri(uri)));
}

/** Um arquivo na pasta de mídia do aplicativo. `modifiedAt` em ms; ausente = desconhecido. */
export interface MediaFileOnDisk {
  uri: string;
  modifiedAt?: number | undefined;
}

/** Carência: arquivo recém-copiado pode ainda não ter chegado ao rascunho (foto/vídeo sendo anexado agora). */
export const ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000;

/**
 * Arquivos da pasta de mídia que não pertencem a nenhum rascunho nem item da fila de envio (de qualquer conta
 * neste aparelho). Só entram os que passaram da carência; data de modificação desconhecida NUNCA vira órfão.
 */
export function orphanMediaFiles(
  onDisk: readonly MediaFileOnDisk[],
  referenced: Iterable<string>,
  now: number,
  graceMs: number = ORPHAN_GRACE_MS,
): string[] {
  // Compara pelo NOME do arquivo, não pelo endereço inteiro: os arquivos da pasta de mídia têm
  // nome único (uuid) e o endereço pode vir escrito de formas diferentes pelo sistema
  // (`file:/`, `file:///`, prefixo de volume). Errar para o lado de NÃO apagar é o único erro
  // aceitável aqui: apagar mídia de checklist ainda não enviado é perda de trabalho de campo.
  const used = new Set<string>();
  for (const uri of referenced) used.add(mediaFileName(uri));
  return onDisk
    .filter((file) => file.modifiedAt !== undefined && Number.isFinite(file.modifiedAt) && now - file.modifiedAt >= graceMs)
    .filter((file) => !used.has(mediaFileName(file.uri)))
    .map((file) => file.uri);
}

/** Nome do arquivo (última parte do endereço), em minúsculas, para comparar mídia local. */
export function mediaFileName(uri: string): string {
  const path = normalizeUri(uri).split(/[?#]/)[0] ?? "";
  const parts = path.split("/").filter(Boolean);
  return (parts[parts.length - 1] ?? "").toLowerCase();
}
