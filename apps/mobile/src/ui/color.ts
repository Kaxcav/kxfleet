// Converte `oklch(L C h)` / `oklch(L C h / A%)` (o formato dos tokens, o mesmo do site) para o
// formato que o React Native entende. O React Native 0.86 não lê oklch: com a cor em oklch o estilo
// era ignorado e o app saía quase sem cor nenhuma. Puro (sem react-native) para ser testado.

const OKLCH = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+)(%?)\s*)?\)$/;

function toByte(linear: number): number {
  const c = Math.min(1, Math.max(0, linear));
  const srgb = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, srgb)) * 255);
}

const hex = (n: number) => n.toString(16).padStart(2, "0");

/** `oklch(...)` → `#rrggbb` (ou `rgba(r, g, b, a)` com transparência). Outros formatos passam intactos. */
export function oklchToRn(color: string): string {
  const match = OKLCH.exec(color.trim());
  if (!match) return color;
  const lightness = Number(match[1]) / (match[2] ? 100 : 1);
  const chroma = Number(match[3]);
  const hue = (Number(match[4]) * Math.PI) / 180;
  const a = chroma * Math.cos(hue);
  const b = chroma * Math.sin(hue);

  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;

  const r = toByte(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  const g = toByte(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  const bl = toByte(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);

  if (match[5] !== undefined) {
    const alpha = Number(match[5]) / (match[6] ? 100 : 1);
    if (alpha < 1) return `rgba(${r}, ${g}, ${bl}, ${Number(alpha.toFixed(3))})`;
  }
  return `#${hex(r)}${hex(g)}${hex(bl)}`;
}

/** Converte todas as cores oklch de um conjunto de tokens; números (raio) passam intactos. */
export function toRnPalette<T extends Record<string, string | number>>(palette: T): T {
  const out: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(palette)) out[key] = typeof value === "string" ? oklchToRn(value) : value;
  return out as T;
}
