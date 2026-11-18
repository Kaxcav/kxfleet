import { describe, expect, it } from "vitest";
import { checklistTitle, isProblem, itemLabel, orderItems, visibleItems } from "./checklist-answers";
import type { EditableSchema } from "../cadastros/template-editor/types";

const schema = { sections: [
  { code: "cabine", label: "Cabine", items: [{ code: "b", label: "Item B", type: "ok_nok" }, { code: "a", label: "Item A", type: "ok_nok" }] },
  { code: "pneus", label: "Pneus", items: [{ code: "c", label: "Item C", type: "ok_nok" }] },
] } as unknown as EditableSchema;

describe("orderItems", () => {
  it("segue a ordem do formulário e deixa o desconhecido no fim", () => {
    const items = [
      { section_code: "pneus", item_code: "c" }, { section_code: "x", item_code: "z" },
      { section_code: "cabine", item_code: "a" }, { section_code: "cabine", item_code: "b" },
    ];
    expect(orderItems(items, schema).map((item) => item.item_code)).toEqual(["b", "a", "c", "z"]);
  });
  it("sem schema mantém a ordem recebida", () => {
    const items = [{ section_code: "s", item_code: "2" }, { section_code: "s", item_code: "1" }];
    expect(orderItems(items, undefined).map((item) => item.item_code)).toEqual(["2", "1"]);
  });
});

describe("problemas apontados", () => {
  const items = [{ answer: "ok" as const }, { answer: "nok" as const }, { answer: "na" as const }];
  it("só a resposta Não OK é problema", () => {
    expect(items.map(isProblem)).toEqual([false, true, false]);
  });
  it("o filtro mostra só as não conformes", () => {
    expect(visibleItems(items, true)).toEqual([{ answer: "nok" }]);
    expect(visibleItems(items, false)).toHaveLength(3);
  });
});

describe("textos", () => {
  it("usa o rótulo do formulário ou o código humanizado", () => {
    expect(itemLabel({ item_code: "freio_servico" }, { label: "Freio de serviço" })).toBe("Freio de serviço");
    expect(itemLabel({ item_code: "freio_servico" }, undefined)).toBe("Freio servico");
  });
  it("título do detalhe", () => {
    expect(checklistTitle({ template_name: "Pré-viagem", vehicle_plate: "ABC1D23" }, "id")).toBe("Pré-viagem");
    expect(checklistTitle({ vehicle_plate: "ABC1D23" }, "id")).toBe("Checklist ABC1D23");
    expect(checklistTitle({}, "id")).toBe("Checklist id");
  });
});
