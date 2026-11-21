/** Regras puras do quadro Kanban: tempo, selos de prazo, tarefas, menções, filtros, colunas da lista e atualização. */
import type {
  BatchCardFailure, Board, BoardCard, BoardMember, BoardStage, BoardTask, DeadlineRule, DueState, DurationUnit,
  MoveBatchResponse, SlaState, StageStep,
} from "../../../lib/ops/boards-api";

// ---------- Metas: minutos <-> (valor, unidade) ----------

export const UNIT_LABELS: Record<DurationUnit, string> = { days: "Dias", hours: "Horas", minutes: "Minutos" };
export const UNIT_OPTIONS = (Object.keys(UNIT_LABELS) as DurationUnit[]).map((value) => ({ value, label: UNIT_LABELS[value] }));
const UNIT_MINUTES: Record<DurationUnit, number> = { days: 1440, hours: 60, minutes: 1 };

/** Minutos de uma meta digitada. Vazio = sem meta (`null`); número inválido ou menor que 1 minuto = `undefined`. */
export function slaToMinutes(value: string, unit: DurationUnit): number | null | undefined {
  const text = value.trim();
  if (text === "") return null;
  const number = Number(text.replace(",", "."));
  if (!Number.isFinite(number) || number <= 0) return undefined;
  const minutes = Math.round(number * UNIT_MINUTES[unit]);
  return minutes >= 1 ? minutes : undefined;
}

/** Maior unidade que divide os minutos sem sobra (120 min = 2 Horas). */
export function minutesToSla(minutes: number | null): { value: string; unit: DurationUnit } {
  if (minutes === null || !Number.isFinite(minutes) || minutes <= 0) return { value: "", unit: "hours" };
  for (const unit of ["days", "hours", "minutes"] as const) {
    if (minutes % UNIT_MINUTES[unit] === 0) return { value: String(minutes / UNIT_MINUTES[unit]), unit };
  }
  return { value: String(minutes), unit: "minutes" };
}

/** Valor e unidade que o servidor guarda na etapa (o que o administrador digitou), com minutos como reserva. */
export function stageSlaField(stage: Pick<BoardStage, "sla_value" | "sla_unit" | "sla_minutes">): { value: string; unit: DurationUnit } {
  if (stage.sla_value !== null && stage.sla_value > 0) return { value: String(stage.sla_value), unit: stage.sla_unit };
  return minutesToSla(stage.sla_minutes);
}

/** Corpo do PATCH de meta. `undefined` quando o valor digitado é inválido. */
export function slaPatch(value: string, unit: DurationUnit): { sla_value: number | null; sla_unit: DurationUnit } | undefined {
  const text = value.trim();
  if (text === "") return { sla_value: null, sla_unit: unit };
  const number = Number(text.replace(",", "."));
  if (!Number.isFinite(number) || number <= 0 || slaToMinutes(text, unit) === undefined) return undefined;
  return { sla_value: number, sla_unit: unit };
}

/** Limite de vagas digitado: vazio = sem limite (`null`); inteiro >= 1; senão `undefined`. */
export function parseWipLimit(text: string): number | null | undefined {
  const value = text.trim();
  if (value === "") return null;
  if (!/^\d+$/.test(value)) return undefined;
  const number = Number(value);
  return number >= 1 ? number : undefined;
}

// ---------- Tempo ----------

