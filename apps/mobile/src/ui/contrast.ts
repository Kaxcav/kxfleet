// Contraste WCAG entre duas cores do tema (strings `oklch(L C h)`), sem depender de react-native.

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** Luminância relativa (WCAG) de uma cor `oklch(L C h)` ou `oklch(L C h / A%)` (o alfa é ignorado). */
export function oklchLuminance(color: string): number {
  const match = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*[\d.]+%?\s*)?\)$/.exec(color.trim());
  if (!match) throw new Error(`Cor fora do formato oklch(L C h): ${color}`);
  const lightness = Number(match[1]);
  const chroma = Number(match[2]);
  const hue = (Number(match[3]) * Math.PI) / 180;
  const a = chroma * Math.cos(hue);
  const b = chroma * Math.sin(hue);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const red = clamp01(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  const green = clamp01(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  const blue = clamp01(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
  // As componentes já estão em sRGB linear: a luminância é a soma ponderada direta.
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** Razão de contraste WCAG (1 a 21) entre duas cores oklch. */
export function contrastRatio(foreground: string, background: string): number {
  const first = oklchLuminance(foreground);
  const second = oklchLuminance(background);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Mínimo WCAG AA para texto normal. */
export const MIN_TEXT_CONTRAST = 4.5;
