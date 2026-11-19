import { describe, expect, it } from "vitest";
import { matchesActiveSortable, stepKeyboardCoordinates } from "./editor-dnd";

describe("reordenação pelo teclado (dnd-kit)", () => {
  it("separa alvos de seção e de questão para não travar no contêiner pai", () => {
    expect(matchesActiveSortable("section", { type: "section", itemCount: 3 })).toBe(true);
    expect(matchesActiveSortable("section", { type: "item" })).toBe(false);

    expect(matchesActiveSortable("item", { type: "item" })).toBe(true);
    expect(matchesActiveSortable("item", { type: "section", itemCount: 2 })).toBe(false);
    expect(matchesActiveSortable("item", { type: "section", itemCount: 0 })).toBe(true);
  });

  it("alinha o centro do item ativo ao centro do próximo/anterior alvo e respeita topo e fim", () => {
    const candidates = [
      { id: "i-1", rect: { top: 0, height: 100 } },     // centro 50
      { id: "i-2", rect: { top: 120, height: 200 } },   // centro 220
      { id: "i-3", rect: { top: 340, height: 80 } },    // centro 380
    ];

    expect(stepKeyboardCoordinates({
      key: "ArrowUp",
      activeId: "i-1",
      overId: "i-1",
      currentCoordinates: { x: 20, y: 10 },
      collisionRect: { top: 0, height: 100 },
      candidates,
    })).toBeUndefined();

    const down1 = stepKeyboardCoordinates({
      key: "ArrowDown",
      activeId: "i-1",
      overId: "i-1",
      currentCoordinates: { x: 20, y: 10 },
      collisionRect: { top: 0, height: 100 },
      candidates,
    });
    expect(down1).toStrictEqual({ x: 20, y: 180 }); // +170 (de centro 50 para centro 220)

    const down2 = stepKeyboardCoordinates({
      key: "ArrowDown",
      activeId: "i-1",
      overId: "i-2",
      currentCoordinates: down1 ?? { x: 20, y: 180 },
      collisionRect: { top: 170, height: 100 }, // centro 220
      candidates,
    });
    expect(down2).toStrictEqual({ x: 20, y: 340 }); // +160 (de centro 220 para centro 380)

    expect(stepKeyboardCoordinates({
      key: "ArrowDown",
      activeId: "i-1",
      overId: "i-3",
      currentCoordinates: down2 ?? { x: 20, y: 340 },
      collisionRect: { top: 330, height: 100 },
      candidates,
    })).toBeUndefined();
  });
});
