/**
 * Lógica pura das respostas do checklist: ordem do formulário, filtro de problemas apontados e
 * rótulos de resultado. Sem React nem rede, para ser testada.
 */
import type { Schema } from "../shared/api";
import { humanizeCode } from "../shared/labels";
import type { EditableSchema, ItemDef } from "../cadastros/template-editor/types";

type Item = Schema["ChecklistItem"];

export const ANSWER_LABELS: Record<Schema["Answer"], string> = { ok: "OK", nok: "Não OK", na: "N/A" };

/** Resposta não conforme (problema apontado). */
export function isProblem(item: Pick<Item, "answer">): boolean {
  return item.answer === "nok";
}

/**
 * Itens na ordem do formulário (seção por seção, item por item). Respostas que o formulário não conhece
 * (versão antiga sem schema) ficam ao final, na ordem em que vieram.
 */
export function orderItems<T extends Pick<Item, "section_code" | "item_code">>(items: readonly T[], schema: EditableSchema | undefined): T[] {
  const position = new Map<string, number>();
  let index = 0;
  for (const section of schema?.sections ?? []) {
    for (const def of section.items) position.set(`${section.code}/${def.code}`, index++);
  }
  const keyed = items.map((item, original) => ({ item, original, rank: position.get(`${item.section_code}/${item.item_code}`) ?? Number.MAX_SAFE_INTEGER }));
  keyed.sort((a, b) => a.rank - b.rank || a.original - b.original);
  return keyed.map((entry) => entry.item);
}

/** Aplica o filtro "Filtrar problemas apontados" (só respostas não conformes). */
export function visibleItems<T extends Pick<Item, "answer">>(items: readonly T[], onlyProblems: boolean): T[] {
  return onlyProblems ? items.filter(isProblem) : [...items];
}

/** Texto da pergunta: o rótulo do formulário; sem ele, o código humanizado (nunca "secao/codigo"). */
export function itemLabel(item: Pick<Item, "item_code">, def: Pick<ItemDef, "label"> | undefined): string {
  return def?.label?.trim() || humanizeCode(item.item_code);
}

/** Título do detalhe: nome do formulário, ou "Checklist <placa>". */
export function checklistTitle(summary: { template_name?: string; vehicle_plate?: string }, fallbackId: string): string {
  return summary.template_name?.trim() || `Checklist ${summary.vehicle_plate ?? fallbackId}`;
}
