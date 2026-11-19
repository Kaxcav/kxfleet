// Regras puras para questões de placa brasileira, chassi (VIN) e leitura de etiqueta/código de barras.

export const SELECT_PLATE_MESSAGE = "Informe uma placa válida no padrão antigo (ABC1234) ou Mercosul (ABC1D23).";
export const PLATE_OR_CHASSIS_MESSAGE = "Informe uma placa válida (ABC1234 ou ABC1D23) ou um chassi com 17 caracteres (sem I, O e Q).";
export const CHASSIS_FORBIDDEN_LETTERS_MESSAGE = "Chassi inválido: o chassi tem 17 caracteres e não usa as letras I, O nem Q.";

const BRAZIL_PLATE_REGEX = /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/;
const VIN_ALPHANUMERIC_REGEX = /^[A-Z0-9]{17}$/;
const VIN_FORBIDDEN_REGEX = /[IOQ]/;

/** Normaliza a digitação de placa ou chassi: maiúsculas, sem espaços nem hífens. */
export function normalizePlateOrChassisInput(input: string): string {
  return input.toUpperCase().replace(/[\s-]+/g, "");
}

/** Placa brasileira válida no padrão antigo (`ABC1234` / `ABC-1234`) ou Mercosul (`ABC1D23`). */
export function validBrazilPlate(raw: string): boolean {
  return BRAZIL_PLATE_REGEX.test(normalizePlateOrChassisInput(raw));
}

export interface VinCheckResult {
  ok: boolean;
  /** Verdadeiro quando há 17 caracteres alfanuméricos, mas contém I, O ou Q. */
  hasForbiddenLetter: boolean;
}

/** Chassi (VIN ISO 3779): 17 caracteres alfanuméricos sem I, O e Q. */
export function validVinChassis(raw: string): VinCheckResult {
  const normalized = normalizePlateOrChassisInput(raw);
  if (!VIN_ALPHANUMERIC_REGEX.test(normalized)) {
    return { ok: false, hasForbiddenLetter: false };
  }
  if (VIN_FORBIDDEN_REGEX.test(normalized)) {
    return { ok: false, hasForbiddenLetter: true };
  }
  return { ok: true, hasForbiddenLetter: false };
}

/** Erro de validação para `select_plate` ("Selecionar placa"), ou `undefined` quando válida. */
export function selectPlateError(raw: string): string | undefined {
  return validBrazilPlate(raw) ? undefined : SELECT_PLATE_MESSAGE;
}

/** Erro de validação para `plate_chassis` ("Ler placa/chassi"), ou `undefined` quando válido. */
export function plateChassisError(raw: string): string | undefined {
  if (validBrazilPlate(raw)) return undefined;
  const vin = validVinChassis(raw);
  if (vin.ok) return undefined;
  return vin.hasForbiddenLetter ? CHASSIS_FORBIDDEN_LETTERS_MESSAGE : PLATE_OR_CHASSIS_MESSAGE;
}

/** Filtra placas sugeridas (quando disponíveis na sessão) pelo prefixo ou trecho digitado. */
export function filterPlateSuggestions(plates: readonly string[] | undefined, query: string, limit = 6): string[] {
  if (!plates || plates.length === 0) return [];
  const needle = normalizePlateOrChassisInput(query);
  const seen = new Set<string>();
  const matches: string[] = [];
  for (const candidate of plates) {
    const clean = normalizePlateOrChassisInput(candidate);
    if (!clean || seen.has(clean) || clean === needle) continue;
    if (!needle || clean.includes(needle)) {
      seen.add(clean);
      matches.push(clean);
      if (matches.length >= limit) break;
    }
  }
  return matches;
}

/** Confere se o navegador oferece leitura nativa de código pela câmera (`BarcodeDetector` + `getUserMedia`). */
export function hasBarcodeDetector(scope: unknown = typeof globalThis !== "undefined" ? globalThis : undefined): boolean {
  if (typeof scope !== "object" || scope === null) return false;
  const host = scope as Record<string, unknown>;
  if (typeof host.BarcodeDetector !== "function") return false;
  const nav = host.navigator;
  if (typeof nav !== "object" || nav === null) return false;
  const mediaDevices = (nav as Record<string, unknown>).mediaDevices;
  if (typeof mediaDevices !== "object" || mediaDevices === null) return false;
  return typeof (mediaDevices as Record<string, unknown>).getUserMedia === "function";
}
