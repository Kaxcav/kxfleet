import { deriveAnswer } from "./answers";
import type { DraftAnswer, FormItem, FormOption } from "./types";

// Decisões puras da apresentação de escolhas e avaliação no fluxo "uma questão por tela".

/** Atraso do auto-avanço depois do toque (ms). */
export const AUTO_ADVANCE_DELAY_MS = 100;

type ChoiceLike = Pick<FormItem, "type" | "options">;

export interface TwoButtons {
  left: FormOption;
  right: FormOption;
  leftIsWarning: boolean;
}

/**
 * Sim/Não e afins: single_choice com EXATAMENTE 2 opções vira dois botões grandes lado a lado.
 * A opção de atenção fica à ESQUERDA, em cor de aviso; sem nenhuma de atenção, a SEGUNDA opção fica à esquerda.
 * Para Sim/Não isso dá `Não` à esquerda e `Sim` à direita.
 */
export function twoButtonLayout(item: ChoiceLike): TwoButtons | undefined {
  const options = item.options ?? [];
  const [first, second] = options;
  if (item.type !== "single_choice" || options.length !== 2 || !first || !second) return undefined;
  const attention = options.find((option) => option.attention);
  if (attention) return { left: attention, right: attention === first ? second : first, leftIsWarning: true };
  return { left: second, right: first, leftIsWarning: false };
}

/**
 * Tocar na opção confirma e avança sozinho? single_choice de até 2 opções e Lista (dropdown), sim; múltipla
 * escolha e as demais, não. `nowSelected` = o toque deixou a opção marcada (tocar de novo na Lista desmarca e não avança).
 */
export function autoAdvances(item: ChoiceLike, nowSelected = true): boolean {
  if (!nowSelected) return false;
  const count = item.options?.length ?? 0;
  if (item.type === "single_choice") return count > 0 && count <= 2;
  return item.type === "dropdown";
}

/** Lista: tocar na opção já escolhida desmarca; senão, escolhe só ela. */
export function toggleSingle(chosen: readonly string[], code: string): string[] {
  return chosen.includes(code) ? [] : [code];
}

/** Múltipla escolha: liga ou desliga a opção, mantendo a ordem do formulário. */
export function toggleMultiple(options: readonly FormOption[], chosen: readonly string[], code: string): string[] {
  const next = new Set(chosen);
  if (next.has(code)) next.delete(code);
  else next.add(code);
  return options.filter((option) => next.has(option.code)).map((option) => option.code);
}

/** Campo `Pesquisar`: filtro "contém", sem diferenciar maiúsculas (nem espaços nas pontas). */
export function filterOptions<T extends { label: string }>(options: readonly T[], query: string): T[] {
  const needle = query.trim().toLocaleLowerCase("pt-BR");
  if (!needle) return [...options];
  return options.filter((option) => option.label.toLocaleLowerCase("pt-BR").includes(needle));
}

/** A Lista mostra o campo `Pesquisar`? Sempre na Lista (dropdown); nas demais só quando há muitas opções. */
export function showsSearch(item: ChoiceLike): boolean {
  return item.type === "dropdown" || (item.options?.length ?? 0) > 8;
}

/** Resposta de escolha depois de marcar `chosen`: `answer` derivada e a observação só vale enquanto for de atenção. */
export function choiceAnswer(item: FormItem, previous: DraftAnswer | undefined, chosen: string[]): DraftAnswer {
  const draft: DraftAnswer = { answer: "ok", valueNumber: null, valueText: null, valueOptions: chosen };
  const derived = deriveAnswer(item, draft);
  return { ...draft, answer: derived, valueText: derived === "nok" ? previous?.valueText ?? "" : null };
}

// --- Avaliação ---

export type RatingFormat = "stars" | "heart" | "thumbs_up" | "emoji" | "numeric_scale";

const GLYPHS: Record<RatingFormat, readonly string[]> = {
  stars: ["★", "★", "★", "★", "★"],
  heart: ["♥", "♥", "♥", "♥", "♥"],
  thumbs_up: ["👍", "👍", "👍", "👍", "👍"],
  numeric_scale: ["1", "2", "3", "4", "5"],
  emoji: ["😡", "🙁", "😐", "🙂", "😍"],
};

const CUMULATIVE = new Set<string>(["stars", "heart", "thumbs_up"]);

export function ratingFormat(requested: string | undefined): RatingFormat {
  return requested && Object.hasOwn(GLYPHS, requested) ? (requested as RatingFormat) : "stars";
}

export function ratingGlyphs(format: RatingFormat): readonly string[] {
  return GLYPHS[format];
}

/** O botão `value` (1 a 5) aparece marcado para a nota `current`? Estrelas, corações e "gostei" enchem até a nota. */
export function ratingActive(format: RatingFormat, value: number, current: number): boolean {
  return CUMULATIVE.has(format) ? value <= current : value === current;
}

/** Nome falado do botão de avaliação, para leitor de tela. */
export function ratingLabel(value: number): string {
  return value === 1 ? "1 ponto de 5" : `${value} pontos de 5`;
}
