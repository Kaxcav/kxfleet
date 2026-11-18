import type { CapturedPhoto, InspectionDraft } from "../../types";
import { canAddMore, checkMediaFile, filesOf, mediaLimit } from "./media";
import { flattenItems } from "./path";

// Anexar/remover arquivo de mídia no rascunho (puro): confere tipo, tamanho e media_limit ANTES de aceitar.

/** Devolve o rascunho com o arquivo anexado ao item, ou lança Error com a mensagem para o usuário. */
export function appendMedia(draft: InspectionDraft, file: CapturedPhoto, now: Date = new Date()): InspectionDraft {
  const found = flattenItems(draft.schema).find((entry) => entry.item.code === file.itemCode)?.item;
  // Item desconhecido (rascunho antigo): vale a regra de evidência de imagem.
  const item = found ?? { type: "photo" as const, label: file.itemCode, code: file.itemCode };
  const problem = checkMediaFile(item, { contentType: file.contentType, bytes: file.bytes, ...(file.fileName ? { fileName: file.fileName } : {}) });
  if (problem) throw new Error(problem);
  const own = filesOf(item, draft.photos);
  // Assinatura de item é um só quadro: assinar de novo substitui.
  const base = item.type === "signature" ? draft.photos.filter((photo) => photo.itemCode !== item.code) : draft.photos;
  const current = item.type === "signature" ? 0 : own.length;
  if (found && !canAddMore(found, current)) {
    throw new Error(`O limite de ${mediaLimit(found)} arquivo(s) de “${found.label}” foi atingido.`);
  }
  return { ...draft, photos: [...base, file], updatedAt: now.toISOString() };
}

export function removeMedia(draft: InspectionDraft, fileId: string, now: Date = new Date()): InspectionDraft {
  return { ...draft, photos: draft.photos.filter((photo) => photo.id !== fileId), updatedAt: now.toISOString() };
}
