import { discardDraft, listReferencedMediaUris } from "../../db/database";
import { deleteMediaFiles, listMediaFolderFiles } from "../../lib/mediaFiles";
import { DESCARTAR } from "../../ui/textos";
import { orphanMediaFiles } from "./descartar";

// Orquestração do aparelho para descartar checklist e limpar mídia órfã. A decisão vive em descartar.ts (pura).

/** Descarta o checklist e, depois do commit, apaga do disco os arquivos que só ele usava. Devolve a mensagem de recusa, se houver. */
export async function descartarChecklist(id: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  try {
    const result = await discardDraft(id);
    if (!result.discarded) return { ok: false, reason: result.reason };
    deleteMediaFiles(result.fileUris);
    return { ok: true };
  } catch {
    return { ok: false, reason: DESCARTAR.falha };
  }
}

/**
 * Apaga arquivos da pasta de mídia que nenhum rascunho nem item da fila (de qualquer conta) usa e que passaram da
 * carência. Chamar só em momento seguro: com a conta ativa, depois da fila de envio processar. Nunca lança.
 */
export async function limparMidiaOrfa(now: number = Date.now()): Promise<number> {
  try {
    const referenced = await listReferencedMediaUris();
    const orphans = orphanMediaFiles(listMediaFolderFiles(), referenced, now);
    return orphans.length > 0 ? deleteMediaFiles(orphans) : 0;
  } catch {
    return 0;
  }
}
