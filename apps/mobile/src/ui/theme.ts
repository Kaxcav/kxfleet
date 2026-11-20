import { useMemo } from "react";
import { useColorScheme } from "react-native";

import { useAppStore } from "../store/app";
import { companyName, resolveSurfaceTint, resolveThemeColors, type ThemeMode } from "./brand-color";
import { tokens, type ColorTokens } from "./tokens";

export { tokens, type ColorTokens, type ThemeMode };

export function useThemeMode(): ThemeMode {
  return useColorScheme() === "light" ? "light" : "dark";
}

/** Cores do tema ativo (claro/escuro) com a cor da empresa aplicada em `primary` quando presente. */
export function useColors(): ColorTokens {
  const mode = useThemeMode();
  const branding = useAppStore((state) => state.branding ?? state.session?.branding);
  return useMemo(() => resolveThemeColors(mode, branding), [mode, branding]);
}

/** Cor de destaque garantidamente legível sobre `card` (ex.: ícone e rótulo ativos da barra de abas). */
export function useSurfaceTint(): string {
  const mode = useThemeMode();
  const branding = useAppStore((state) => state.branding ?? state.session?.branding);
  return useMemo(() => resolveSurfaceTint(mode, branding), [mode, branding]);
}

/** Nome da empresa ativa (`branding.name` ou nome do tenant) salvo na sessão. */
export function useCompanyName(): string | undefined {
  const branding = useAppStore((state) => state.branding ?? state.session?.branding);
  const tenantName = useAppStore((state) => state.tenantName ?? state.session?.tenantName);
  return companyName(branding, tenantName);
}
