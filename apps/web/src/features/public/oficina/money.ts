// Valores em reais com vírgula. Conta em centavos inteiros (nunca em decimal de ponto flutuante).
// O total mostrado na tela é só prévia: o que vale é o do servidor.

/** "1.234,56" / "1234,56" / "12,5" / "12.50" -> centavos. `null` se não for um valor. */
export function parseMoney(text: string): number | null {
  const raw = text.trim().replace(/^R\$\s*/i, "").replace(/\s/g, "");
  if (raw === "") return null;
  let normalized: string;
  if (raw.includes(",")) {
    if (!/^\d{1,3}(\.\d{3})*,\d{1,2}$|^\d+,\d{1,2}$/.test(raw)) return null;
    normalized = raw.replaceAll(".", "").replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(raw)) {
    normalized = raw.replaceAll(".", "");
  } else if (/^\d+(\.\d{1,2})?$/.test(raw)) {
    normalized = raw;
  } else {
    return null;
  }
  const value = Number(normalized);
  return Number.isFinite(value) ? Math.round(value * 100) : null;
}

/** Percentual "7,5" -> 7.5. `null` se inválido. */
export function parsePercent(text: string): number | null {
  const raw = text.trim().replace("%", "").replace(",", ".");
  if (raw === "") return null;
  if (!/^\d+(\.\d+)?$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

/** Quantidade inteira "2" -> 2. `null` se não for inteiro positivo. */
export function parseQuantity(text: string): number | null {
  const raw = text.trim();
  if (!/^\d+$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function formatCents(cents: number): string {
  return BRL.format(cents / 100);
}

/** Reais (como o servidor devolve) -> texto de campo com vírgula, sem símbolo. */
export function reaisToField(reais: number): string {
  return reais === 0 ? "" : reais.toFixed(2).replace(".", ",");
}

export function reaisToCents(reais: number): number {
  return Math.round(reais * 100);
}

export function centsToReais(cents: number): number {
  return cents / 100;
}

/** Valor líquido de um item com o desconto da proposta (limitado a 0–100%): nunca devolve centavos negativos. */
export function netCents(grossCents: number, discountPercent: number): number {
  if (!Number.isFinite(grossCents) || grossCents <= 0) return 0;
  const clamped = Number.isFinite(discountPercent) ? Math.min(100, Math.max(0, discountPercent)) : 0;
  return Math.max(0, Math.round(grossCents * (1 - clamped / 100)));
}
