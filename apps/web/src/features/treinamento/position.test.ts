import { describe, expect, it } from "vitest";
import { computeBalloonPosition, isLargeAnchor, VIEWPORT_MARGIN, type Rect, type Size } from "./position";

const VIEWPORT: Size = { width: 1280, height: 800 };
const BALLOON: Size = { width: 320, height: 200 };

function inside(position: { top: number; left: number }, viewport: Size = VIEWPORT, balloon: Size = BALLOON) {
  expect(position.top).toBeGreaterThanOrEqual(VIEWPORT_MARGIN);
  expect(position.left).toBeGreaterThanOrEqual(VIEWPORT_MARGIN);
  expect(position.top + balloon.height).toBeLessThanOrEqual(viewport.height - VIEWPORT_MARGIN);
  expect(position.left + balloon.width).toBeLessThanOrEqual(viewport.width - VIEWPORT_MARGIN);
}

describe("computeBalloonPosition", () => {
  it("sem âncora centraliza", () => {
    const position = computeBalloonPosition({ anchor: null, balloon: BALLOON, viewport: VIEWPORT });
    expect(position.placement).toBe("center");
    expect(position.left).toBe((VIEWPORT.width - BALLOON.width) / 2);
    expect(position.top).toBe((VIEWPORT.height - BALLOON.height) / 2);
  });

  it("elemento do menu, à esquerda: balão à direita", () => {
    const anchor: Rect = { top: 300, left: 12, width: 200, height: 34 };
    const position = computeBalloonPosition({ anchor, balloon: BALLOON, viewport: VIEWPORT });
    expect(position.placement).toBe("right");
    expect(position.left).toBeGreaterThanOrEqual(anchor.left + anchor.width);
    inside(position);
  });

  it("elemento no alto e ao centro: balão abaixo", () => {
    const anchor: Rect = { top: 20, left: 600, width: 100, height: 32 };
    const position = computeBalloonPosition({ anchor, balloon: BALLOON, viewport: VIEWPORT });
    expect(position.placement).toBe("bottom");
    expect(position.top).toBeGreaterThanOrEqual(anchor.top + anchor.height);
    inside(position);
  });

  it("elemento embaixo, à direita: balão acima, sem sair da tela", () => {
    const anchor: Rect = { top: 740, left: 1200, width: 70, height: 40 };
    const position = computeBalloonPosition({ anchor, balloon: BALLOON, viewport: VIEWPORT });
    expect(position.placement).toBe("top");
    inside(position);
  });

  it("elemento grande ocupa a tela: balão por dentro, na parte visível", () => {
    const anchor: Rect = { top: -400, left: 0, width: 1280, height: 2000 };
    expect(isLargeAnchor(anchor, VIEWPORT)).toBe(true);
    const position = computeBalloonPosition({ anchor, balloon: BALLOON, viewport: VIEWPORT });
    expect(position.placement).toBe("inside");
    inside(position);
  });

  it("tela pequena (celular): nunca sai da tela", () => {
    const viewport: Size = { width: 360, height: 640 };
    const balloon: Size = { width: 336, height: 220 };
    for (const anchor of [
      { top: 10, left: 10, width: 40, height: 40 },
      { top: 300, left: 150, width: 60, height: 30 },
      { top: 600, left: 300, width: 50, height: 30 },
    ]) {
      inside(computeBalloonPosition({ anchor, balloon, viewport }), viewport, balloon);
    }
  });

  it("balão maior que a tela fica preso à margem superior esquerda", () => {
    const position = computeBalloonPosition({ anchor: null, balloon: { width: 2000, height: 2000 }, viewport: VIEWPORT });
    expect(position.top).toBe(VIEWPORT_MARGIN);
    expect(position.left).toBe(VIEWPORT_MARGIN);
  });
});

describe("isLargeAnchor", () => {
  it("elemento pequeno não é grande", () => {
    expect(isLargeAnchor({ top: 10, left: 10, width: 200, height: 40 }, VIEWPORT)).toBe(false);
  });
  it("elemento fora da tela não é grande", () => {
    expect(isLargeAnchor({ top: 2000, left: 0, width: 1280, height: 800 }, VIEWPORT)).toBe(false);
  });
});
