/**
 * Conversão entre o seletor de cor do navegador (sete caracteres, "#" e hexadecimal) e o formato
 * que o sistema guarda (oklch(L C H)). Assim ninguém precisa digitar código de cor.
 */
import { parseOklch } from "./branding";

const HEX_PATTERN = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;

function toLinear(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}
function toGamma(linear: number): number {
  const clamped = Math.min(1, Math.max(0, linear));
  return clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * clamped ** (1 / 2.4) - 0.055;
}

/** "oklch(0.5 0.15 152)" -> cor do seletor. Devolve undefined se o texto não for uma cor válida. */
export function oklchToHex(value: string): string | undefined {
  const color = parseOklch(value);
  if (!color) return undefined;
  const hue = (color.h * Math.PI) / 180;
  const a = color.c * Math.cos(hue);
  const b = color.c * Math.sin(hue);
  const l = (color.l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (color.l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (color.l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const red = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const green = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const blue = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  const part = (linear: number) => Math.round(toGamma(linear) * 255).toString(16).padStart(2, "0");
  return `#${part(red)}${part(green)}${part(blue)}`;
}

/** Cor do seletor -> "oklch(L C H)" com três casas. Devolve undefined se não for uma cor de seletor. */
export function hexToOklch(hex: string): string | undefined {
  const match = HEX_PATTERN.exec(hex.trim());
  if (!match?.[1] || !match[2] || !match[3]) return undefined;
  const red = toLinear(parseInt(match[1], 16) / 255);
  const green = toLinear(parseInt(match[2], 16) / 255);
  const blue = toLinear(parseInt(match[3], 16) / 255);
  const l = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
  const m = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
  const s = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
  const lightness = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const b = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const chroma = Math.sqrt(a * a + b * b);
  const hue = chroma < 1e-4 ? 0 : ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  return `oklch(${lightness.toFixed(3)} ${chroma.toFixed(3)} ${hue.toFixed(1)})`;
}

/** Cor mostrada no seletor quando o texto guardado não é uma cor válida (preto). */
export const PICKER_FALLBACK = `#${"000000"}`;
