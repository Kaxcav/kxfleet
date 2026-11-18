import type { Schema } from "../shared/api";

export function formatCurrency(value: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
}

export function formatDecimal(value: number, digits = 1): string {
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(value);
}

export function formatPercent(value: number, digits = 1): string {
  return `${formatDecimal(value, digits)}%`;
}

export function formatHours(value: number): string {
  return `${formatDecimal(value, 1)} h`;
}

export function availability(total: number, rejected: number): number {
  return total > 0 ? Math.max(0, ((total - rejected) / total) * 100) : 0;
}

export function relativeChange(current: number, previous: number): number | undefined {
  return previous > 0 ? ((current - previous) / previous) * 100 : undefined;
}

function object(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function widgetNumber(result: Schema["WidgetResult"] | undefined): number {
  const value = object(result?.data).value;
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export function widgetRows(result: Schema["WidgetResult"] | undefined): Record<string, unknown>[] {
  const value = object(result?.data).rows;
  return Array.isArray(value) ? value.filter((row): row is Record<string, unknown> => typeof row === "object" && row !== null && !Array.isArray(row)) : [];
}

export function rowNumber(row: Record<string, unknown>, key: string): number {
  const value = row[key];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export function rowText(row: Record<string, unknown>, key: string, fallback = "—"): string {
  const value = row[key];
  return typeof value === "string" && value.length > 0 ? value : fallback;
}

/** Média, em horas, do tempo que os cartões estão na etapa atual (para "Atual" do quadro). `undefined` sem cartões. */
export function averageHoursInStage(enteredAt: readonly string[], now: Date): number | undefined {
  const hours = enteredAt
    .map((value) => (now.getTime() - new Date(value).getTime()) / 3_600_000)
    .filter((value) => Number.isFinite(value))
    .map((value) => Math.max(0, value));
  if (hours.length === 0) return undefined;
  return hours.reduce((sum, value) => sum + value, 0) / hours.length;
}

/** "3 de 5 vagas" ou "3 cartões" (etapa sem limite). */
export function stageCapacityLabel(count: number, limit: number | undefined): string {
  if (limit === undefined) return count === 1 ? "1 cartão" : `${count} cartões`;
  return `${count} de ${limit} ${limit === 1 ? "vaga" : "vagas"}`;
}

/** Nomes das etapas do quadro de manutenção, na ordem (nomes conhecidos pelos colaboradores). */
export const STAGE_TITLES = ["Triagem", "Em execução", "Aguardando peças", "Teste e liberação", "Liberado"] as const;

export type PreventiveStatusCode = "em_dia" | "proxima" | "vencida" | "sem_historico";

/** Régua da preventiva com os nomes que os colaboradores conhecem. */
export const PREVENTIVE_STATUS_LABELS: Record<PreventiveStatusCode, string> = {
  em_dia: "Em dia",
  proxima: "Perto de vencer",
  vencida: "Vencida",
  sem_historico: "Sem histórico de preventiva",
};

/** Filtro da régua. "todos" não inclui nada além da própria lista. */
export function preventiveStatusMatches(filter: PreventiveStatusCode | "todos", status: PreventiveStatusCode): boolean {
  return filter === "todos" || status === filter;
}

/** Quem decidiu a situação do ativo, em linguagem simples. */
export function preventiveDecisionLabel(decidedBy: "km" | "tempo" | "km_e_tempo" | ""): string {
  if (decidedBy === "km") return "Decidido pelo KM";
  if (decidedBy === "tempo") return "Decidido pelo tempo";
  if (decidedBy === "km_e_tempo") return "KM e tempo na mesma situação";
  return "";
}

/** Intervalos que o plano usa no cálculo, para o texto do calculador. */
export function preventiveBasisLabel(intervalKm: number, intervalDays: number): string {
  if (intervalKm > 0 && intervalDays > 0) return "KM e tempo (vale a pior situação dos dois)";
  if (intervalKm > 0) return "KM";
  if (intervalDays > 0) return "Tempo (dias)";
  return "Nenhum intervalo informado";
}

/** "AAAA-MM-DD" para "DD/MM/AAAA", sem passar por fuso horário. */
export function formatIsoDate(value: string | null | undefined): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "");
  return match ? `${match[3]}/${match[2]}/${match[1]}` : "—";
}
