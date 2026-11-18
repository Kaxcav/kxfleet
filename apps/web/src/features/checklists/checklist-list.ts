/**
 * Lógica pura da lista de checklists realizados (Dados da operação): código curto, parâmetros da consulta,
 * agrupamento do gráfico e rótulos. Sem React nem rede, para ser testada.
 */
import { addCalendarDays, dateTimeEnd, dateTimeStart } from "../shared/api";
import { MISSING_VALUE } from "../shared/labels";
import { PAGE_SIZES, type PageSize } from "../shared/table-format";
import type { EditableSchema } from "../cadastros/template-editor/types";

export type SeriesBucket = "day" | "week" | "month";

export const BUCKET_LABELS: Record<SeriesBucket, string> = { day: "Diário", week: "Semanal", month: "Mensal" };

/** Código curto estável: os 8 últimos caracteres do id (sem hífens), em maiúsculas. O id completo vai no title. */
export function shortCode(id: string | null | undefined): string {
  if (!id) return MISSING_VALUE;
  const compact = id.replaceAll("-", "");
  return compact.slice(-8).toUpperCase();
}

/** Número de dias do período (inclusivo), a partir de datas "AAAA-MM-DD". */
export function periodDays(from: string, to: string): number {
  const start = Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, Number(from.slice(8, 10)));
  const end = Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8, 10)));
  return Math.max(1, Math.round((end - start) / 86_400_000) + 1);
}

/** Agrupamento automático do gráfico pela duração do período: menos de 14 dias = diário; menos de 60 = semanal; senão mensal. */
export function bucketForPeriod(from: string, to: string): SeriesBucket {
  const days = periodDays(from, to);
  if (days < 14) return "day";
  if (days < 60) return "week";
  return "month";
}

export type ChecklistOrigin = "app" | "link";

export const ORIGIN_OPTIONS: readonly { value: ChecklistOrigin; label: string }[] = [
  { value: "app", label: "Aplicativo" },
  { value: "link", label: "Por link" },
];

/** Responsável a mostrar: quem respondeu por link, ou o vistoriador. Campos ausentes = como antes. */
export function responsibleOf(item: { origin?: string; responder_name?: string; inspector_name?: string | null }): { name: string; viaLink: boolean } {
  if (item.origin === "link") return { name: item.responder_name?.trim() || MISSING_VALUE, viaLink: true };
  return { name: item.inspector_name?.trim() || MISSING_VALUE, viaLink: false };
}

export interface ListFilters {
  unitId?: string;
  vehicleId?: string;
  inspectorUserId?: string;
  result?: "approved" | "approved_with_restrictions" | "rejected";
  templateId?: string;
  attention?: boolean;
  question?: QuestionFilter;
  /** Origem do checklist: aplicativo ou link de preenchimento; ausente = todos. */
  origin?: ChecklistOrigin;
}

export interface QuestionFilter {
  itemCode: string;
  mode: "contains" | "not_contains";
  text: string;
}

export interface Period { from: string; to: string }

/** Filtro por questão só vale com formulário, questão e texto preenchidos (uma questão por vez). */
export function isQuestionFilterActive(filter: QuestionFilter | undefined): filter is QuestionFilter {
  return Boolean(filter && filter.itemCode && filter.text.trim());
}

/** Parâmetros de GET /checklists (sem cursor). Item e texto só entram juntos e só com formulário escolhido. */
export function buildListQuery(filters: ListFilters, period: Period, timeZone: string, limit: PageSize | number, cursor?: string) {
  const question = filters.templateId && isQuestionFilterActive(filters.question) ? filters.question : undefined;
  return {
    unit_id: filters.unitId,
    vehicle_id: filters.vehicleId,
    inspector_user_id: filters.inspectorUserId,
    result: filters.result,
    template_id: filters.templateId,
    attention: filters.attention ? true : undefined,
    origin: filters.origin,
    item_code: question?.itemCode,
    answer_contains: question?.mode === "contains" ? question.text.trim() : undefined,
    answer_not_contains: question?.mode === "not_contains" ? question.text.trim() : undefined,
    from: dateTimeStart(period.from, timeZone),
    to: dateTimeEnd(period.to, timeZone),
    cursor,
    limit,
  };
}

/** Parâmetros de GET /checklists/series (os mesmos filtros da tabela que a série aceita). */
export function buildSeriesQuery(filters: ListFilters, period: Period, timeZone: string, bucket: SeriesBucket) {
  return {
    unit_id: filters.unitId,
    template_id: filters.templateId,
    from: dateTimeStart(period.from, timeZone),
    to: dateTimeEnd(period.to, timeZone),
    bucket,
  };
}

/** Período padrão: últimos 30 dias, quando o usuário ainda não escolheu nada. */
export function defaultPeriod(today: string): Period {
  return { from: addCalendarDays(today, -29), to: today };
}

const MONTHS = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

/** Rótulo do eixo do gráfico: dia "dd/MM", semana "dd/MM", mês "Jan/26". */
export function seriesLabel(bucketStart: string, bucket: SeriesBucket, timeZone = "America/Sao_Paulo"): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(bucketStart)).split("-");
  const [year = "", month = "01", day = "01"] = parts;
  if (bucket === "month") return `${MONTHS[Number(month) - 1] ?? month}/${year.slice(2)}`;
  return `${day}/${month}`;
}

// A variante por cursor ("Exibindo 21 - 40") mora em ../shared/table-format; reexportada para quem já importa daqui.
export { cursorRangeLabel } from "../shared/table-format";

export function isPageSize(value: number): value is PageSize {
  return (PAGE_SIZES as readonly number[]).includes(value);
}

export interface QuestionOption { code: string; label: string }

/** Tipos de item que não fazem sentido para "contém / não contém": mídia, assinatura e estruturais. */
const NON_FILTERABLE = new Set(["photo", "video", "attachment", "signature", "intro", "conclusion", "preview", "part_items", "change_operation", "os_category", "os_appointment"]);

/** Questões do formulário que dá para filtrar por texto, na ordem do formulário. */
export function questionOptions(schema: EditableSchema | undefined): QuestionOption[] {
  const options: QuestionOption[] = [];
  for (const section of schema?.sections ?? []) {
    for (const item of section.items) {
      // Questão sigilosa nunca casa no servidor: não é oferecida.
      if (NON_FILTERABLE.has(item.type) || item.confidential) continue;
      options.push({ code: item.code, label: item.label || item.code });
    }
  }
  return options;
}

/** Posição "01", "02"… da resposta na lista numerada. */
export function answerNumber(index: number): string {
  return String(index + 1).padStart(2, "0");
}

/** Endereço/valor opcional: "--" quando ausente. */
export function orMissing(value: string | number | null | undefined): string {
  return value === null || value === undefined || value === "" ? MISSING_VALUE : String(value);
}
