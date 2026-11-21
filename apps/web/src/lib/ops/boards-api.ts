/** Cliente do quadro Kanban configurável (`/ops/boards`): quadros por processo, etapas, cartões, etiquetas, tarefas e comentários. */
import { requestOpsStrict, type Criticality, type KanbanCard, type KanbanComment, type OffenderMetric, type ServiceOrderStep } from "../ops-api";

export type StageStep = Exclude<ServiceOrderStep, "cancelled">;
export type DurationUnit = "days" | "hours" | "minutes";
export type DueState = "none" | "on_time" | "near" | "late" | "done";
export type SlaState = "none" | "on_time" | "near" | "late";
export type BoardKind = "maintenance" | "preventive";
export type BoardCardKind = "corrective" | "preventive" | "asset";

export interface BoardLabel { id: string; name: string; color: string }
export interface BoardMember { id: string; name: string }
export interface BoardTask { id: string; title: string; done: boolean; due_at?: string; overdue: boolean }
export type BoardComment = KanbanComment;

export interface BoardStage {
  id: string;
  board_id?: string;
  title: string;
  position: number;
  step: StageStep;
  color: string;
  sla_minutes: number | null;
  sla_value: number | null;
  sla_unit: DurationUnit;
  wip_limit: number | null;
  /** Todos os cartões da etapa, sem filtro. */
  card_count: number;
  avg_minutes_in_stage: number | null;
  overdue_count: number;
}

export interface BoardCard extends Omit<KanbanCard, "comments" | "kind"> {
  kind?: BoardCardKind;
  comments: BoardComment[];
  /** Data de entrega (RFC3339); ausente = sem data. */
  due_at?: string;
  due_state: DueState;
  /** Negativo = atrasado há N minutos. */
  due_remaining_minutes: number | null;
  sla_state: SlaState;
  sla_limit_minutes: number | null;
  time_in_stage_minutes: number;
  time_in_process_minutes: number;
  last_moved_at: string;
  labels: BoardLabel[];
  tasks: BoardTask[];
  tasks_total: number;
  tasks_done: number;
  tasks_overdue: number;
  comments_count: number;
}

export interface Board {
  id: string;
  tenant_id: string;
  name: string;
  description: string;
  kind: BoardKind;
  position?: number;
  columns: BoardStage[];
  cards: BoardCard[];
}

export interface DeadlineRule { sla_near_percent: number; due_near_percent: number }

export interface BoardsResponse {
  items: Board[];
  offenders: OffenderMetric[];
  labels: BoardLabel[];
  members: BoardMember[];
  deadline_rule: DeadlineRule;
}

export interface StageCreateInput { board_id?: string; name?: string; color?: string; step?: StageStep; side: "left" | "right"; relative_to: string }
export interface StagePatch {
  name?: string;
  color?: string;
  step?: StageStep;
  sla_value?: number | null;
  sla_unit?: DurationUnit;
  wip_limit?: number | null;
}
export interface CardPatch { delivery_at?: string | null; label_ids?: string[] }
export interface AssetOption { id: string; plate: string; description: string; unit_name: string }
export interface BatchCardFailure { card_id: string; title: string; reason: string }
export interface MoveBatchResponse { moved: number; failed: BatchCardFailure[] }
export interface RemoveBatchResponse { removed: number; failed: BatchCardFailure[] }
export interface BatchAssetSkipped { vehicle_id: string; plate: string; reason: string }
export interface AddAssetsBatchResponse { added: number; skipped: BatchAssetSkipped[] }
export type { Criticality };

const json = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });
const base = "/ops/boards";

