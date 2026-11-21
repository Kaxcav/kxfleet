/**
 * Regras puras do fluxo "Adicionar no processo" na lista de ativos:
 * - permissão (administrador e gestor);
 * - rótulo "{n} selecionados", filtragem de quadros (sem o da preventiva) e primeira etapa pré-selecionada;
 * - validação de campos obrigatórios e tratamento do resultado em lote (todos entraram, algum ficou de fora, erro).
 */
import type { Board, BoardStage } from "../../lib/ops/boards-api";
import type { AddAssetsToBoardResponse, SkippedBoardAsset } from "../../lib/ops/boards-assets-api";
import { canManageVehicle, type VehicleAccessContext } from "./vehicle-qr-rotate";

export const ADD_TO_PROCESS_BUTTON_LABEL = "Adicionar no processo";
export const CLEAR_SELECTION_BUTTON_LABEL = "Limpar seleção";
export const ADD_TO_PROCESS_DIALOG_TITLE = "Adicionar a um processo";
export const ADD_TO_PROCESS_DIALOG_DESCRIPTION = "Escolha o processo";
export const ADD_TO_PROCESS_FIELD_BOARD_LABEL = "Processo";
export const ADD_TO_PROCESS_FIELD_STAGE_LABEL = "Etapa";
export const ADD_TO_PROCESS_CONFIRM_LABEL = "Confirmar";

export const ADD_TO_PROCESS_SUCCESS_MESSAGE = "Ativos adicionados ao processo";
export const ADD_TO_PROCESS_SKIPPED_MESSAGE = "Um ou mais ativo já foi adicionado no processo.";
export const ADD_TO_PROCESS_ERROR_MESSAGE =
  "Não foi possível adicionar este ativo no processo. Tente novamente ou entre em contato com o suporte.";
export const ADD_TO_PROCESS_REQUIRED_MESSAGE = "Você precisa preencher os campos obrigatórios";

/** Texto da barra de seleção na lista de ativos: "{n} selecionados". */
export function formatSelectedAssetsCount(count: number): string {
  const safeCount = Math.max(0, Math.trunc(count));
  return `${safeCount} ${safeCount === 1 ? "selecionado" : "selecionados"}`;
}

/**
 * Só administrador (da empresa ou do parceiro) e gestor podem selecionar ativos e adicioná-los a um processo.
 * Usa a mesma decisão de quem gerencia ativos na tela.
 */
export function canAddAssetsToProcess(context: VehicleAccessContext | undefined): boolean {
  if (!context) return false;
  if (canManageVehicle(context)) return true;
  if (context.memberships === undefined) {
    const permissions = context.permissions ?? [];
    return permissions.includes("vehicles:write") || permissions.includes("ops:write");
  }
  return false;
}

export type ProcessBoardOption = Pick<Board, "id" | "name" | "kind" | "position" | "columns">;

/** Quadros disponíveis para "Adicionar a um processo": todos os da empresa, sem o quadro da preventiva. */
export function selectableProcessBoards<T extends ProcessBoardOption>(boards: readonly T[]): T[] {
  return boards
    .filter((board) => board.kind !== "preventive")
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
}

/** Etapas do quadro escolhido ordenadas por posição. */
export function stagesForProcessBoard(
  boards: readonly Pick<Board, "id" | "kind" | "columns">[],
  boardId: string,
): BoardStage[] {
  if (!boardId) return [];
  const board = boards.find((item) => item.id === boardId && item.kind !== "preventive");
  if (!board) return [];
  return [...board.columns].sort((a, b) => a.position - b.position);
}

/** Primeira etapa do quadro escolhido (já marcada por padrão ao escolher o processo). */
export function defaultStageIdForBoard(
  boards: readonly Pick<Board, "id" | "kind" | "columns">[],
  boardId: string,
): string {
  return stagesForProcessBoard(boards, boardId)[0]?.id ?? "";
}

/** Ao escolher um processo (quadro), marca automaticamente a primeira etapa dele. */
export function selectProcessBoard(
  boards: readonly Pick<Board, "id" | "kind" | "columns">[],
  boardId: string,
): { boardId: string; stageId: string } {
  if (!boardId) return { boardId: "", stageId: "" };
  const stages = stagesForProcessBoard(boards, boardId);
  if (stages.length === 0) {
    const boardExists = boards.some((item) => item.id === boardId && item.kind !== "preventive");
    return { boardId: boardExists ? boardId : "", stageId: "" };
  }
  return { boardId, stageId: stages[0]?.id ?? "" };
}

export type ValidateAddAssetsResult =
  | { ok: true; boardId: string; stageId: string; vehicleIds: string[] }
  | { ok: false; message: string };

/** Valida os campos obrigatórios antes de chamar a rota `POST /v1/ops/boards/assets/add`. */
export function validateAddAssetsToProcess(input: {
  boardId: string;
  stageId: string;
  vehicleIds: readonly string[];
  boards?: readonly Pick<Board, "id" | "kind" | "columns">[];
}): ValidateAddAssetsResult {
  const boardId = input.boardId.trim();
  const stageId = input.stageId.trim();
  const vehicleIds = Array.from(
    new Set(input.vehicleIds.map((id) => id.trim()).filter((id) => id.length > 0)),
  );

  if (!boardId || !stageId || vehicleIds.length === 0) {
    return { ok: false, message: ADD_TO_PROCESS_REQUIRED_MESSAGE };
  }

  if (input.boards) {
    const stages = stagesForProcessBoard(input.boards, boardId);
    if (!stages.some((stage) => stage.id === stageId)) {
      return { ok: false, message: ADD_TO_PROCESS_REQUIRED_MESSAGE };
    }
  }

  return { ok: true, boardId, stageId, vehicleIds };
}

export type AddAssetsBatchOutcome =
  | {
      kind: "all_added";
      message: string;
      added: number;
      skipped: SkippedBoardAsset[];
      clearSelection: true;
      closeDialog: true;
    }
  | {
      kind: "some_skipped";
      message: string;
      added: number;
      skipped: SkippedBoardAsset[];
      clearSelection: false;
      closeDialog: false;
    }
  | {
      kind: "error";
      message: string;
      added: 0;
      skipped: SkippedBoardAsset[];
      clearSelection: false;
      closeDialog: false;
    };

/** Interpreta a resposta de `POST /v1/ops/boards/assets/add`. */
export function evaluateAddAssetsResponse(response: AddAssetsToBoardResponse): AddAssetsBatchOutcome {
  const skipped: SkippedBoardAsset[] = (response.skipped ?? []).map((item) => ({
    vehicle_id: item.vehicle_id,
    plate: item.plate,
    reason: item.reason,
  }));

  if (skipped.length > 0) {
    return {
      kind: "some_skipped",
      message: ADD_TO_PROCESS_SKIPPED_MESSAGE,
      added: response.added,
      skipped,
      clearSelection: false,
      closeDialog: false,
    };
  }

  return {
    kind: "all_added",
    message: ADD_TO_PROCESS_SUCCESS_MESSAGE,
    added: response.added,
    skipped: [],
    clearSelection: true,
    closeDialog: true,
  };
}

/** Traduz qualquer falha da rota `POST /v1/ops/boards/assets/add` na mensagem padrão do diálogo. */
export function evaluateAddAssetsError(_error?: unknown): AddAssetsBatchOutcome {
  return {
    kind: "error",
    message: ADD_TO_PROCESS_ERROR_MESSAGE,
    added: 0,
    skipped: [],
    clearSelection: false,
    closeDialog: false,
  };
}