/** "2 d 3 h 10 min", "5 h", "45 min". Valor negativo ou inválido vira "0 min". */
export function formatSpan(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes) || minutes <= 0) return "0 min";
  const total = Math.floor(minutes);
  const days = Math.floor(total / 1440);
  const hours = Math.floor((total % 1440) / 60);
  const rest = total % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days} d`);
  if (hours > 0) parts.push(`${hours} h`);
  if (rest > 0 || parts.length === 0) parts.push(`${rest} min`);
  return parts.join(" ");
}

/** Texto do cabeçalho da etapa: "Meta: 2 h / Atual: 1 h 5 min". `undefined` quando não há meta nem média. */
export function stageTimeLabel(stage: Pick<BoardStage, "sla_minutes" | "avg_minutes_in_stage">): string | undefined {
  const goal = stage.sla_minutes !== null ? `Meta: ${formatSpan(stage.sla_minutes)}` : undefined;
  const current = stage.avg_minutes_in_stage !== null ? `Atual: ${formatSpan(stage.avg_minutes_in_stage)}` : stage.sla_minutes !== null ? "Atual: --" : undefined;
  if (goal && current) return `${goal} / ${current}`;
  return goal ?? current;
}

/** "3 de 10" quando a etapa tem limite de vagas; só o número quando não tem. */
export function stageCountLabel(count: number, wipLimit: number | null): string {
  return wipLimit !== null ? `${count} de ${wipLimit}` : String(count);
}

export function stageIsFull(count: number, wipLimit: number | null): boolean {
  return wipLimit !== null && count > wipLimit;
}

// ---------- Selos de prazo ----------

export type BadgeTone = "ok" | "warn" | "fail" | "neutral";
export interface DeadlineBadge { label: string; detail?: string; tone: BadgeTone }

/** Selo da data de entrega: No prazo / Perto do limite / Atraso (+ "Restam <tempo>") / Concluída. `undefined` sem data. */
export function dueBadge(state: DueState, remainingMinutes: number | null): DeadlineBadge | undefined {
  const remaining = remainingMinutes !== null && Number.isFinite(remainingMinutes) ? remainingMinutes : null;
  switch (state) {
    case "done": return { label: "Concluída", tone: "ok" };
    case "late": return { label: "Atraso", detail: remaining !== null && remaining < 0 ? `há ${formatSpan(-remaining)}` : undefined, tone: "fail" };
    case "near": return { label: "Perto do limite", detail: remaining !== null && remaining > 0 ? `Restam ${formatSpan(remaining)}` : undefined, tone: "warn" };
    case "on_time": return { label: "No prazo", detail: remaining !== null && remaining > 0 ? `Restam ${formatSpan(remaining)}` : undefined, tone: "ok" };
    default: return undefined;
  }
}

/** Selo da meta da etapa (tempo na etapa contra a meta). `undefined` quando a etapa não tem meta. */
export function slaBadge(state: SlaState, limitMinutes: number | null): DeadlineBadge | undefined {
  const detail = limitMinutes !== null ? `Meta: ${formatSpan(limitMinutes)}` : undefined;
  switch (state) {
    case "late": return { label: "Atraso", detail, tone: "fail" };
    case "near": return { label: "Perto do limite", detail, tone: "warn" };
    case "on_time": return { label: "No prazo", detail, tone: "ok" };
    default: return undefined;
  }
}

/** Texto de ajuda com a regra de prazo que o servidor aplica. */
export function deadlineRuleText(rule: DeadlineRule): string {
  return `Perto do limite: o tempo na etapa já passou de ${rule.sla_near_percent}% da meta da etapa; na data de entrega, restam menos de ${rule.due_near_percent}% do tempo entre a abertura e a data de entrega. Atraso: passou da meta ou da data.`;
}

// ---------- Tarefas ----------

export function taskProgress(tasks: readonly Pick<BoardTask, "done">[]): { done: number; total: number; percent: number } {
  const total = tasks.length;
  const done = tasks.filter((task) => task.done).length;
  return { done, total, percent: total === 0 ? 0 : Math.round((done / total) * 100) };
}

/** Texto do botão que esconde/mostra as tarefas concluídas (sem acento em "concluidas", como na referência). */
export function doneToggleLabel(hidden: boolean, doneCount: number): string {
  return hidden ? `Mostrar concluidas (${doneCount})` : "Esconder concluidas";
}

export function visibleTasks<T extends Pick<BoardTask, "done">>(tasks: readonly T[], hideDone: boolean): T[] {
  return hideDone ? tasks.filter((task) => !task.done) : [...tasks];
}

// ---------- Menção (@) ----------

export interface MentionQuery { start: number; query: string }
export interface PickedMention { id: string; name: string }

/** `@trecho` em andamento logo antes do cursor: o `@` precisa abrir a frase ou vir depois de espaço, e o trecho não tem espaço. */
export function findMentionQuery(text: string, cursor: number): MentionQuery | null {
  const before = text.slice(0, Math.max(0, Math.min(cursor, text.length)));
  const at = before.lastIndexOf("@");
  if (at < 0) return null;
  if (at > 0 && !/\s/.test(before[at - 1] ?? "")) return null;
  const query = before.slice(at + 1);
  if (/\s/.test(query)) return null;
  return { start: at, query };
}

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Membros cujo nome contém o trecho (sem diferenciar maiúsculas e acentos), até `limit`. */
export function filterMembers(members: readonly BoardMember[], query: string, limit = 8): BoardMember[] {
  const needle = fold(query.trim());
  return members.filter((member) => needle === "" || fold(member.name).includes(needle)).slice(0, limit);
}

/** Troca `@trecho` por `@Nome ` e devolve o texto novo e onde fica o cursor. */
export function insertMention(text: string, mention: MentionQuery, cursor: number, member: BoardMember): { text: string; cursor: number } {
  const insert = `@${member.name} `;
  const next = text.slice(0, mention.start) + insert + text.slice(cursor);
  return { text: next, cursor: mention.start + insert.length };
}

/** Ids de quem ainda aparece como `@Nome` no texto (sem repetir). */
export function buildMentionIds(text: string, picked: readonly PickedMention[]): string[] {
  const ids: string[] = [];
  for (const item of picked) {
    if (ids.includes(item.id)) continue;
    const needle = `@${item.name}`;
    let from = 0;
    for (;;) {
      const index = text.indexOf(needle, from);
      if (index < 0) break;
      const next = text[index + needle.length];
      const startsWord = index === 0 || /\s/.test(text[index - 1] ?? "");
      if (startsWord && (next === undefined || !/[\p{L}\p{N}]/u.test(next))) { ids.push(item.id); break; }
      from = index + 1;
    }
  }
  return ids;
}

// ---------- Filtros ----------

export type SortOrder = "due_date" | "newest_in_stage" | "oldest_in_stage";
export type DeadlineFilter = "all" | "late" | "none" | "tasks_overdue";
export type SlaFilter = "all" | "on_time" | "near" | "late";
export type CriticalityFilter = "all" | "low" | "medium" | "high" | "urgent";
export type KindFilter = "all" | "corrective" | "preventive";

export interface BoardFilters {
  stage: string;
  order: SortOrder | "";
  deadline: DeadlineFilter;
  sla: SlaFilter;
  /** "all" | "none" (sem etiquetas) | id da etiqueta. */
  label: string;
  responsible: string;
  executor: string;
  unit: string;
  criticality: CriticalityFilter;
  kind: KindFilter;
}

export const ALL = "all";
export const DEFAULT_FILTERS: BoardFilters = {
  stage: ALL, order: "", deadline: "all", sla: "all", label: ALL, responsible: ALL, executor: ALL, unit: ALL, criticality: "all", kind: "all",
};

export const ORDER_OPTIONS: { value: SortOrder; label: string }[] = [
  { value: "due_date", label: "Por data de entrega" },
  { value: "newest_in_stage", label: "Mais recente na etapa" },
  { value: "oldest_in_stage", label: "Mais antigo na etapa" },
];
export const DEADLINE_OPTIONS: { value: DeadlineFilter; label: string }[] = [
  { value: "all", label: "Todos os prazos" },
  { value: "late", label: "Atrasadas" },
  { value: "none", label: "Sem data de entrega" },
  { value: "tasks_overdue", label: "Tarefas atrasadas" },
];
export const SLA_OPTIONS: { value: SlaFilter; label: string }[] = [
  { value: "all", label: "Todos os SLA" },
  { value: "on_time", label: "SLA no prazo" },
  { value: "near", label: "SLA no limite do prazo" },
  { value: "late", label: "SLA fora do prazo" },
];
export const CRITICALITY_FILTER_OPTIONS: { value: CriticalityFilter; label: string }[] = [
  { value: "all", label: "Todas" },
  { value: "low", label: "Baixa" },
  { value: "medium", label: "Média" },
  { value: "high", label: "Alta" },
  { value: "urgent", label: "Urgente" },
];
export const KIND_FILTER_OPTIONS: { value: KindFilter; label: string }[] = [
  { value: "all", label: "Todas" },
  { value: "corrective", label: "Corretiva" },
  { value: "preventive", label: "Preventiva" },
];

/**
 * Query string do GET do quadro. Só entra o que foi escolhido. `topUnitId` é o filtro de filial do topo da página:
 * vale quando nenhuma filial foi escolhida na barra do quadro.
 */
export function boardQueryString(filters: BoardFilters, topUnitId?: string): string {
  const params = new URLSearchParams();
  if (filters.stage !== ALL) params.set("stage", filters.stage);
  if (filters.order) params.set("order", filters.order);
  if (filters.deadline === "late" || filters.deadline === "none") params.set("due", filters.deadline);
  if (filters.deadline === "tasks_overdue") params.set("tasks_overdue", "1");
  if (filters.sla !== "all") params.set("sla", filters.sla);
  if (filters.label === "none") params.set("no_labels", "1");
  else if (filters.label !== ALL) params.set("label_id", filters.label);
  if (filters.responsible !== ALL) params.set("responsible_id", filters.responsible);
  if (filters.executor !== ALL) params.set("executor_id", filters.executor);
  const unit = filters.unit !== ALL ? filters.unit : topUnitId;
  if (unit) params.set("unit_id", unit);
  if (filters.criticality !== "all") params.set("criticality", filters.criticality);
  if (filters.kind !== "all") params.set("kind", filters.kind);
  const text = params.toString();
  return text ? `?${text}` : "";
}

export function hasActiveFilters(filters: BoardFilters): boolean {
  return (Object.keys(DEFAULT_FILTERS) as (keyof BoardFilters)[]).some((key) => filters[key] !== DEFAULT_FILTERS[key]);
}

// ---------- Etapas e cartões ----------

export const STEP_OPTIONS: { value: StageStep; label: string }[] = [
  { value: "open", label: "Aberta" },
  { value: "in_progress", label: "Em andamento" },
  { value: "waiting_parts", label: "Aguardando peças" },
  { value: "waiting_approval", label: "Aguardando aprovação" },
  { value: "completed", label: "Concluída" },
];
export const STEP_HELP = "A situação é o que o resto do sistema entende desta etapa (por exemplo, o que aparece na lista de Serviços e quando o ativo é liberado). O nome da etapa pode ser qualquer um.";

export function stepLabel(step: StageStep): string {
  return STEP_OPTIONS.find((option) => option.value === step)?.label ?? step;
}

export function sortStages<T extends Pick<BoardStage, "position">>(stages: readonly T[]): T[] {
  return [...stages].sort((a, b) => a.position - b.position);
}

/** Cartão "asset:<id>" (ativo no processo, ainda sem O.S. detalhada). */
export function cardIsAsset(card: Pick<BoardCard, "id"> & { kind?: string }): boolean {
  return card.id.startsWith("asset:") || card.kind === "asset";
}

/** Cartão que o usuário pode mover: O.S. não cancelada ou cartão de ativo (não é não conformidade sem O.S.), e o usuário opera. */
export function cardIsMovable(card: Pick<BoardCard, "id" | "cancelled"> & { kind?: string }, canOperate: boolean): boolean {
  return canOperate && !card.cancelled && (card.id.startsWith("os:") || cardIsAsset(card));
}

/**
 * Quem faz o quê no quadro. Mover cartões, tarefas, etiquetas e comentários é de quem opera (gestor e administrador);
 * criar, editar, mover e excluir quadros ou etapas é só do administrador, igual ao servidor.
 */
export function quadroPermissions(access: { canOperate: boolean; isAdmin: boolean }): { canOperate: boolean; canManageStages: boolean; canManageBoards: boolean } {
  return { canOperate: access.canOperate, canManageStages: access.isAdmin, canManageBoards: access.isAdmin };
}

// ---------- Seletor de quadros ----------

export function sortBoards<T extends Pick<Board, "id" | "position">>(boards: readonly T[]): T[] {
  return [...boards].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
}

/**
 * Escolhe o quadro ativo: o de `selectedId` se existir na empresa; senão o quadro padrão
 * (o primeiro quadro de manutenção na ordem da empresa, ou o primeiro da lista).
 */
export function selectActiveBoard<T extends Pick<Board, "id" | "position" | "kind">>(boards: readonly T[], selectedId: string | null | undefined): T | undefined {
  const ordered = sortBoards(boards);
  if (ordered.length === 0) return undefined;
  if (selectedId) {
    const found = ordered.find((board) => board.id === selectedId);
    if (found) return found;
  }
  return ordered.find((board) => board.kind === "maintenance") ?? ordered[0];
}

/** Total de cartões do quadro (soma das etapas sem filtro; usa `cards.length` como reserva). */
export function boardTotalCards(board: { columns?: readonly Pick<BoardStage, "card_count">[]; cards?: readonly unknown[] }): number {
  if (board.columns && board.columns.length > 0) {
    return board.columns.reduce((sum, col) => sum + (col.card_count ?? 0), 0);
  }
  return board.cards?.length ?? 0;
}

/** Rótulo do quadro no seletor do topo: nome + total de cartões. */
export function boardOptionLabel(board: Pick<Board, "name" | "kind"> & { columns?: readonly Pick<BoardStage, "card_count">[]; cards?: readonly unknown[] }): string {
  const count = boardTotalCards(board);
  return `${board.name} (${count})`;
}

export function boardMoveDisabled(boards: readonly Pick<Board, "id" | "position">[], boardId: string, direction: "left" | "right"): boolean {
  const ordered = sortBoards(boards);
  const index = ordered.findIndex((board) => board.id === boardId);
  if (index < 0) return true;
  return direction === "left" ? index === 0 : index === ordered.length - 1;
}

/** Motivo pelo qual o quadro não pode ser excluído (`undefined` quando pode excluir). */
export function boardDeleteDisabledReason(
  boards: readonly Pick<Board, "id">[],
  board: Pick<Board, "id"> & { columns?: readonly Pick<BoardStage, "card_count">[]; cards?: readonly unknown[] },
): string | undefined {
  if (boards.length <= 1) return "Não é possível excluir o último quadro da empresa.";
  if (boardTotalCards(board) > 0) return "Este quadro tem cartões. Mova os cartões para outro quadro antes de excluí-lo.";
  return undefined;
}

/** Cartões "nc:" (não conformidade sem O.S.) não têm etiquetas, tarefas nem data de entrega. */
export function cardIsOrder(card: Pick<BoardCard, "id">): boolean {
  return card.id.startsWith("os:");
}

/** Mover para uma etapa de situação "Concluída" pede confirmação. */
export function moveNeedsConfirmation(target: Pick<BoardStage, "step">): boolean {
  return target.step === "completed";
}

/** Código da O.S. ou, no cartão de não conformidade, a placa. */
export function cardCode(card: Pick<BoardCard, "work_order_id" | "vehicle_plate">): string {
  return card.work_order_id || card.vehicle_plate;
}

export function stageMoveDisabled(stages: readonly Pick<BoardStage, "id">[], stageId: string, direction: "left" | "right"): boolean {
  const index = stages.findIndex((stage) => stage.id === stageId);
  if (index < 0) return true;
  return direction === "left" ? index === 0 : index === stages.length - 1;
}

// ---------- Data de entrega (input datetime-local) ----------

const pad = (value: number) => String(value).padStart(2, "0");

/** ISO -> "AAAA-MM-DDTHH:mm" no horário do navegador (vazio se inválido). */
export function isoToLocalInput(iso: string | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** "AAAA-MM-DDTHH:mm" do navegador -> ISO (UTC). Vazio ou inválido = `null`. */
export function localInputToIso(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

// ---------- Cores ----------

function hslToHex(hue: number, saturation: number, lightness: number): string {
  const s = saturation / 100;
  const l = lightness / 100;
  const k = (n: number) => (n + hue / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const channel = (n: number) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
  return `#${[channel(0), channel(8), channel(4)].map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