export const boardsApi = {
  list: (queryString: string) => requestOpsStrict<BoardsResponse>(`${base}${queryString}`),

  createBoard: (input: { name: string }) => requestOpsStrict<Board>(`${base}`, json("POST", input)),
  patchBoard: (boardId: string, patch: { name: string }) => requestOpsStrict<Board>(`${base}/${boardId}`, json("PATCH", patch)),
  moveBoard: (boardId: string, direction: "left" | "right") => requestOpsStrict<{ items: Board[] }>(`${base}/${boardId}/move`, json("POST", { direction })),
  deleteBoard: (boardId: string) => requestOpsStrict<{ ok: true }>(`${base}/${boardId}`, json("DELETE")),

  createStage: (input: StageCreateInput) => requestOpsStrict<{ stages: BoardStage[] }>(`${base}/stages`, json("POST", input)),
  patchStage: (id: string, patch: StagePatch) => requestOpsStrict<{ stages: BoardStage[] }>(`${base}/stages/${id}`, json("PATCH", patch)),
  moveStage: (id: string, direction: "left" | "right") => requestOpsStrict<{ stages: BoardStage[] }>(`${base}/stages/${id}/move`, json("POST", { direction })),
  deleteStage: (id: string) => requestOpsStrict<{ ok: true }>(`${base}/stages/${id}`, json("DELETE")),

  moveCard: (boardId: string, cardId: string, columnId: string) => requestOpsStrict<BoardCard>(`${base}/${boardId}/cards/${cardId}/move`, json("POST", { column_id: columnId })),
  createCard: (boardId: string, vehicleId: string, stageId?: string) =>
    requestOpsStrict<BoardCard>(`${base}/${boardId}/cards`, json("POST", stageId ? { vehicle_id: vehicleId, stage_id: stageId } : { vehicle_id: vehicleId })),
  detailCardOs: (boardId: string, cardId: string) =>
    requestOpsStrict<BoardCard>(`${base}/${boardId}/cards/${cardId}/detail-os`, json("POST")),
  deleteCard: (boardId: string, cardId: string) =>
    requestOpsStrict<{ ok: true }>(`${base}/${boardId}/cards/${cardId}`, json("DELETE")),
  searchAssets: (q: string, boardId?: string) =>
    requestOpsStrict<{ items: AssetOption[] }>(`${base}/assets/search`, json("POST", boardId ? { q, board_id: boardId } : { q })),
  addAssetsBatch: (vehicleIds: string[], stageId: string) =>
    requestOpsStrict<AddAssetsBatchResponse>(`${base}/assets/add`, json("POST", { vehicle_ids: vehicleIds, stage_id: stageId })),
  moveCardsBatch: (cardIds: string[], columnId: string) =>
    requestOpsStrict<MoveBatchResponse>(`${base}/cards/move-batch`, json("POST", { card_ids: cardIds, column_id: columnId })),
  removeCardsBatch: (cardIds: string[]) =>
    requestOpsStrict<RemoveBatchResponse>(`${base}/cards/remove-batch`, json("POST", { card_ids: cardIds })),
  patchCard: (boardId: string, cardId: string, patch: CardPatch) => requestOpsStrict<BoardCard>(`${base}/${boardId}/cards/${cardId}`, json("PATCH", patch)),

  addComment: (boardId: string, cardId: string, body: string, mentionIds: string[]) =>
    requestOpsStrict<BoardComment>(`${base}/${boardId}/cards/${cardId}/comments`, json("POST", { body, mention_ids: mentionIds })),
  addTask: (boardId: string, cardId: string, title: string, dueAt?: string) =>
    requestOpsStrict<BoardTask>(`${base}/${boardId}/cards/${cardId}/tasks`, json("POST", { title, due_at: dueAt })),
  toggleTask: (boardId: string, cardId: string, taskId: string) => requestOpsStrict<BoardTask>(`${base}/${boardId}/cards/${cardId}/tasks/${taskId}/toggle`, json("POST")),
  deleteTask: (boardId: string, cardId: string, taskId: string) => requestOpsStrict<{ ok: true }>(`${base}/${boardId}/cards/${cardId}/tasks/${taskId}`, json("DELETE")),

  createLabel: (input: { name: string; color: string }) => requestOpsStrict<BoardLabel>(`${base}/labels`, json("POST", input)),
  updateLabel: (id: string, patch: { name?: string; color?: string }) => requestOpsStrict<BoardLabel>(`${base}/labels/${id}`, json("PATCH", patch)),
  deleteLabel: (id: string) => requestOpsStrict<{ ok: true }>(`${base}/labels/${id}`, json("DELETE")),
};
