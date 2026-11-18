/** Posição do balão (pura): sempre dentro da tela, no lado do elemento onde couber. */

export interface Rect { top: number; left: number; width: number; height: number }
export interface Size { width: number; height: number }
export type Placement = "right" | "left" | "bottom" | "top" | "inside" | "center";
export interface BalloonPosition { top: number; left: number; placement: Placement }

export const BALLOON_GAP = 12;
export const VIEWPORT_MARGIN = 12;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, Math.max(min, max)));
}

/** Elemento que ocupa a maior parte da tela (ex.: a região principal): sem moldura de realce, balão por dentro. */
export function isLargeAnchor(anchor: Rect, viewport: Size): boolean {
  const width = Math.max(0, Math.min(anchor.left + anchor.width, viewport.width) - Math.max(anchor.left, 0));
  const height = Math.max(0, Math.min(anchor.top + anchor.height, viewport.height) - Math.max(anchor.top, 0));
  return (width * height) / (viewport.width * viewport.height) > 0.5;
}

export function computeBalloonPosition(input: {
  anchor: Rect | null;
  balloon: Size;
  viewport: Size;
  gap?: number;
  margin?: number;
}): BalloonPosition {
  const { anchor, balloon, viewport } = input;
  const gap = input.gap ?? BALLOON_GAP;
  const margin = input.margin ?? VIEWPORT_MARGIN;
  const maxLeft = viewport.width - margin - balloon.width;
  const maxTop = viewport.height - margin - balloon.height;
  const place = (top: number, left: number, placement: Placement): BalloonPosition => ({
    top: clamp(top, margin, maxTop), left: clamp(left, margin, maxLeft), placement,
  });

  if (!anchor) return place((viewport.height - balloon.height) / 2, (viewport.width - balloon.width) / 2, "center");

  const centerX = anchor.left + anchor.width / 2;
  const centerY = anchor.top + anchor.height / 2;
  const candidates: Record<"right" | "left" | "bottom" | "top", { top: number; left: number; fits: boolean }> = {
    right: { top: centerY - balloon.height / 2, left: anchor.left + anchor.width + gap, fits: anchor.left + anchor.width + gap + balloon.width <= viewport.width - margin },
    left: { top: centerY - balloon.height / 2, left: anchor.left - gap - balloon.width, fits: anchor.left - gap - balloon.width >= margin },
    bottom: { top: anchor.top + anchor.height + gap, left: centerX - balloon.width / 2, fits: anchor.top + anchor.height + gap + balloon.height <= viewport.height - margin },
    top: { top: anchor.top - gap - balloon.height, left: centerX - balloon.width / 2, fits: anchor.top - gap - balloon.height >= margin },
  };
  const order: ("right" | "left" | "bottom" | "top")[] = isLargeAnchor(anchor, viewport)
    ? []
    : centerX < viewport.width / 3
      ? ["right", "bottom", "top", "left"]
      : ["bottom", "top", "right", "left"];
  for (const side of order) {
    const candidate = candidates[side];
    if (candidate.fits) return place(candidate.top, candidate.left, side);
  }
  // Nenhum lado livre (elemento grande ou tela pequena): por dentro do elemento, na parte visível, perto do topo.
  const visibleTop = Math.max(anchor.top, 0);
  const visibleLeft = Math.max(anchor.left, 0);
  const visibleRight = Math.min(anchor.left + anchor.width, viewport.width);
  return place(visibleTop + gap + 40, (visibleLeft + visibleRight) / 2 - balloon.width / 2, "inside");
}
