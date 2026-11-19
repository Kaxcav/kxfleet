/**
 * Validadores brasileiros puros (CNPJ, UF e telefone com DDD) e montagem/leitura
 * do endereço "Cidade - UF" das filiais. Sem dependências de interface.
 */

export const BR_STATES = [
  "AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO",
  "MA", "MG", "MS", "MT", "PA", "PB", "PE", "PI", "PR",
  "RJ", "RN", "RO", "RR", "RS", "SC", "SE", "SP", "TO",
] as const;

export type BrState = (typeof BR_STATES)[number];

const BR_STATE_SET: ReadonlySet<string> = new Set<string>(BR_STATES);

export const CNPJ_ERROR_MESSAGE = "CNPJ inválido. Confira os 14 dígitos.";
export const PHONE_ERROR_MESSAGE = "Informe um telefone com DDD, por exemplo (11) 91234-5678.";
export const UF_ERROR_MESSAGE = "UF inválida. Escolha uma das 27 siglas de estado.";

const CNPJ_WEIGHTS_FIRST = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] as const;
const CNPJ_WEIGHTS_SECOND = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] as const;

export function normalizeUf(value: string): string {
  return value.trim().toUpperCase();
}

export function isValidUf(value: string): value is BrState {
  return BR_STATE_SET.has(normalizeUf(value));
}

export function validateUf(value: string, options: { required?: boolean } = {}): string | undefined {
  const normalized = normalizeUf(value);
  if (!normalized) return options.required ? UF_ERROR_MESSAGE : undefined;
  return BR_STATE_SET.has(normalized) ? undefined : UF_ERROR_MESSAGE;
}

export function isValidCnpj(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || !/^[0-9./-]+$/.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length !== 14) return false;
  if (/^(\d)\1{13}$/.test(digits)) return false;

  const nums = Array.from(digits, (ch) => ch.charCodeAt(0) - 48);
  const sum1 = CNPJ_WEIGHTS_FIRST.reduce((acc, weight, index) => acc + (nums[index] ?? 0) * weight, 0);
  const rem1 = sum1 % 11;
  const dv1 = rem1 < 2 ? 0 : 11 - rem1;
  if (nums[12] !== dv1) return false;

  const sum2 = CNPJ_WEIGHTS_SECOND.reduce((acc, weight, index) => acc + (nums[index] ?? 0) * weight, 0);
  const rem2 = sum2 % 11;
  const dv2 = rem2 < 2 ? 0 : 11 - rem2;
  return nums[13] === dv2;
}

export function validateCnpj(value: string, options: { required?: boolean } = {}): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return options.required ? CNPJ_ERROR_MESSAGE : undefined;
  return isValidCnpj(trimmed) ? undefined : CNPJ_ERROR_MESSAGE;
}

export function isValidBrPhone(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;

  let rest = trimmed;
  if (rest.startsWith("+")) {
    if (!rest.startsWith("+55")) return false;
    rest = rest.slice(3);
  }
  if (!/^[0-9() -]+$/.test(rest)) return false;

  const opens = (rest.match(/\(/g) ?? []).length;
  const closes = (rest.match(/\)/g) ?? []).length;
  if (opens > 1 || opens !== closes) return false;
  if (opens === 1 && rest.indexOf("(") > rest.indexOf(")")) return false;

  const digits = rest.replace(/\D/g, "");
  if (digits.length !== 10 && digits.length !== 11) return false;
  const ddd = Number(digits.slice(0, 2));
  return ddd >= 11;
}

export function validateBrPhone(value: string, options: { required?: boolean } = {}): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return options.required ? PHONE_ERROR_MESSAGE : undefined;
  return isValidBrPhone(trimmed) ? undefined : PHONE_ERROR_MESSAGE;
}

/**
 * Separa o campo `address` da filial em cidade e UF, sem deixar sobra nem duplicar
 * sufixo quando o registro antigo tinha UF ausente ou inválida (ex.: "São Paulo - XYZ").
 */
export function parseUnitAddress(address: string | null | undefined): { city: string; state: string } {
  const trimmed = (address ?? "").trim();
  if (!trimmed) return { city: "", state: "" };

  const onlySuffix = trimmed.match(/^[-/]?\s*([A-Za-z0-9]{1,4})$/);
  if (onlySuffix) {
    const candidate = (onlySuffix[1] ?? "").toUpperCase();
    if (isValidUf(candidate)) return { city: "", state: candidate };
    if (trimmed.startsWith("-") || trimmed.startsWith("/")) return { city: "", state: "" };
  }

  const trailingEmpty = trimmed.match(/^(.*)\s+-\s*$/);
  if (trailingEmpty) {
    return { city: (trailingEmpty[1] ?? "").trim(), state: "" };
  }

  const separated = trimmed.match(/^(.*)(?:\s+-\s+|\s*\/\s*)([A-Za-z0-9]{1,4})$/);
  if (separated) {
    const city = (separated[1] ?? "").trim();
    const candidate = (separated[2] ?? "").toUpperCase();
    return { city, state: isValidUf(candidate) ? candidate : "" };
  }

  return { city: trimmed, state: "" };
}

export function validateUnitAddressParts(
  city: string,
  state: string,
  options: { required?: boolean } = {},
): string | undefined {
  const cleanCity = city.trim();
  const cleanState = normalizeUf(state);
  if (!cleanCity && !cleanState) {
    return options.required ? "Informe a cidade e a UF da filial." : undefined;
  }
  if (!cleanCity) return "Informe a cidade da filial.";
  if (!cleanState) return "Escolha a UF da filial.";
  if (!isValidUf(cleanState)) return UF_ERROR_MESSAGE;
  return undefined;
}

export function formatUnitAddress(city: string, state: string): string {
  const cleanCity = city.trim();
  const cleanState = normalizeUf(state);
  if (!cleanCity || !cleanState || !isValidUf(cleanState)) return "";
  return `${cleanCity} - ${cleanState}`;
}
