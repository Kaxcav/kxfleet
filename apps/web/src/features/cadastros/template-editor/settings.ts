import type { Schema } from "../../shared/api";
import { applyPatch } from "./schema";

/** Chaves com default no contrato ficam opcionais: o editor não emite o que o original não tinha. */
export type HeaderFieldDef = Omit<Schema["TemplateHeaderFieldDef"], "choice_list" | "required"> & { choice_list?: boolean; required?: boolean };
export type TimeRange = { from: string; to: string };
export type TimePeriodDef = { week_day: string; hours: TimeRange[] };
export type SettingsDef = Omit<Schema["TemplateSettings"], "header_fields" | "time_periods"> & {
  header_fields?: HeaderFieldDef[];
  time_periods?: TimePeriodDef[];
};

export const PRESENTATION_OPTIONS: { value: NonNullable<Schema["TemplateSettings"]["presentation"]>; label: string }[] = [
  { value: "sections", label: "Por seções" },
  { value: "one_per_screen", label: "Uma questão por tela" },
];

/** Assinatura final exigida? Ausente = sim (comportamento antigo). */
export const requiresFinalSignature = (settings: SettingsDef): boolean => settings.require_final_signature !== false;

export const USAGE_OPTIONS: { value: string; label: string }[] = [
  { value: "internal", label: "Interno" },
  { value: "external", label: "Externo (link aberto)" },
  { value: "popup", label: "Janela (pop-up)" },
  { value: "internal_with_owner", label: "Interno mantendo o condutor" },
];

export const WEEK_DAYS: { value: string; label: string }[] = [
  { value: "monday", label: "Segunda-feira" },
  { value: "tuesday", label: "Terça-feira" },
  { value: "wednesday", label: "Quarta-feira" },
  { value: "thursday", label: "Quinta-feira" },
  { value: "friday", label: "Sexta-feira" },
  { value: "saturday", label: "Sábado" },
  { value: "sunday", label: "Domingo" },
];

/** Sugestões de "Tipos de ativo": os kinds que a API conhece (enum VehicleKind). */
export const ASSET_KIND_SUGGESTIONS: { value: Schema["VehicleKind"]; label: string }[] = [
  { value: "tractor", label: "Cavalo" },
  { value: "trailer", label: "Carreta" },
  { value: "truck", label: "Caminhão" },
  { value: "van", label: "Van" },
  { value: "utility", label: "Utilitário" },
  { value: "other", label: "Outro" },
];

export const DEFAULT_RANGE: TimeRange = { from: "08:00", to: "18:00" };
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const dayLabel = (day: string): string => WEEK_DAYS.find((entry) => entry.value === day)?.label ?? day;

export function readSettings(extras: Record<string, unknown>): SettingsDef {
  const settings = extras.settings;
  return settings && typeof settings === "object" ? (settings as SettingsDef) : {};
}

/**
 * Aplica o patch em `extras.settings` sem emitir chaves vazias (nem false, que é o default).
 * Campos que a tela não edita (source_system, source_form_id, source_version…) seguem intactos.
 * Se `settings` ficar vazio, a chave some, como num template antigo.
 */
export function patchSettings(extras: Record<string, unknown>, patch: Partial<SettingsDef>): Record<string, unknown> {
  const current = readSettings(extras);
  // `require_final_signature` ausente = true: só `false` é gravado. Ligar de novo remove a chave
  // (mantém um `true` explícito que já existia), para o template antigo não ganhar chave nova.
  const { require_final_signature: signature, ...others } = patch;
  let next = applyPatch<SettingsDef>(current, others, { dropFalse: true });
  if ("require_final_signature" in patch) {
    const { require_final_signature: _old, ...withoutSignature } = next;
    void _old;
    if (signature === false) next = { ...withoutSignature, require_final_signature: false };
    else next = current.require_final_signature === true ? { ...withoutSignature, require_final_signature: true } : withoutSignature;
  }
  const { settings: _previous, ...rest } = extras;
  void _previous;
  return Object.keys(next).length > 0 ? { ...rest, settings: next } : rest;
}

/** Remove a identificação de origem (formulário importado) de um schema, para a cópia não se passar por ele. */
export function clearSourceSettings<T extends { settings?: object }>(schema: T): T {
  const copy = structuredClone(schema);
  if (!copy.settings) return copy;
  const { source_system: _system, source_form_id: _form, source_version: _version, ...rest } = copy.settings as SettingsDef;
  void _system; void _form; void _version;
  const { settings: _old, ...others } = copy;
  void _old;
  return (Object.keys(rest).length > 0 ? { ...others, settings: rest } : others) as T;
}

