import { tokens } from "ui/tokens";
import type { components } from "contracts/gen/ts/types";
import { ignore } from "./ignore";

export type Branding = components["schemas"]["Branding"];
export type Theme = "light" | "dark";
export const THEME_STORAGE_KEY = "kxfleet:theme";
export const ACTIVE_TENANT_STORAGE_KEY = "kxfleet:active-tenant";
const BRAND_PREFIX = "kxfleet:brand:";

interface Oklch { l: number; c: number; h: number }

export function parseOklch(value: string): Oklch | null {
  const match = value.trim().match(/^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*[\d.]+%?)?\s*\)$/i);
  if (!match?.[1] || !match[3] || !match[4]) return null;
  const lightness = Number(match[1]);
  const l = match[2] === "%" ? lightness / 100 : lightness;
  const c = Number(match[3]);
  const h = Number(match[4]);
  if (l < 0 || l > 1 || !Number.isFinite(c) || !Number.isFinite(h)) return null;
  return { l, c, h };
}

export function oklchLuminance(value: string): number | null {
  const color = parseOklch(value);
  if (!color) return null;
  const hue = color.h * Math.PI / 180;
  const a = color.c * Math.cos(hue);
  const b = color.c * Math.sin(hue);
  const l = (color.l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (color.l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (color.l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const red = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const green = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const blue = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  return Math.min(1, Math.max(0, 0.2126 * red + 0.7152 * green + 0.0722 * blue));
}

export function contrastRatio(first: string, second: string): number | null {
  const a = oklchLuminance(first);
  const b = oklchLuminance(second);
  if (a === null || b === null) return null;
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

export function primaryForeground(primary: string): string {
  const light = tokens.light["primary-foreground"];
  const dark = tokens.dark["primary-foreground"];
  const lightContrast = contrastRatio(primary, light) ?? 0;
  const darkContrast = contrastRatio(primary, dark) ?? 0;
  return darkContrast > lightContrast ? dark : light;
}

export interface StyleTarget {
  style: { setProperty(name: string, value: string): void; removeProperty(name: string): void };
  classList: { contains(name: string): boolean };
}

export function applyBranding(branding: Branding | undefined, target: StyleTarget, theme?: Theme): void {
  const selectedTheme = theme ?? (target.classList.contains("dark") ? "dark" : "light");
  const primary = selectedTheme === "dark"
    ? branding?.primary_dark_oklch ?? branding?.primary_oklch
    : branding?.primary_oklch;
  if (primary && parseOklch(primary)) {
    target.style.setProperty("--primary", primary);
    target.style.setProperty("--ring", primary);
    target.style.setProperty("--primary-foreground", primaryForeground(primary));
  } else {
    target.style.removeProperty("--primary");
    target.style.removeProperty("--ring");
    target.style.removeProperty("--primary-foreground");
  }
}

export function cacheBranding(tenantId: string, branding: Branding | undefined, storage?: Storage): void {
  try {
    const normalized = branding;
    const target = storage ?? window.localStorage;
    const lightPrimary = normalized?.primary_oklch;
    const darkPrimary = normalized?.primary_dark_oklch ?? lightPrimary;
    const cached = {
      ...normalized,
      ...(lightPrimary && parseOklch(lightPrimary) ? { foreground_light: primaryForeground(lightPrimary) } : {}),
      ...(darkPrimary && parseOklch(darkPrimary) ? { foreground_dark: primaryForeground(darkPrimary) } : {}),
    };
    target.setItem(ACTIVE_TENANT_STORAGE_KEY, tenantId);
    target.setItem(`${BRAND_PREFIX}${tenantId}`, JSON.stringify(cached));
  } catch (error) {
    // Navegação privada pode bloquear storage; bootstrap continua funcional.
    ignore(error);
  }
}

export function readCachedBranding(storage?: Storage): Branding | undefined {
  try {
    const target = storage ?? window.localStorage;
    const tenant = target.getItem(ACTIVE_TENANT_STORAGE_KEY);
    if (!tenant) return undefined;
    const raw = target.getItem(`${BRAND_PREFIX}${tenant}`);
    if (!raw) return undefined;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return undefined;
    return parsed as Branding;
  } catch {
    return undefined;
  }
}

export function restoreCachedBranding(target: StyleTarget, storage?: Storage): void {
  const branding = readCachedBranding(storage);
  if (branding) applyBranding(branding, target);
}
