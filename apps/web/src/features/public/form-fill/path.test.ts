import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { flattenItems, pathAnswersOf, reachableItems } from "./path";
import type { FormSchema } from "./types";

// Casos compartilhados com o servidor (Go) e o aplicativo: a MESMA regra de caminho condicional.
interface Fixture {
  schemas: Record<string, unknown>;
  cases: { name: string; schema: string; answers: Record<string, string[]>; expect: string[] }[];
}

const fixture = JSON.parse(readFileSync(fileURLToPath(new URL("../../../../../../packages/contracts/fixtures/reachable-cases.json", import.meta.url)), "utf8")) as Fixture;

describe("caminho condicional (casos compartilhados)", () => {
  it("o arquivo tem casos", () => {
    expect(fixture.cases.length).toBeGreaterThan(10);
  });
  for (const testCase of fixture.cases) {
    it(testCase.name, () => {
      const schema = fixture.schemas[testCase.schema] as FormSchema;
      expect(reachableItems(schema, testCase.answers)).toEqual(testCase.expect);
    });
  }
});

describe("apoio do caminho", () => {
  it("achata os itens na ordem das seções", () => {
    const schema = fixture.schemas.linear as FormSchema;
    expect(flattenItems(schema).map((entry) => entry.item.code)).toEqual(["a", "b", "c"]);
  });
  it("monta o mapa de opções só das respostas que escolhem opção", () => {
    expect(pathAnswersOf({ a: { valueOptions: ["x"] }, b: {}, c: undefined })).toEqual({ a: ["x"] });
  });
});
