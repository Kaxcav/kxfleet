import type { DraftAnswer, TemplateItem } from "../../types";
import { deriveAnswer } from "./answers";

type TemplateOptionDef = NonNullable<TemplateItem["options"]>[number];

// Decisões puras da apresentação de escolhas no fluxo "uma questão por tela" (SPEC onda 3 B).

/** Atraso do auto-avanço depois do toque (ms). */
export const AUTO_ADVANCE_DELAY_MS = 100;

type ChoiceLike = Pick<TemplateItem, "type" | "options">;

/**
 * Sim/Não e afins: single_choice com EXATAMENTE 2 opções vira dois botões grandes lado a lado.
 * A opção de atenção (a primeira, se houver) fica à ESQUERDA, em cor de aviso; sem nenhuma de atenção,
 * a SEGUNDA opção fica à esquerda. Para Sim/Não isso dá `Não` à esquerda e `Sim` à direita.
 */
export function twoButtonLayout(item: ChoiceLike): { left: TemplateOptionDef; right: TemplateOptionDef; leftIsWarning: boolean } | undefined {
  const options = item.options ?? [];
  const [first, second] = options;
  if (item.type !== "single_choice" || options.length !== 2 || !first || !second) return undefined;
  const attention = options.find((option) => option.attention);
  if (attention) return { left: attention, right: attention === first ? second : first, leftIsWarning: true };
  return { left: second, right: first, leftIsWarning: false };
}

/**
 * Tocar na opção confirma e avança sozinho? single_choice de até 2 opções e dropdown, sim; multiple_choice
 * e as demais, não. `nowSelected` = o toque deixou a opção marcada (tocar de novo no dropdown desmarca e não avança).
 */
export function autoAdvances(item: ChoiceLike, nowSelected = true): boolean {
  if (!nowSelected) return false;
  const count = item.options?.length ?? 0;
  if (item.type === "single_choice") return count > 0 && count <= 2;
  return item.type === "dropdown";
}

/** Dropdown: tocar na opção já escolhida desmarca; senão, escolhe só ela. */
export function toggleSingle(chosen: readonly string[], code: string): string[] {
  return chosen.includes(code) ? [] : [code];
}

/** Campo `Pesquisar`: filtro "contém", sem diferenciar maiúsculas (nem espaços nas pontas). */
export function filterOptions<T extends { label: string }>(options: readonly T[], query: string): T[] {
  const needle = query.trim().toLocaleLowerCase("pt-BR");
  if (!needle) return [...options];
  return options.filter((option) => option.label.toLocaleLowerCase("pt-BR").includes(needle));
}

/**
 * Resposta de escolha depois de marcar `chosen` (mesma regra do ChoiceItem): `answer` derivada das opções
 * e a observação só vale enquanto a resposta for de atenção.
 */
export function choiceAnswer(item: TemplateItem, sectionCode: string, previous: DraftAnswer | undefined, chosen: string[]): DraftAnswer {
  const draft: DraftAnswer = { sectionCode, itemCode: item.code, answer: "ok", valueNumber: null, valueText: null, valueOptions: chosen };
  const derived = deriveAnswer(item, draft);
  return { ...draft, answer: derived, valueText: derived === "nok" ? previous?.valueText ?? "" : null };
}
