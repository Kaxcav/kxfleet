import { describe, expect, it } from "vitest";
import {
  MIN_PART_QUANTITY,
  PART_MIN_QUANTITY_MESSAGE,
  PART_ZERO_MESSAGE,
  freeObjectBlank,
  freeObjectPayload,
  partItemsError,
  readOperation,
  stepQuantity,
} from "./free-object";
import { answer } from "./test-helpers";

describe("itens/peças (part_items) e mudar operação (change_operation)", () => {
  it("mantém quantidade mínima de 1 no botão de diminuir", () => {
    expect(MIN_PART_QUANTITY).toBe(1);
    expect(stepQuantity(1, -1)).toBe(1);
    expect(stepQuantity(0, -1)).toBe(1);
    expect(stepQuantity(2, -1)).toBe(1);
    expect(stepQuantity(1, 1)).toBe(2);
    expect(stepQuantity(1.5, -1)).toBe(1);
  });

  it("recusa quantidade 0 ou menor que 1 e aceita a partir de 1", () => {
    expect(partItemsError([{ description: "Filtro", quantity: 0 }])).toBe(PART_ZERO_MESSAGE);
    expect(partItemsError([{ description: "Filtro", quantity: 0.5 }])).toBe(PART_MIN_QUANTITY_MESSAGE);
    expect(partItemsError([{ description: "Filtro", quantity: 1 }])).toBeUndefined();
    expect(partItemsError([{ description: "Óleo", quantity: 2.5 }])).toBeUndefined();
    expect(partItemsError([{ description: "   ", quantity: 0 }])).toBeUndefined();
  });

  it("lê e monta payload limpo de mudar operação", () => {
    const empty = answer({ valueJson: { operation: "  ", checklist: "" } });
    expect(freeObjectBlank({ type: "change_operation" }, empty)).toBe(true);

    const filled = answer({ valueJson: { operation: " Transferência ", checklist: " Pré-viagem rodoviário " } });
    expect(freeObjectBlank({ type: "change_operation" }, filled)).toBe(false);
    expect(readOperation(filled)).toEqual({ operation: " Transferência ", checklist: " Pré-viagem rodoviário " });
    expect(freeObjectPayload({ type: "change_operation" }, filled)).toEqual({
      operation: "Transferência",
      checklist: "Pré-viagem rodoviário",
    });
  });
});
