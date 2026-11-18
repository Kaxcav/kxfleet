import type { FormItem, FormSchema, FormSection } from "./types";

/** Sentinela de encerramento do caminho (SPEC de paridade §3). */
export const END = "$end";

/** item_code -> códigos de opção escolhidos (value_options). */
export type PathAnswers = Readonly<Record<string, readonly string[] | undefined>>;

export interface FlatItem {
  item: FormItem;
  section: FormSection;
  sectionIndex: number;
}

/** Todos os itens na ordem do schema (seções em ordem, itens em ordem). */
export function flattenItems(schema: FormSchema): FlatItem[] {
  return schema.sections.flatMap((section, sectionIndex) => section.items.map((item) => ({ item, section, sectionIndex })));
}

const CHOICE_JUMP_TYPES = new Set(["single_choice", "dropdown", "os_category"]);

/**
 * Caminho condicional: algoritmo ÚNICO (o servidor aplica o mesmo e recusa resposta fora dele).
 * O salto do ITEM vence o da opção; `$end` encerra; alvo inexistente ou não posterior é ignorado.
 */
export function reachableItems(schema: FormSchema, answers: PathAnswers): string[] {
  const flat = flattenItems(schema).map((entry) => entry.item);
  const indexByCode = new Map<string, number>();
  flat.forEach((item, index) => {
    if (!indexByCode.has(item.code)) indexByCode.set(item.code, index);
  });
  const visited: string[] = [];
  let i = 0;
  while (i < flat.length) {
    const item = flat[i];
    if (!item) break;
    visited.push(item.code);
    let target = item.next_item_code ?? "";
    const chosen = answers[item.code];
    if (target === "" && CHOICE_JUMP_TYPES.has(item.type) && chosen?.length === 1) {
      const option = item.options?.find((candidate) => candidate.code === chosen[0]);
      if (option?.next_item_code) target = option.next_item_code;
    }
    if (target === END) break;
    if (target !== "") {
      const j = indexByCode.get(target);
      if (j !== undefined && j > i) {
        i = j;
        continue;
      }
    }
    i += 1;
  }
  return visited;
}

/** Mapa item_code -> value_options a partir das respostas em edição. */
export function pathAnswersOf(answers: Readonly<Record<string, { valueOptions?: string[] } | undefined>>): Record<string, readonly string[]> {
  const result: Record<string, readonly string[]> = {};
  for (const [code, answer] of Object.entries(answers)) {
    if (answer?.valueOptions) result[code] = answer.valueOptions;
  }
  return result;
}