/** Paleta de 8 cores para etiquetas e etapas. */
export const COLOR_PALETTE: { name: string; value: string }[] = [
  { name: "Vermelho", hue: 4 }, { name: "Laranja", hue: 28 }, { name: "Amarelo", hue: 45 }, { name: "Verde", hue: 140 },
  { name: "Azul-petróleo", hue: 185 }, { name: "Azul", hue: 215 }, { name: "Roxo", hue: 265 }, { name: "Rosa", hue: 325 },
].map(({ name, hue }) => ({ name, value: hslToHex(hue, 65, 42) }));

export function isHexColor(value: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(value);
}

// ---------- Lista: colunas ----------

export const LIST_COLUMNS = [
  { key: "id", label: "ID" },
  { key: "description", label: "Descrição" },
  { key: "stage", label: "Etapas" },
  { key: "labels", label: "Etiqueta" },
  { key: "delivery", label: "Data de entrega" },
  { key: "members", label: "Membros" },
  { key: "tasks", label: "Tarefas" },
  { key: "time_in_stage", label: "Tempo na etapa" },
  { key: "time_in_process", label: "Tempo no processo" },
  { key: "comments", label: "Comentários" },
  { key: "last_moved", label: "Última movimentação" },
] as const;
export type ListColumnKey = (typeof LIST_COLUMNS)[number]["key"];
const LIST_KEYS = LIST_COLUMNS.map((column) => column.key) as ListColumnKey[];

