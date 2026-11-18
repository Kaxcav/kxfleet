import type { TemplateSchema, TemplateSettings, TemplateTimePeriod, Vehicle } from "../../types";

// Regras puras de início do checklist (SPEC onda 2, E.1 a E.3): quais formulários se aplicam ao
// veículo, se o formulário pode ser iniciado agora (online / horário) e se o vistoriador escolhe.

export interface StartTemplate {
  id: string;
  name: string;
  schema: TemplateSchema;
}

/** Kinds de veículo do kxfleet (contrato `VehicleKind`). */
export const VEHICLE_KINDS: readonly string[] = ["tractor", "trailer", "truck", "van", "utility", "other"];

/**
 * `settings.asset_kinds`: se algum valor coincide com um kind do kxfleet, filtra por ele; valores
 * desconhecidos não filtram (lista vazia ou só desconhecidos = serve para todos).
 */
export function assetKindsFilter(settings: TemplateSettings | undefined): string[] {
  const known = (settings?.asset_kinds ?? []).map((value) => value.trim().toLowerCase()).filter((value) => VEHICLE_KINDS.includes(value));
  return [...new Set(known)];
}

/** O formulário se aplica a ALGUM dos veículos escolhidos (cavalo e/ou carreta)? */
export function templateAppliesTo(settings: TemplateSettings | undefined, vehicles: readonly Pick<Vehicle, "kind">[]): boolean {
  const kinds = assetKindsFilter(settings);
  if (kinds.length === 0) return true;
  return vehicles.some((vehicle) => kinds.includes(vehicle.kind));
}

export function applicableTemplates(templates: readonly StartTemplate[], vehicles: readonly Pick<Vehicle, "kind">[]): StartTemplate[] {
  return templates.filter((template) => templateAppliesTo(template.schema.settings, vehicles));
}

export type StartPlan =
  | { kind: "none"; reason: "no_templates" | "no_match" }
  | { kind: "single"; template: StartTemplate }
  | { kind: "choose"; templates: StartTemplate[] };

/** Com um só formulário aplicável segue direto (como antes); com mais de um o vistoriador escolhe. */
export function planStart(templates: readonly StartTemplate[], vehicles: readonly Pick<Vehicle, "kind">[]): StartPlan {
  if (templates.length === 0) return { kind: "none", reason: "no_templates" };
  const applicable = applicableTemplates(templates, vehicles);
  if (applicable.length === 0) return { kind: "none", reason: "no_match" };
  const [only] = applicable;
  if (applicable.length === 1 && only) return { kind: "single", template: only };
  return { kind: "choose", templates: applicable };
}

const WEEK_DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;
const WEEK_DAY_LABEL: Record<string, string> = {
  sunday: "domingo", monday: "segunda-feira", tuesday: "terça-feira", wednesday: "quarta-feira",
  thursday: "quinta-feira", friday: "sexta-feira", saturday: "sábado",
};

export interface TimeWindow { from: string; to: string }

function minutesOf(value: string): number | undefined {
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(value.trim());
  if (!match) return undefined;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours <= 24 && minutes <= 59 ? hours * 60 + minutes : undefined;
}

/** Janelas permitidas no dia da semana de `now` (hora local do aparelho), na ordem de início. */
export function windowsForDay(periods: readonly TemplateTimePeriod[] | undefined, now: Date): TimeWindow[] {
  const day = WEEK_DAYS[now.getDay()];
  const windows = (periods ?? [])
    .filter((period) => period.week_day.trim().toLowerCase() === day)
    .flatMap((period) => period.hours.map((hours) => ({ from: hours.from.slice(0, 5), to: hours.to.slice(0, 5) })));
  return windows.sort((a, b) => (minutesOf(a.from) ?? 0) - (minutesOf(b.from) ?? 0));
}

export type StartBlock =
  | { allowed: true }
  | { allowed: false; reason: "offline"; message: string }
  | { allowed: false; reason: "outside_hours"; message: string; windows: TimeWindow[] };

/**
 * Pode iniciar este formulário agora?
 * - `only_online`: exige conexão.
 * - `time_restriction_enabled`: a hora local (minuto a minuto, limites inclusivos) tem que cair numa
 *   janela do dia. Restrição ligada sem nenhuma janela cadastrada não bloqueia (evita travar o
 *   formulário por configuração incompleta).
 */
export function canStartTemplate(settings: TemplateSettings | undefined, context: { online: boolean; now: Date }): StartBlock {
  if (!settings) return { allowed: true };
  if (settings.only_online === true && !context.online) {
    return { allowed: false, reason: "offline", message: "Este formulário só pode ser preenchido com conexão. Conecte-se à internet para iniciar." };
  }
  if (settings.time_restriction_enabled === true && (settings.time_periods ?? []).length > 0) {
    const windows = windowsForDay(settings.time_periods, context.now);
    const current = context.now.getHours() * 60 + context.now.getMinutes();
    const inside = windows.some((window) => {
      const from = minutesOf(window.from);
      const to = minutesOf(window.to);
      return from !== undefined && to !== undefined && current >= from && current <= to;
    });
    if (!inside) {
      return { allowed: false, reason: "outside_hours", message: outsideHoursMessage(windows, context.now), windows };
    }
  }
  return { allowed: true };
}

export function outsideHoursMessage(windows: readonly TimeWindow[], now: Date): string {
  const day = WEEK_DAY_LABEL[WEEK_DAYS[now.getDay()] ?? "sunday"] ?? "hoje";
  if (windows.length === 0) return `Este formulário não pode ser iniciado em ${day}: não há horário permitido neste dia.`;
  const list = windows.map((window) => `${window.from} às ${window.to}`).join(" e ");
  return `Fora do horário permitido para este formulário. Horários de ${day}: ${list}.`;
}
