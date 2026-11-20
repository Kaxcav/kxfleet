// Resolução pura da cor da empresa (sem react-native) para o tema claro/escuro e contraste WCAG AA.

import type { Branding, SessionBranding } from "../types";
import { oklchToRn, toRnPalette } from "./color";
import { contrastRatio, MIN_TEXT_CONTRAST } from "./contrast";
import { tokens, type ColorTokens } from "./tokens";

export type ThemeMode = "light" | "dark";

const OKLCH_PATTERN = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+)(%?))?\s*\)$/i;
const PURE_WHITE_OKLCH = "oklch(1 0 0)";
const PURE_BLACK_OKLCH = "oklch(0 0 0)";
/** Contraste mínimo de ícone/aba ativa sobre o cartão (WCAG 1.4.11 componentes de interface). */
const MIN_UI_TINT_CONTRAST = 3;

const baseLight = toRnPalette(tokens.light);
const baseDark = toRnPalette(tokens.dark);

function cleanText(value: string | undefined | null): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/** Valida e normaliza uma cor `oklch(L C H)` opaca para o formato aceito por `contrastRatio` e `oklchToRn`. */
export function normalizeOklch(value: string | undefined | null): string | undefined {
  if (typeof value !== "string") return undefined;
  const match = OKLCH_PATTERN.exec(value.trim());
  if (!match?.[1] || !match[3] || !match[4]) return undefined;
  const rawLightness = Number(match[1]);
  const lightness = match[2] === "%" ? rawLightness / 100 : rawLightness;
  const chroma = Number(match[3]);
  const hue = Number(match[4]);
  if (!Number.isFinite(lightness) || lightness < 0 || lightness > 1) return undefined;
  if (!Number.isFinite(chroma) || chroma < 0 || !Number.isFinite(hue)) return undefined;
  if (match[5] !== undefined) {
    const rawAlpha = Number(match[5]);
    const alpha = match[6] === "%" ? rawAlpha / 100 : rawAlpha;
    if (!Number.isFinite(alpha) || alpha < 1) return undefined;
  }
  const cleanL = Number(lightness.toFixed(6));
  return `oklch(${cleanL} ${chroma} ${hue})`;
}

export function isValidOklch(value: string | undefined | null): value is string {
  return normalizeOklch(value) !== undefined;
}

/** Limpa os campos de marca vindos do `/bootstrap` ou da sessão local; devolve `undefined` quando vazia. */
export function normalizeBranding(branding: Branding | SessionBranding | undefined | null): SessionBranding | undefined {
  if (!branding || typeof branding !== "object") return undefined;
  const name = cleanText(branding.name);
  const primary = cleanText(branding.primary_oklch);
  const primaryDark = cleanText(branding.primary_dark_oklch);
  if (!name && !primary && !primaryDark) return undefined;
  return {
    ...(name ? { name } : {}),
    ...(primary ? { primary_oklch: primary } : {}),
    ...(primaryDark ? { primary_dark_oklch: primaryDark } : {}),
  };
}

/** Nome exibido da empresa: prioriza `branding.name` e cai para o nome do tenant. */
export function companyName(branding?: SessionBranding | null, tenantName?: string | null): string | undefined {
  return cleanText(branding?.name) ?? cleanText(tenantName);
}

/**
 * Escolhe um `primaryForeground` legível (>= 4,5:1) sobre qualquer cor `oklch(L C H)`.
 * Prefere os tons do HyperFleet e recorre ao branco/preto puros nas faixas intermediárias de luminância.
 */
export function pickPrimaryForeground(primaryOklch: string): string {
  const normalized = normalizeOklch(primaryOklch);
  if (!normalized) return tokens.light.primaryForeground;
  const lightCandidate = tokens.light.primaryForeground;
  const darkCandidate = tokens.dark.primaryForeground;
  const lightContrast = contrastRatio(lightCandidate, normalized);
  const darkContrast = contrastRatio(darkCandidate, normalized);
  const preferred = darkContrast > lightContrast ? darkCandidate : lightCandidate;
  if (Math.max(lightContrast, darkContrast) >= MIN_TEXT_CONTRAST) {
    return preferred;
  }
  const whiteContrast = contrastRatio(PURE_WHITE_OKLCH, normalized);
  const blackContrast = contrastRatio(PURE_BLACK_OKLCH, normalized);
  return blackContrast > whiteContrast ? PURE_BLACK_OKLCH : PURE_WHITE_OKLCH;
}

/** Resolve o par `{ primary, primaryForeground }` em oklch para o tema; `undefined` quando não há cor válida da empresa. */
export function resolveBrandOklch(
  theme: ThemeMode,
  branding?: SessionBranding | null,
): { primary: string; primaryForeground: string } | undefined {
  const candidate = theme === "dark"
    ? normalizeOklch(branding?.primary_dark_oklch) ?? normalizeOklch(branding?.primary_oklch)
    : normalizeOklch(branding?.primary_oklch);
  if (!candidate) return undefined;
  return {
    primary: candidate,
    primaryForeground: pickPrimaryForeground(candidate),
  };
}

/** Paleta ainda em oklch (útil para testes de contraste). */
export function resolveOklchTokens(theme: ThemeMode, branding?: SessionBranding | null): ColorTokens {
  const base = tokens[theme];
  const brand = resolveBrandOklch(theme, branding);
  if (!brand) return base;
  return {
    ...base,
    primary: brand.primary,
    primaryForeground: brand.primaryForeground,
    ring: brand.primary,
    sidebarPrimary: brand.primary,
    sidebarPrimaryForeground: brand.primaryForeground,
    sidebarRing: brand.primary,
  };
}

/** Paleta convertida para hex/rgba pronta para o React Native (`useColors`). */
export function resolveThemeColors(theme: ThemeMode, branding?: SessionBranding | null): ColorTokens {
  const base = theme === "light" ? baseLight : baseDark;
  const brand = resolveBrandOklch(theme, branding);
  if (!brand) return base;
  const primary = oklchToRn(brand.primary);
  const primaryForeground = oklchToRn(brand.primaryForeground);
  return {
    ...base,
    primary,
    primaryForeground,
    ring: primary,
    sidebarPrimary: primary,
    sidebarPrimaryForeground: primaryForeground,
    sidebarRing: primary,
  };
}

/**
 * Cor de destaque sobre `card` (ex.: aba ativa). Usa a cor da empresa quando legível sobre o cartão (>= 3:1);
 * se a empresa só cadastrou uma cor escura e o celular está no modo escuro, cai para o destaque padrão do tema.
 */
export function resolveSurfaceTint(theme: ThemeMode, branding?: SessionBranding | null): string {
  const fallback = (theme === "light" ? baseLight : baseDark).primary;
  const brand = resolveBrandOklch(theme, branding);
  if (!brand) return fallback;
  return contrastRatio(brand.primary, tokens[theme].card) >= MIN_UI_TINT_CONTRAST
    ? oklchToRn(brand.primary)
    : fallback;
}