/** Colunas que aparecem, na ordem da referência, a partir das escondidas. Sempre sobra ao menos uma. */
export function visibleListColumns(hidden: readonly string[]): ListColumnKey[] {
  const visible = LIST_KEYS.filter((key) => !hidden.includes(key));
  return visible.length > 0 ? visible : [LIST_KEYS[0] as ListColumnKey];
}

/** Liga ou desliga uma coluna; recusa esconder a última visível. */
export function toggleListColumn(hidden: readonly string[], key: ListColumnKey): string[] {
  const isHidden = hidden.includes(key);
  if (isHidden) return hidden.filter((item) => item !== key);
  const next = [...hidden, key];
  return next.length >= LIST_KEYS.length ? [...hidden] : next;
}

/** Lê a preferência guardada (texto JSON); qualquer coisa fora do esperado vira "nenhuma escondida". */
export function parseHiddenColumns(raw: string | null): ListColumnKey[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const hidden = LIST_KEYS.filter((key) => parsed.includes(key));
    return hidden.length < LIST_KEYS.length ? hidden : [];
  } catch {
    return [];
  }
}

// ---------- Atualização automática ----------

export const REFRESH_OPTIONS = [5, 10, 20, 30] as const;
export const DEFAULT_REFRESH_MINUTES = 5;

