import { describe, expect, it } from "vitest";

import fixtures from "../../../packages/contracts/fixtures/reachable-cases.json";
import { nextReachableSection, previousReachableSection, reachableItems } from "../src/features/vistoria/path";
import type { TemplateSchema } from "../src/types";

const schemas = fixtures.schemas as unknown as Record<string, TemplateSchema>;

describe("caminho alcançável (fixtures compartilhadas com o Go)", () => {
  for (const testCase of fixtures.cases) {
    it(testCase.name, () => {
      const schema = schemas[testCase.schema];
      expect(schema).toBeDefined();
      if (!schema) return;
      expect(reachableItems(schema, testCase.answers)).toEqual(testCase.expect);
    });
  }
});

describe("navegação entre seções com salto", () => {
  const schema = schemas.branch as TemplateSchema;
  it("pula seção sem item alcançável", () => {
    const reachable = new Set(reachableItems(schema, { freio: ["sim"], carga: ["lotacao"] }));
    expect(nextReachableSection(schema, reachable, 0)).toBe(1);
    expect(nextReachableSection(schema, reachable, 1)).toBe(-1);
    expect(previousReachableSection(schema, reachable, 1)).toBe(0);
    expect(previousReachableSection(schema, reachable, 0)).toBe(-1);
  });

  it("segue para a seção seguinte mesmo sem salto", () => {
    const linear = schemas.linear as TemplateSchema;
    const reachable = new Set(reachableItems(linear, {}));
    expect(nextReachableSection(linear, reachable, 0)).toBe(1);
  });

  it("salta uma seção inteira quando todos os itens dela ficam fora do caminho", () => {
    const three: TemplateSchema = {
      sections: [
        { code: "s1", label: "S1", items: [{ code: "a", label: "A", type: "text", required: true, photo_required_on_nok: false, blocks_vehicle_on_nok: false, next_item_code: "c" }] },
        { code: "s2", label: "S2", items: [{ code: "b", label: "B", type: "text", required: true, photo_required_on_nok: false, blocks_vehicle_on_nok: false }] },
        { code: "s3", label: "S3", items: [{ code: "c", label: "C", type: "text", required: true, photo_required_on_nok: false, blocks_vehicle_on_nok: false }] },
      ],
    };
    const reachable = new Set(reachableItems(three, {}));
    expect([...reachable]).toEqual(["a", "c"]);
    expect(nextReachableSection(three, reachable, 0)).toBe(2);
    expect(previousReachableSection(three, reachable, 2)).toBe(0);
  });
});
