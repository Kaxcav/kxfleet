import type { Schema } from "../shared/api";
import type { EditableSchema } from "../cadastros/template-editor/types";
import { humanizeCode } from "../shared/labels";
import { mediaKind } from "./template-labels";

type Hidden = Schema["HiddenMedia"];
type Photo = Schema["ChecklistPhoto"];

/** Quantos arquivos sigilosos a questão tem escondidos (0 quando nenhum). */
export function hiddenCount(hidden: readonly Hidden[] | undefined, itemCode: string): number {
  return (hidden ?? []).filter((entry) => entry.item_code === itemCode).reduce((total, entry) => total + entry.count, 0);
}

/** "1 arquivo sigiloso" ou "N arquivos sigilosos". */
export function hiddenCountLabel(count: number): string {
  return count === 1 ? "1 arquivo sigiloso" : `${count} arquivos sigilosos`;
}

export interface HiddenGroup {
  code: string;
  label: string;
  count: number;
}

/**
 * Questões sigilosas que só têm arquivos (foto, vídeo, anexo ou assinatura) e por isso não têm linha em
 * "Respostas". Saem na ordem do formulário, com o enunciado da questão como nome.
 */
export function hiddenOnlyGroups(
  hidden: readonly Hidden[] | undefined, answeredCodes: ReadonlySet<string>, schema: Schema["TemplateSchema"] | EditableSchema | undefined,
): HiddenGroup[] {
  const order: string[] = [];
  const labels = new Map<string, string>();
  for (const section of (schema as EditableSchema | undefined)?.sections ?? []) {
    for (const item of section.items) {
      order.push(item.code);
      labels.set(item.code, item.label?.trim() ?? "");
    }
  }
  const counts = new Map<string, number>();
  for (const entry of hidden ?? []) {
    if (answeredCodes.has(entry.item_code)) continue;
    counts.set(entry.item_code, (counts.get(entry.item_code) ?? 0) + entry.count);
  }
  const rank = (code: string) => { const index = order.indexOf(code); return index < 0 ? Number.MAX_SAFE_INTEGER : index; };
  return [...counts.entries()]
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([code, count]) => ({ code, label: labels.get(code) || humanizeCode(code), count }));
}

/** Arquivos revelados: imagem e assinatura viram miniatura; vídeo e anexo viram link. */
export function splitRevealedFiles(files: readonly Photo[]): { thumbs: Photo[]; links: Photo[] } {
  const thumbs: Photo[] = [];
  const links: Photo[] = [];
  for (const file of files) {
    if (!file.url) continue;
    const kind = mediaKind(file.content_type);
    if (kind === "image" || kind === "signature") thumbs.push(file);
    else links.push(file);
  }
  return { thumbs, links };
}