/* ---------- tipos de veículo ---------- */

export function addAssetKind(kinds: string[] | undefined, raw: string): string[] {
  const value = raw.trim();
  const current = kinds ?? [];
  return value === "" || current.includes(value) ? current : [...current, value];
}

/* ---------- restrição de horário ---------- */

export function periodFor(periods: TimePeriodDef[] | undefined, day: string): TimePeriodDef | undefined {
  return periods?.find((period) => period.week_day === day);
}

export function toggleDay(periods: TimePeriodDef[] | undefined, day: string, enabled: boolean): TimePeriodDef[] {
  const current = periods ?? [];
  if (!enabled) return current.filter((period) => period.week_day !== day);
  if (periodFor(current, day)) return current;
  const order = WEEK_DAYS.map((entry) => entry.value);
  const added = [...current, { week_day: day, hours: [{ ...DEFAULT_RANGE }] }];
  return added.sort((a, b) => (order.indexOf(a.week_day) + 1 || 99) - (order.indexOf(b.week_day) + 1 || 99));
}

export function updateRanges(periods: TimePeriodDef[] | undefined, day: string, update: (hours: TimeRange[]) => TimeRange[]): TimePeriodDef[] {
  return (periods ?? []).map((period) => (period.week_day === day ? { ...period, hours: update(period.hours) } : period));
}

/** Valida dias, formato HH:MM, from < to e sobreposição. Devolve a primeira mensagem de erro. */
export function validateTimeRestriction(settings: SettingsDef): string | undefined {
  const periods = settings.time_periods ?? [];
  if (settings.time_restriction_enabled === true && periods.length === 0) return "Restrição de horário ligada: marque pelo menos um dia com faixa de horário.";
  const seen = new Set<string>();
  for (const period of periods) {
    if (!WEEK_DAYS.some((entry) => entry.value === period.week_day)) return `Restrição de horário: o dia “${period.week_day}” não é válido.`;
    if (seen.has(period.week_day)) return `Restrição de horário: ${dayLabel(period.week_day)} aparece mais de uma vez.`;
    seen.add(period.week_day);
    if (period.hours.length === 0) return `Restrição de horário: ${dayLabel(period.week_day)} está sem faixa; adicione uma ou desmarque o dia.`;
    for (const range of period.hours) {
      if (!TIME_PATTERN.test(range.from) || !TIME_PATTERN.test(range.to)) return `Restrição de horário: informe os horários de ${dayLabel(period.week_day)} no formato HH:MM.`;
      if (range.from >= range.to) return `Restrição de horário: em ${dayLabel(period.week_day)}, o início (${range.from}) precisa ser menor que o fim (${range.to}).`;
    }
    const sorted = [...period.hours].sort((a, b) => a.from.localeCompare(b.from));
    for (let index = 1; index < sorted.length; index += 1) {
      const previous = sorted[index - 1];
      const current = sorted[index];
      if (previous && current && current.from < previous.to) return `Restrição de horário: as faixas de ${dayLabel(period.week_day)} se sobrepõem.`;
    }
  }
  return undefined;
}

/* ---------- campos de cabeçalho ---------- */

export const newHeaderField = (): HeaderFieldDef => ({ code: "", label: "" });

export const patchHeaderField = (field: HeaderFieldDef, patch: Partial<HeaderFieldDef>): HeaderFieldDef => applyPatch(field, patch, { keepEmpty: ["code", "label"] });

export function validateHeaderFields(settings: SettingsDef): string | undefined {
  const fields = settings.header_fields ?? [];
  const codes = new Set<string>();
  for (const field of fields) {
    const code = field.code.trim();
    const name = `Campo de cabeçalho “${field.label.trim() || code || "sem nome"}”`;
    if (!field.label.trim()) return `${name}: preencha o nome na tela.`;
    if (!code) return `${name}: preencha o nome interno (abra “Opções avançadas”).`;
    if (codes.has(code)) return `${name}: o nome interno “${code}” está repetido.`;
    codes.add(code);
    if (field.choice_list === true) {
      const options = (field.options ?? []).map((option) => option.trim());
      if (options.length === 0 || options.some((option) => option === "")) return `${name}: informe as opções da lista (nenhuma pode ficar vazia).`;
      if (new Set(options).size !== options.length) return `${name}: há opções repetidas.`;
    }
  }
  return undefined;
}

/** Valida tudo o que o painel "Configurações do formulário" edita. */
export function validateSettings(settings: SettingsDef): string | undefined {
  return validateTimeRestriction(settings) ?? validateHeaderFields(settings);
}
