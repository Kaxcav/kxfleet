export interface DecimalInputResult {
  value: number | null;
  valid: boolean;
}

export function parseDecimalInput(input: string): DecimalInputResult {
  const trimmed = input.trim();
  if (!trimmed) return { value: null, valid: true };
  // Aceita o separador pt-BR ou ponto, mas não mistura os dois nem agrupa
  // milhares de forma ambígua. Expoentes e infinito não entram no contrato.
  if (trimmed.includes(",") && trimmed.includes(".")) return { value: null, valid: false };
  if (!/^-?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(trimmed)) return { value: null, valid: false };
  const value = Number(trimmed.replace(",", "."));
  if (!Number.isFinite(value)) return { value: null, valid: false };
  return { value, valid: true };
}

export function validContractNumber(value: number | null, invalid = false): value is number {
  return !invalid && value !== null && Number.isFinite(value);
}
