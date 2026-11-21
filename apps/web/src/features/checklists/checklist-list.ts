/**
 * Lógica pura da lista de checklists realizados (Dados da operação): código curto, parâmetros da consulta,
 * filtro por responsável (usuário ou link), persistência na URL, paginação, agrupamento do gráfico e rótulos.
 */
import { addCalendarDays, dateTimeEnd, dateTimeStart } from "../shared/api";
import { MISSING_VALUE } from "../shared/labels";
import { canAdminAnonymizePerson, canConfirmPersonAnonymize } from "../shared/lgpd-anonymize";
import type { AppSearch } from "../shared/search";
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

export const LINK_RESPONDER_PREFIX = "link:";

function normalizePersonKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR")
    .replace(/\s+/g, " ")
    .trim();
}

/** Valor do seletor de responsável para quem respondeu pelo link (`link:<nome>`). */
export function encodeLinkResponder(name: string): string {
  return `${LINK_RESPONDER_PREFIX}${name.replace(/\s+/g, " ").trim()}`;
}

/** Separa o valor do seletor de responsável entre id de usuário e nome de quem respondeu pelo link. */
export function parseResponsibleFilter(raw: string | undefined): { inspectorUserId?: string; linkResponder?: string } {
  const trimmed = raw?.trim();
  if (!trimmed) return {};
  if (trimmed.startsWith(LINK_RESPONDER_PREFIX)) {
    const name = trimmed.slice(LINK_RESPONDER_PREFIX.length).replace(/\s+/g, " ").trim();
    return name ? { linkResponder: name } : {};
  }
  return { inspectorUserId: trimmed };
}

/** Confere se o checklist veio por link e foi respondido pela pessoa escolhida (sem diferenciar maiúsculas e acentos). */
export function matchesLinkResponder(
  item: { origin?: string; responder_name?: string | null },
  linkResponder: string | undefined,
): boolean {
  if (!linkResponder) return true;
  if (item.origin !== "link") return false;
  const candidate = item.responder_name ? normalizePersonKey(item.responder_name) : "";
  const expected = normalizePersonKey(linkResponder);
  return Boolean(expected) && candidate === expected;
}

/**
 * Opções do filtro de responsável: usuários da empresa seguidos de quem respondeu pelo link,
 * distinguido como "<Nome> (pelo link)".
 */
export function buildResponsibleOptions(
  users: readonly { id: string; name: string }[],
  linkChecklists: readonly { origin?: string; responder_name?: string | null }[],
  activeValue?: string,
): { value: string; label: string }[] {
  const options: { value: string; label: string }[] = users.map((user) => ({ value: user.id, label: user.name }));
  const byKey = new Map<string, string>();
  for (const item of linkChecklists) {
    if (item.origin && item.origin !== "link") continue;
    const clean = item.responder_name?.replace(/\s+/g, " ").trim();
    if (!clean || clean === MISSING_VALUE) continue;
    const key = normalizePersonKey(clean);
    if (key && !byKey.has(key)) byKey.set(key, clean);
  }
  const activeParsed = parseResponsibleFilter(activeValue);
  if (activeParsed.linkResponder) {
    const key = normalizePersonKey(activeParsed.linkResponder);
    if (key && !byKey.has(key)) byKey.set(key, activeParsed.linkResponder);
  }
  const linkNames = [...byKey.values()].sort((a, b) => a.localeCompare(b, "pt-BR"));
  for (const name of linkNames) {
    options.push({
      value: encodeLinkResponder(name),
      label: `${name} (pelo link)`,
    });
  }
  return options;
}

