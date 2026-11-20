import { contrastRatio, parseOklch } from "../../../lib/branding";

// Mesma regra do servidor (apps/api/internal/catalog/branding.go): a cor principal só vale se o
// contraste com o texto branco OU com o texto escuro chegar a 4,5:1. Os dois textos abaixo são os
// mesmos que o servidor usa na conta.
export const BRAND_TEXT_WHITE = "oklch(0.99 0 0)";
export const BRAND_TEXT_INK = "oklch(0.20 0.02 260)";
export const MIN_BRAND_CONTRAST = 4.5;

export type BrandColorProblem = "format" | "contrast";

/** Devolve o problema da cor, ou null quando ela pode ser salva. Vazio é aceito (usa a cor padrão). */
export function brandColorProblem(value: string | undefined): BrandColorProblem | null {
  const raw = (value ?? "").trim();
  if (!raw) return null;
  if (!parseOklch(raw)) return "format";
  const white = contrastRatio(raw, BRAND_TEXT_WHITE) ?? 0;
  const ink = contrastRatio(raw, BRAND_TEXT_INK) ?? 0;
  return white < MIN_BRAND_CONTRAST && ink < MIN_BRAND_CONTRAST ? "contrast" : null;
}

const PROBLEM_TEXT: Record<BrandColorProblem, (theme: string) => string> = {
  contrast: (theme) =>
    `A cor do ${theme} é de tom médio: o texto sobre ela fica difícil de ler. Escolha uma cor mais clara ou mais escura.`,
  format: (theme) =>
    `O código da cor do ${theme} não está no formato esperado. Escolha a cor pelo seletor.`,
};

/** Frase para mostrar junto do campo e do botão Salvar; null quando as duas cores estão boas. */
export function brandColorMessage(light: string | undefined, dark: string | undefined): string | null {
  const lightProblem = brandColorProblem(light);
  if (lightProblem) return PROBLEM_TEXT[lightProblem]("tema claro");
  const darkProblem = brandColorProblem(dark);
  if (darkProblem) return PROBLEM_TEXT[darkProblem]("tema escuro");
  return null;
}

/** Mensagem de um campo só, para ficar logo abaixo dele. */
export function brandFieldMessage(value: string | undefined, theme: "tema claro" | "tema escuro"): string | null {
  const problem = brandColorProblem(value);
  return problem ? PROBLEM_TEXT[problem](theme) : null;
}
