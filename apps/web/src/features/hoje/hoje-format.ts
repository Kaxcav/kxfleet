/** Formatação pura dos cartões de resumo da tela Início. */

const intFormat = new Intl.NumberFormat("pt-BR");

/**
 * Complemento do cartão "Checklists feitos hoje":
 * - Com previsão positiva: "de 20 previstos" (cartão lê "14 de 20 previstos").
 * - Sem previsão cadastrada (0 ou ausente): "feitos hoje" (cartão lê "14 feitos hoje").
 */
export function checklistsTodaySuffix(expected: number | null | undefined): string {
  if (typeof expected === "number" && Number.isFinite(expected) && expected > 0) {
    const count = Math.trunc(expected);
    return `de ${intFormat.format(count)} ${count === 1 ? "previsto" : "previstos"}`;
  }
  return "feitos hoje";
}