export interface ListFilters {
  unitId?: string;
  vehicleId?: string;
  inspectorUserId?: string;
  /** Nome de quem respondeu pelo link (filtrado na tela; `GET /checklists` está no contrato OpenAPI sem este parâmetro). */
  linkResponder?: string;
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

/** Combinação vazia por definição: responsável "pelo link" junto com origem "Aplicativo". */
export function isContradictoryChecklistFilter(filters: ListFilters): boolean {
  return Boolean(filters.linkResponder && filters.origin === "app");
}

/** Parâmetros de GET /checklists. Item e texto só entram juntos e só com formulário escolhido. */
export function buildListQuery(filters: ListFilters, period: Period, timeZone: string, limit: PageSize | number, cursor?: string) {
  const question = filters.templateId && isQuestionFilterActive(filters.question) ? filters.question : undefined;
  const effectiveOrigin: ChecklistOrigin | undefined = filters.linkResponder
    ? (filters.origin ?? "link")
    : filters.origin;
  return {
    unit_id: filters.unitId,
    vehicle_id: filters.vehicleId,
    inspector_user_id: filters.linkResponder ? undefined : filters.inspectorUserId,
    result: filters.result,
    template_id: filters.templateId,
    attention: filters.attention ? true : undefined,
    origin: effectiveOrigin,
    item_code: question?.itemCode,
    answer_contains: question?.mode === "contains" ? question.text.trim() : undefined,
    answer_not_contains: question?.mode === "not_contains" ? question.text.trim() : undefined,
    from: dateTimeStart(period.from, timeZone),
    to: dateTimeEnd(period.to, timeZone),
    cursor,
    limit,
  };
}

/** Parâmetros de GET /checklists/series (os mesmos filtros da tabela, exceto `linkResponder`, que é só da tela). */
export function buildSeriesQuery(filters: ListFilters, period: Period, timeZone: string, bucket: SeriesBucket) {
  const question = filters.templateId && isQuestionFilterActive(filters.question) ? filters.question : undefined;
  return {
    unit_id: filters.unitId,
    template_id: filters.templateId,
    vehicle_id: filters.vehicleId,
    inspector_user_id: filters.linkResponder ? undefined : filters.inspectorUserId,
    result: filters.result,
    attention: filters.attention ? true : undefined,
    origin: filters.origin,
    item_code: question?.itemCode,
    answer_contains: question?.mode === "contains" ? question.text.trim() : undefined,
    answer_not_contains: question?.mode === "not_contains" ? question.text.trim() : undefined,
    from: dateTimeStart(period.from, timeZone),
    to: dateTimeEnd(period.to, timeZone),
    bucket,
  };
}

export const SERIES_LINK_RESPONDER_NOTICE = "O gráfico não considera o filtro de quem respondeu pelo link.";

/** Aviso discreto do gráfico quando o filtro ativo é de quem respondeu pelo link (aplicado só na tabela). */
export function seriesFilterNotice(filters: ListFilters): string | undefined {
  return filters.linkResponder?.trim() ? SERIES_LINK_RESPONDER_NOTICE : undefined;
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

export const CHECKLIST_ATTENTION_VALUE = "problems";

/** Parâmetros do endereço lidos pela tela de Checklists (declarados em `AppSearch` e validados no roteador). */
export type ChecklistSearch = AppSearch;

export interface ChecklistUrlState {
  responsible?: string;
  result?: AppSearch["result"];
  templateId?: string;
  attention: boolean;
  origin?: ChecklistOrigin;
  question?: QuestionFilter;
  pageSize: PageSize;
}

function parseOriginParam(raw: string | undefined): ChecklistOrigin | undefined {
  return raw === "app" || raw === "link" ? raw : undefined;
}

function parseModeParam(raw: string | undefined): QuestionFilter["mode"] {
  return raw === "not_contains" ? "not_contains" : "contains";
}

function parsePageSizeParam(raw: string | number | undefined): PageSize {
  const num = typeof raw === "number" ? raw : Number(raw);
  return isPageSize(num) ? num : 20;
}

/** Lê todos os filtros da tela de Checklists a partir dos parâmetros da URL (`useSearch`). */
export function parseChecklistSearch(search: Partial<ChecklistSearch>): ChecklistUrlState {
  const templateId = search.formulario?.trim() || undefined;
  const origin = parseOriginParam(search.origem);
  const itemCode = search.questao?.trim() ?? "";
  const text = search.texto?.trim() ?? "";
  const mode = parseModeParam(search.modo);
  const question: QuestionFilter | undefined =
    templateId && itemCode && text ? { itemCode, mode, text } : undefined;
  const attention =
    search.attention === CHECKLIST_ATTENTION_VALUE ||
    search.attention === "true" ||
    search.attention === "1";
  const responsible = search.inspector_user_id?.trim() || undefined;
  const result =
    search.result === "approved" ||
    search.result === "approved_with_restrictions" ||
    search.result === "rejected"
      ? search.result
      : undefined;
  const pageSize = parsePageSizeParam(search.linhas);
  return {
    responsible,
    result,
    templateId,
    attention,
    origin,
    question,
    pageSize,
  };
}

/** Grava os filtros da tela de Checklists nos parâmetros da rota, preservando empresa, filial e período. */
export function buildChecklistSearch(previous: AppSearch, next: ChecklistUrlState): ChecklistSearch {
  const activeQuestion = next.templateId && isQuestionFilterActive(next.question) ? next.question : undefined;
  return {
    ...previous,
    inspector_user_id: next.responsible || undefined,
    result: next.result,
    attention: next.attention ? CHECKLIST_ATTENTION_VALUE : undefined,
    formulario: next.templateId || undefined,
    origem: next.origin,
    questao: activeQuestion?.itemCode,
    modo: activeQuestion?.mode,
    texto: activeQuestion?.text.trim(),
    linhas: next.pageSize !== 20 ? `${next.pageSize}` : undefined,
  };
}

/** Limpa todos os filtros da tela de Checklists, preservando empresa, filial do topo, período e linhas por página. */
export function clearChecklistSearch(previous: AppSearch, pageSize: PageSize = 20): ChecklistSearch {
  return {
    tenant: previous.tenant,
    unit: previous.unit,
    period: previous.period,
    from: previous.from,
    to: previous.to,
    tour: previous.tour,
    linhas: pageSize !== 20 ? `${pageSize}` : undefined,
  };
}

/** Indica se a soma de `/checklists/series` reflete exatamente os mesmos filtros ativos na tabela. */
export function canUseSeriesTotal(filters: ListFilters): boolean {
  return !filters.linkResponder?.trim();
}

/** Soma o total do período (ou só os com problema, quando `attention` está marcado) a partir de `/checklists/series`. */
export function sumSeriesTotal(
  points: readonly { count: number; nok_count?: number }[] | undefined,
  attention = false,
): number | undefined {
  if (!points) return undefined;
  let sum = 0;
  for (const point of points) {
    sum += attention ? (point.nok_count ?? 0) : point.count;
  }
  return sum;
}

export interface ChecklistPaginationInfo {
  rangeText: string;
  pageText: string;
  totalKnown: boolean;
  total?: number;
  totalPages?: number;
}

/**
 * Texto de contagem e página da tabela de checklists:
 * - quando não há próxima página ou o total exato é conhecido: "Exibindo 1 - 20 de 303" e "Página 1 de 16";
 * - quando há mais páginas e o servidor não devolve total para o filtro: "Exibindo 1 - 20 de mais de 20" e "Página 1".
 */
export function checklistPaginationInfo(params: {
  page: number;
  pageSize: PageSize;
  before: number;
  shown: number;
  hasNext: boolean;
  exactTotal?: number;
}): ChecklistPaginationInfo {
  const fmt = new Intl.NumberFormat("pt-BR");
  const safePage = Math.max(1, params.page);

  if (!params.hasNext) {
    const total = params.before + params.shown;
    const pages = total === 0 ? 1 : safePage;
    const rangeText =
      params.shown === 0
        ? `Exibindo 0 de ${fmt.format(total)}`
        : `Exibindo ${fmt.format(params.before + 1)} - ${fmt.format(total)} de ${fmt.format(total)}`;
    return {
      rangeText,
      pageText: `Página ${fmt.format(Math.min(safePage, pages))} de ${fmt.format(pages)}`,
      totalKnown: true,
      total,
      totalPages: pages,
    };
  }

  const seen = params.before + params.shown;
  if (params.exactTotal !== undefined && params.exactTotal > seen) {
    const total = params.exactTotal;
    const pages = Math.max(safePage + 1, Math.ceil(total / params.pageSize));
    const rangeText =
      params.shown === 0
        ? `Exibindo 0 de ${fmt.format(total)}`
        : `Exibindo ${fmt.format(params.before + 1)} - ${fmt.format(seen)} de ${fmt.format(total)}`;
    return {
      rangeText,
      pageText: `Página ${fmt.format(safePage)} de ${fmt.format(pages)}`,
      totalKnown: true,
      total,
      totalPages: pages,
    };
  }

  const rangeText =
    params.shown === 0
      ? "Exibindo 0"
      : `Exibindo ${fmt.format(params.before + 1)} - ${fmt.format(seen)} de mais de ${fmt.format(seen)}`;
  return {
    rangeText,
    pageText: `Página ${fmt.format(safePage)}`,
    totalKnown: false,
  };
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

/** Confere se o administrador pode anonimizar quem respondeu este checklist por link. */
export function canAnonymizeChecklistResponder(input: {
  isAdmin: boolean;
  origin?: string | null;
  responderName?: string | null;
}): boolean {
  if (input.origin !== "link") return false;
  return canAdminAnonymizePerson({ isAdmin: input.isAdmin, name: input.responderName });
}

/** Confere se a digitação do nome de quem respondeu por link habilita a confirmação de anonimização. */
export function canConfirmChecklistResponderAnonymize(
  typedName: string,
  responderName: string | null | undefined,
  pending = false,
): boolean {
  return canConfirmPersonAnonymize({ typedName, expectedName: responderName, pending });
}
