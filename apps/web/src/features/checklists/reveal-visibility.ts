// Quando os botões de revelar aparecem no detalhe do checklist (lógica pura, sem tela).
export { canRevealConfidential } from "../../lib/access-projection";

export interface RevealButtonStateInput {
  canReveal: boolean;
  confidential: boolean;
  valueRevealed: boolean;
  hiddenFilesCount: number;
  filesRevealed: boolean;
}

/**
 * Decide se os botões "Mostrar dado" e "Mostrar arquivos" devem aparecer para uma questão.
 * Só aparecem para quem pode revelar dados protegidos na empresa ativa.
 */
export function revealButtonsVisibility(input: RevealButtonStateInput): {
  showRevealData: boolean;
  showRevealFiles: boolean;
} {
  if (!input.canReveal) {
    return { showRevealData: false, showRevealFiles: false };
  }
  const hasUnrevealedFiles = input.hiddenFilesCount > 0 && !input.filesRevealed;
  if (input.confidential) {
    return {
      showRevealData: !input.valueRevealed || hasUnrevealedFiles,
      showRevealFiles: false,
    };
  }
  return {
    showRevealData: false,
    showRevealFiles: hasUnrevealedFiles,
  };
}
