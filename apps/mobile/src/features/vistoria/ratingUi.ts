// Apresentação da avaliação (SPEC onda 4 C3): 5 botões no formato de config.rating_format.
// Só visual: o valor gravado continua sendo a nota de 1 a 5.

export type RatingFormat = "stars" | "heart" | "thumbs_up" | "emoji" | "numeric_scale";

const GLYPHS: Record<RatingFormat, readonly string[]> = {
  stars: ["★", "★", "★", "★", "★"],
  heart: ["♥", "♥", "♥", "♥", "♥"],
  thumbs_up: ["👍", "👍", "👍", "👍", "👍"],
  numeric_scale: ["1", "2", "3", "4", "5"],
  emoji: ["😡", "🙁", "😐", "🙂", "😍"],
};

/** Formatos em que a nota "enche" os botões até ela (estrelas, corações, gostei); emoji e números marcam só um. */
const CUMULATIVE = new Set<string>(["stars", "heart", "thumbs_up"]);

export function ratingFormat(requested: string | undefined): RatingFormat {
  return requested && Object.hasOwn(GLYPHS, requested) ? (requested as RatingFormat) : "stars";
}

export function ratingGlyphs(format: RatingFormat): readonly string[] {
  return GLYPHS[format];
}

/** O botão `value` (1 a 5) aparece marcado para a nota `current`? */
export function ratingActive(format: RatingFormat, value: number, current: number): boolean {
  return CUMULATIVE.has(format) ? value <= current : value === current;
}