/** Intervalo em minutos; `null` = desativado. */
export type RefreshMinutes = number | null;

export function parseRefreshPreference(raw: string | null): RefreshMinutes {
  if (raw === null) return DEFAULT_REFRESH_MINUTES;
  if (raw === "off") return null;
  const minutes = Number(raw);
  return (REFRESH_OPTIONS as readonly number[]).includes(minutes) ? minutes : DEFAULT_REFRESH_MINUTES;
}

export function serializeRefreshPreference(minutes: RefreshMinutes): string {
  return minutes === null ? "off" : String(minutes);
}

export function refreshIntervalMs(minutes: RefreshMinutes): number | false {
  return minutes === null ? false : minutes * 60_000;
}

export function refreshText(minutes: RefreshMinutes): string {
  return minutes === null ? "Carregamento automático desativado" : `Carregamento automático ativado de ${minutes} min`;
}

/** "14:05" do instante da última atualização; `undefined` se ainda não houve. */
export function updatedAtText(timestamp: number): string | undefined {
  if (!timestamp) return undefined;
  const date = new Date(timestamp);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// ---------- Cartão de ativo, seleção na lista e ações em lote ----------

export const ASSET_NEEDS_DETAIL_BADGE = "Falta detalhar";
export const ASSET_PANEL_HINT = "Detalhe a O.S. para usar tarefas, etiquetas, comentários e data de entrega.";
export const DETAIL_OS_SUCCESS_MESSAGE = "O.S. aberta.";
export const ADD_CARD_SUCCESS_MESSAGE = "Ativo adicionado ao processo.";
export const ADD_CARD_EMPTY_MESSAGE = "Nenhum ativo encontrado. Verifique se já está no fluxo.";
export const REMOVE_PROCESS_TITLE = "Remover do processo";
export const REMOVE_PROCESS_SUCCESS_MESSAGE = "Ativo removido com sucesso.";
export const REMOVE_PROCESS_DISABLED_REASON = "Só cartões de ativo sem O.S. saem do processo.";
export const SELECT_ALL_ARIA_LABEL = "Selecionar todos";
export const BATCH_MOVE_REQUIRED_MESSAGE = "Você precisa preencher os campos obrigatórios";
export const BATCH_MOVE_SUCCESS_MESSAGE = "Movimentação realizada com sucesso.";

/** No quadro da preventiva os cartões vêm dos planos; o botão "Adicionar card" não aparece. */
export function canAddCardToBoard(board: Pick<Board, "kind"> | undefined, canOperate: boolean): boolean {
  return Boolean(canOperate && board && board.kind !== "preventive");
}

/** Texto de ajuda na janela "Adicionar card". */
export function addCardStageHelpText(firstStageName: string): string {
  return `O ativo será incluído na etapa ${firstStageName}.`;
}

/** Texto de confirmação ao remover um ativo do processo pelo menu do cartão. */
export function removeFromProcessConfirmText(plate: string): string {
  return `Atenção: você está prestes a remover o ativo ${plate} do processo. A ação não poderá ser desfeita.`;
}

/** Texto de confirmação ao remover ativos em lote pela barra da lista. */
export function removeBatchConfirmText(count: number): string {
  return `Atenção: você está prestes a remover ${count} ${count === 1 ? "ativo" : "ativos"} do processo. A ação não poderá ser desfeita.`;
}

/** Rótulo acessível da caixa de seleção de cada linha na visão Lista. */
export function selectRowAriaLabel(card: Pick<BoardCard, "title" | "work_order_id" | "vehicle_plate">): string {
  return `Selecionar ${card.title || cardCode(card)}`;
}

/** Contador da barra de seleção em lote na visão Lista. */
export function selectionCountText(count: number): string {
  return `${count} ${count === 1 ? "selecionado" : "selecionados"}`;
}

/** Marca ou desmarca um cartão na seleção da visão Lista. */
export function toggleCardSelection(selectedIds: readonly string[], cardId: string): string[] {
  return selectedIds.includes(cardId) ? selectedIds.filter((id) => id !== cardId) : [...selectedIds, cardId];
}

/** Marca todos os cartões visíveis da lista, ou desmarca se todos já estiverem marcados. */
export function toggleSelectAllCards(cards: readonly Pick<BoardCard, "id">[], selectedIds: readonly string[]): string[] {
  if (cards.length === 0) return [];
  const visibleIds = cards.map((card) => card.id);
  const allSelected = visibleIds.every((id) => selectedIds.includes(id));
  if (allSelected) return selectedIds.filter((id) => !visibleIds.includes(id));
  const merged = new Set([...selectedIds, ...visibleIds]);
  return [...merged];
}

/** Filtra os cartões visíveis que estão selecionados na lista. */
export function filterSelectedCards<T extends Pick<BoardCard, "id">>(cards: readonly T[], selectedIds: readonly string[]): T[] {
  if (selectedIds.length === 0) return [];
  const set = new Set(selectedIds);
  return cards.filter((card) => set.has(card.id));
}

/** Motivo que desliga o botão "Remover do processo" na barra da lista (`undefined` quando todos os selecionados são cartões de ativo). */
export function batchRemoveDisabledReason(selectedCards: readonly (Pick<BoardCard, "id"> & { kind?: string })[]): string | undefined {
  if (selectedCards.length === 0) return undefined;
  return selectedCards.some((card) => !cardIsAsset(card)) ? REMOVE_PROCESS_DISABLED_REASON : undefined;
}

/** Quadros disponíveis no seletor "Processo" do diálogo Mover (sem o quadro da preventiva). */
export function movableProcessBoards<T extends Pick<Board, "id" | "position" | "kind">>(boards: readonly T[]): T[] {
  return sortBoards(boards).filter((board) => board.kind !== "preventive");
}

/** Etapas ordenadas do quadro escolhido no seletor "Processo" do diálogo Mover. */
export function stagesForProcessBoard<T extends Pick<BoardStage, "position">>(
  boards: readonly (Pick<Board, "id"> & { columns: readonly T[] })[],
  boardId: string,
): T[] {
  const found = boards.find((board) => board.id === boardId);
  return found ? sortStages(found.columns) : [];
}

/** Valida os campos obrigatórios Processo e Etapa do diálogo Mover em lote. */
export function validateBatchMoveInput(boardId: string, stageId: string): string | undefined {
  if (!boardId.trim() || !stageId.trim()) return BATCH_MOVE_REQUIRED_MESSAGE;
  return undefined;
}

/** Cabeçalho do resumo quando parte do lote não pôde ser movida. */
export function batchMoveFailureHeading(moved: number, failedCount: number): string {
  return `${moved} ${moved === 1 ? "movido" : "movidos"}. ${failedCount} ${failedCount === 1 ? "não pôde ser movido" : "não puderam ser movidos"}:`;
}

export interface BatchMoveSummary {
  allMoved: boolean;
  summaryText: string;
  failed: BatchCardFailure[];
  remainingSelectedIds: string[];
}

/** Resume o resultado de `move-batch` para fechar o diálogo ou exibir as falhas. */
export function summarizeBatchMove(result: MoveBatchResponse): BatchMoveSummary {
  if (result.failed.length === 0) {
    return {
      allMoved: true,
      summaryText: BATCH_MOVE_SUCCESS_MESSAGE,
      failed: [],
      remainingSelectedIds: [],
    };
  }
  return {
    allMoved: false,
    summaryText: batchMoveFailureHeading(result.moved, result.failed.length),
    failed: result.failed,
    remainingSelectedIds: result.failed.map((item) => item.card_id),
  };
}
