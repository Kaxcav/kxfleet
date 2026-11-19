import {
  closestCenter,
  type Announcements,
  type CollisionDetection,
  type KeyboardCoordinateGetter,
  type UniqueIdentifier,
} from "@dnd-kit/core";

export interface SortableTargetData {
  type?: unknown;
  itemCount?: unknown;
  label?: unknown;
}

export interface RectBox {
  top: number;
  height: number;
}

export interface OrderedDroppable {
  id: UniqueIdentifier;
  rect: RectBox;
}

/**
 * Filtra alvos compatíveis com o elemento sendo arrastado:
 * - seção só colide com outras seções;
 * - questão colide com questões (de qualquer seção) e com seções vazias.
 */
export function matchesActiveSortable(activeType: unknown, candidateData: SortableTargetData | undefined): boolean {
  if (activeType === "section") return candidateData?.type === "section";
  if (activeType === "item") {
    if (candidateData?.type === "item") return true;
    return candidateData?.type === "section" && candidateData.itemCount === 0;
  }
  return true;
}

/**
 * Calcula a próxima coordenada vertical ao apertar Seta para cima/baixo no teclado,
 * alinhando o centro do retângulo de colisão ao centro do alvo anterior/seguinte.
 */
export function stepKeyboardCoordinates(input: {
  key: string;
  activeId: UniqueIdentifier;
  overId: UniqueIdentifier | undefined;
  currentCoordinates: { x: number; y: number };
  collisionRect: RectBox | null;
  candidates: readonly OrderedDroppable[];
}): { x: number; y: number } | undefined {
  if (input.key !== "ArrowDown" && input.key !== "ArrowUp") return undefined;
  if (!input.collisionRect || input.candidates.length === 0) return undefined;
  const sorted = [...input.candidates].sort((left, right) => left.rect.top - right.rect.top);
  const anchorId = input.overId ?? input.activeId;
  const currentIndex = sorted.findIndex((entry) => entry.id === anchorId);
  const baseIndex = currentIndex >= 0 ? currentIndex : sorted.findIndex((entry) => entry.id === input.activeId);
  if (baseIndex < 0) return undefined;
  const nextIndex = input.key === "ArrowDown" ? baseIndex + 1 : baseIndex - 1;
  const next = sorted[nextIndex];
  if (!next) return undefined;
  const currentCenterY = input.collisionRect.top + input.collisionRect.height / 2;
  const targetCenterY = next.rect.top + next.rect.height / 2;
  return {
    x: input.currentCoordinates.x,
    y: input.currentCoordinates.y + (targetCenterY - currentCenterY),
  };
}

export const editorCollisionDetection: CollisionDetection = (args) => {
  const activeType = args.active.data.current?.type;
  const filtered = args.droppableContainers.filter(
    (container) => !container.disabled && matchesActiveSortable(activeType, container.data.current),
  );
  return closestCenter({ ...args, droppableContainers: filtered });
};

export const editorKeyboardCoordinates: KeyboardCoordinateGetter = (event, { active, currentCoordinates, context }) => {
  const isDown = event.key === "ArrowDown" || event.code === "ArrowDown";
  const isUp = event.key === "ArrowUp" || event.code === "ArrowUp";
  if (!isDown && !isUp) return undefined;

  const activeType = context.active?.data.current?.type;
  const candidates: OrderedDroppable[] = [];
  for (const container of context.droppableContainers.values()) {
    if (!container || container.disabled) continue;
    if (!matchesActiveSortable(activeType, container.data.current)) continue;
    const rect = context.droppableRects.get(container.id);
    if (!rect) continue;
    candidates.push({ id: container.id, rect });
  }

  const next = stepKeyboardCoordinates({
    key: isDown ? "ArrowDown" : "ArrowUp",
    activeId: active,
    overId: context.over?.id,
    currentCoordinates,
    collisionRect: context.collisionRect,
    candidates,
  });
  if (next) event.preventDefault();
  return next;
};

function describeSortable(data: SortableTargetData | undefined): string {
  const kind = data?.type === "section" ? "seção" : "questão";
  const label = typeof data?.label === "string" && data.label.trim() ? `“${data.label.trim()}”` : "";
  return label ? `${kind} ${label}` : kind;
}

export const editorDndAnnouncements: Announcements = {
  onDragStart({ active }) {
    return `Movendo ${describeSortable(active.data.current)}. Use as setas para cima e para baixo e aperte Espaço para soltar.`;
  },
  onDragOver({ active, over }) {
    if (!over) return undefined;
    return `${describeSortable(active.data.current)} na posição de ${describeSortable(over.data.current)}.`;
  },
  onDragEnd({ active, over }) {
    if (!over || active.id === over.id) return `Posição de ${describeSortable(active.data.current)} mantida.`;
    return `${describeSortable(active.data.current)} reposicionada.`;
  },
  onDragCancel({ active }) {
    return `Movimentação de ${describeSortable(active.data.current)} cancelada.`;
  },
};

export const EDITOR_SCREEN_READER_INSTRUCTIONS = {
  draggable:
    "Para reordenar pelo teclado, aperte Espaço ou Enter, use as setas para cima e para baixo para escolher a nova posição e aperte Espaço ou Enter para soltar, ou Escape para cancelar.",
};
