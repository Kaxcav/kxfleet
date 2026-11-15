import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { applyBranding, readCachedBranding, THEME_STORAGE_KEY, type Theme } from "../lib/branding";
import { ignore } from "../lib/ignore";

interface ThemeContextValue { theme: Theme; setTheme(theme: Theme): void; toggleTheme(): void }
const ThemeContext = createContext<ThemeContextValue | null>(null);

function initialTheme(): Theme {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch (error) { ignore(error); /* storage opcional (navegação privada) */ }
  return "dark";
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(initialTheme);
  const value = useMemo<ThemeContextValue>(() => {
    const setTheme = (next: Theme) => {
      setThemeState(next);
      document.documentElement.classList.toggle("dark", next === "dark");
      document.documentElement.style.colorScheme = next;
      try { window.localStorage.setItem(THEME_STORAGE_KEY, next); } catch (error) { ignore(error); /* storage opcional */ }
      applyBranding(readCachedBranding(), document.documentElement, next);
    };
    return { theme, setTheme, toggleTheme: () => setTheme(theme === "dark" ? "light" : "dark") };
  }, [theme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useTheme deve ser usado dentro de ThemeProvider");
  return context;
}
