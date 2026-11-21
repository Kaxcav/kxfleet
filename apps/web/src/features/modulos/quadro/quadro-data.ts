/** Mutações do quadro: cada uma avisa o erro do servidor e, no fim, atualiza a consulta. */
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { boardsApi, type CardPatch, type StageCreateInput, type StagePatch } from "../../../lib/ops/boards-api";
import { notify } from "../../shared/notify";
import { invalidateOrders } from "../os/os-data";
import { osErrorMessage } from "../os/os-logic";

export const BOARDS_KEY = "ops-boards";

function readStored(key: string | undefined): string | null {
  if (!key) return null;
  try { return window.localStorage.getItem(key); } catch { return null; }
}

/** Guarda um texto no navegador (preferência por usuário); nunca lança erro. */
export function useStoredPreference(key: string | undefined): [string | null, (value: string) => void] {
  const [state, setState] = useState<{ key: string | undefined; value: string | null }>(() => ({ key, value: readStored(key) }));
  const value = state.key === key ? state.value : readStored(key);
  const save = (next: string) => {
    setState({ key, value: next });
    if (!key) return;
    try { window.localStorage.setItem(key, next); } catch { return; /* sem armazenamento: vale só nesta sessão */ }
  };
  return [value, save];
}

export function useQuadroActions(boardId: string) {
  const queryClient = useQueryClient();
  const refresh = () => invalidateOrders(queryClient);
  const fail = (fallback: string) => (error: unknown) => notify.errorText(osErrorMessage(error, fallback));
  return {
    moveCard: useMutation({
      mutationFn: ({ cardId, columnId }: { cardId: string; columnId: string }) => boardsApi.moveCard(boardId, cardId, columnId),
      onError: fail("Não foi possível mover o cartão."),
      onSettled: refresh,
    }),
    createCard: useMutation({
      mutationFn: (vehicleId: string) => boardsApi.createCard(boardId, vehicleId),
      onError: fail("Não foi possível adicionar o cartão."),
      onSettled: refresh,
    }),
    detailCardOs: useMutation({
      mutationFn: (cardId: string) => boardsApi.detailCardOs(boardId, cardId),
      onSettled: refresh,
    }),
    deleteCard: useMutation({
      mutationFn: (cardId: string) => boardsApi.deleteCard(boardId, cardId),
      onError: fail("Não foi possível remover o ativo do processo."),
      onSettled: refresh,
    }),
    moveCardsBatch: useMutation({
      mutationFn: ({ cardIds, columnId }: { cardIds: string[]; columnId: string }) => boardsApi.moveCardsBatch(cardIds, columnId),
      onError: fail("Não foi possível mover os cartões."),
      onSettled: refresh,
    }),
    removeCardsBatch: useMutation({
      mutationFn: (cardIds: string[]) => boardsApi.removeCardsBatch(cardIds),
      onError: fail("Não foi possível remover os ativos do processo."),
      onSettled: refresh,
    }),
    patchCard: useMutation({
      mutationFn: ({ cardId, patch }: { cardId: string; patch: CardPatch }) => boardsApi.patchCard(boardId, cardId, patch),
      onError: fail("Não foi possível salvar o cartão."),
      onSettled: refresh,
    }),
    addComment: useMutation({
      mutationFn: ({ cardId, body, mentionIds }: { cardId: string; body: string; mentionIds: string[] }) => boardsApi.addComment(boardId, cardId, body, mentionIds),
      onError: fail("Não foi possível adicionar o comentário."),
      onSettled: refresh,
    }),
    addTask: useMutation({
      mutationFn: ({ cardId, title, dueAt }: { cardId: string; title: string; dueAt?: string }) => boardsApi.addTask(boardId, cardId, title, dueAt),
      onError: fail("Não foi possível adicionar a tarefa."),
      onSettled: refresh,
    }),
    toggleTask: useMutation({
      mutationFn: ({ cardId, taskId }: { cardId: string; taskId: string }) => boardsApi.toggleTask(boardId, cardId, taskId),
      onError: fail("Não foi possível atualizar a tarefa."),
      onSettled: refresh,
    }),
    deleteTask: useMutation({
      mutationFn: ({ cardId, taskId }: { cardId: string; taskId: string }) => boardsApi.deleteTask(boardId, cardId, taskId),
      onError: fail("Não foi possível excluir a tarefa."),
      onSettled: refresh,
    }),
    createBoard: useMutation({
      mutationFn: (input: { name: string }) => boardsApi.createBoard(input),
      onError: fail("Não foi possível criar o quadro."),
      onSettled: refresh,
    }),
    patchBoard: useMutation({
      mutationFn: ({ id, name }: { id: string; name: string }) => boardsApi.patchBoard(id, { name }),
      onError: fail("Não foi possível renomear o quadro."),
      onSettled: refresh,
    }),
    moveBoard: useMutation({
      mutationFn: ({ id, direction }: { id: string; direction: "left" | "right" }) => boardsApi.moveBoard(id, direction),
      onError: fail("Não foi possível mover o quadro."),
      onSettled: refresh,
    }),
    deleteBoard: useMutation({
      mutationFn: (id: string) => boardsApi.deleteBoard(id),
      onError: fail("Não foi possível excluir o quadro."),
      onSettled: refresh,
    }),
    createStage: useMutation({
      mutationFn: (input: StageCreateInput) => boardsApi.createStage(input),
      onError: fail("Não foi possível adicionar a etapa."),
      onSettled: refresh,
    }),
    patchStage: useMutation({
      mutationFn: ({ id, patch }: { id: string; patch: StagePatch }) => boardsApi.patchStage(id, patch),
      onError: fail("Não foi possível salvar a etapa."),
      onSettled: refresh,
    }),
    moveStage: useMutation({
      mutationFn: ({ id, direction }: { id: string; direction: "left" | "right" }) => boardsApi.moveStage(id, direction),
      onError: fail("Não foi possível mover a etapa."),
      onSettled: refresh,
    }),
    deleteStage: useMutation({
      mutationFn: (id: string) => boardsApi.deleteStage(id),
      onError: fail("Não foi possível excluir a etapa."),
      onSettled: refresh,
    }),
    createLabel: useMutation({
      mutationFn: (input: { name: string; color: string }) => boardsApi.createLabel(input),
      onError: fail("Não foi possível criar a etiqueta."),
      onSettled: refresh,
    }),
    updateLabel: useMutation({
      mutationFn: ({ id, patch }: { id: string; patch: { name?: string; color?: string } }) => boardsApi.updateLabel(id, patch),
      onError: fail("Não foi possível salvar a etiqueta."),
      onSettled: refresh,
    }),
    deleteLabel: useMutation({
      mutationFn: (id: string) => boardsApi.deleteLabel(id),
      onError: fail("Não foi possível excluir a etiqueta."),
      onSettled: refresh,
    }),
  };
}

export type QuadroActions = ReturnType<typeof useQuadroActions>;
