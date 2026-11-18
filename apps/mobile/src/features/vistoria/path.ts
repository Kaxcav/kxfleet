import type { TemplateItem, TemplateSchema, TemplateSection } from "../../types";

/** Sentinela de encerramento do caminho (SPEC §3). */
export const END = "$end";

/** item_code -> códigos de opção escolhidos (value_options). */
export type PathAnswers = Readonly<Record<string, readonly string[] | undefined>>;

export interface FlatItem {
  item: TemplateItem;
  section: TemplateSection;
  sectionIndex: number;
}

/** Todos os itens na ordem do schema (seções em ordem, itens em ordem). */
export function flattenItems(schema: TemplateSchema): FlatItem[] {
  return schema.sections.flatMap((section, sectionIndex) => section.items.map((item) => ({ item, section, sectionIndex })));
}

const CHOICE_JUMP_TYPES = new Set(["single_choice", "dropdown", "os_category"]);

/** Algoritmo único do caminho condicional (SPEC §3); Go e TS devem dar o mesmo resultado. */
export function reachableItems(schema: TemplateSchema, answers: PathAnswers): string[] {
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
    // O salto do ITEM vence o da opção escolhida (regra da plataforma anterior):
    // a opção só decide quando o item não tem salto próprio.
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

/** Próxima seção (depois de `from`) com ao menos um item alcançável, ou -1 para finalizar. */
export function nextReachableSection(schema: TemplateSchema, reachable: ReadonlySet<string>, from: number): number {
  for (let index = from + 1; index < schema.sections.length; index += 1) {
    if (schema.sections[index]?.items.some((item) => reachable.has(item.code))) return index;
  }
  return -1;
}

/** Seção anterior (antes de `from`) com ao menos um item alcançável, ou -1. */
export function previousReachableSection(schema: TemplateSchema, reachable: ReadonlySet<string>, from: number): number {
  for (let index = from - 1; index >= 0; index -= 1) {
    if (schema.sections[index]?.items.some((item) => reachable.has(item.code))) return index;
  }
  return -1;
}

/** Monta o mapa item_code -> value_options a partir das respostas do rascunho. */
export function draftPathAnswers(answers: Readonly<Record<string, { itemCode: string; valueOptions?: string[] }>>): Record<string, readonly string[]> {
  const result: Record<string, readonly string[]> = {};
  for (const answer of Object.values(answers)) {
    if (answer.valueOptions) result[answer.itemCode] = answer.valueOptions;
  }
  return result;
}
