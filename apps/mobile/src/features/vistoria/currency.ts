// Máscara de moeda (SPEC onda 4 C2): `R$ 1.234,56` enquanto digita; o valor gravado continua número.

export const CURRENCY_PLACEHOLDER = "R$ 0,00";
/** Dígitos máximos (centavos incluídos): mantém o valor dentro de inteiros seguros. */
const MAX_DIGITS = 13;

/** Valor em reais -> `R$ 1.234,56`. */
export function formatCurrency(value: number): string {
  if (!Number.isFinite(value)) return "";
  const negative = value < 0;
  const cents = Math.round(Math.abs(value) * 100);
  return `${negative ? "-" : ""}${centsToDisplay(cents)}`;
}

function centsToDisplay(cents: number): string {
  const text = String(cents).padStart(3, "0");
  const integer = text.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `R$ ${integer},${text.slice(-2)}`;
}

/**
 * Entrada do campo -> texto mascarado. Vale só o que for dígito, como no caixa eletrônico: cada dígito
 * entra pelos centavos ("5" -> `R$ 0,05`, "R$ 0,05" + "7" -> `R$ 0,57`). Sem dígito, o campo fica vazio.
 * Colar `R$ 1.234,56` (ou texto com lixo) reaproveita só os dígitos.
 */
export function maskCurrency(input: string): string {
  const digits = input.replace(/\D/g, "").replace(/^0+/, "").slice(0, MAX_DIGITS);
  // Só zeros também limpa o campo: senão o apagar (backspace) nunca chegaria ao vazio.
  if (digits === "") return "";
  return centsToDisplay(Number(digits));
}

/** Texto mascarado -> número em reais, ou null se vazio. */
export function parseCurrency(display: string): number | null {
  const digits = display.replace(/\D/g, "").slice(0, MAX_DIGITS);
  if (digits === "") return null;
  return Number(digits) / 100;
}

/** Texto exibido no campo para o que está gravado: a máscara guardada ou o número formatado. */
export function currencyDisplay(numberInput: string | undefined, value: number | null): string {
  if (numberInput !== undefined && numberInput !== "") return numberInput.startsWith("R$") ? numberInput : value === null ? numberInput : formatCurrency(value);
  return value === null ? "" : formatCurrency(value);
}
