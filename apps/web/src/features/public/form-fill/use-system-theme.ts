import { useEffect, useState } from "react";
import { THEME_STORAGE_KEY, type Theme } from "../../../lib/branding";

function systemTheme(): Theme {
  return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/**
 * Tema claro/escuro pelo sistema do aparelho (quem abre o link de fora não tem preferência guardada).
 * Enquanto a tela pública está aberta, liga/desliga a classe `dark` e restaura ao sair.
 */
export function useSystemTheme(): Theme {
  const [theme, setTheme] = useState<Theme>(systemTheme);
  useEffect(() => {
    const root = document.documentElement;
    const wasDark = root.classList.contains("dark");
    let saved: string | null = null;
    try { saved = window.localStorage.getItem(THEME_STORAGE_KEY); } catch { saved = null; }
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const next: Theme = saved === "light" || saved === "dark" ? saved : media.matches ? "dark" : "light";
      root.classList.toggle("dark", next === "dark");
      root.style.colorScheme = next;
      setTheme(next);
    };
    apply();
    media.addEventListener("change", apply);
    return () => {
      media.removeEventListener("change", apply);
      root.classList.toggle("dark", wasDark);
      root.style.colorScheme = wasDark ? "dark" : "light";
    };
  }, []);
  return theme;
}
