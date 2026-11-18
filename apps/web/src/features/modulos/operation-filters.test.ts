import { describe, expect, it } from "vitest";
import { answerText, matchesAll, matchesFilter, operatorLabel } from "./operation-filters";

const values = { "asset.kind": "Cavalo", "asset.odometer_km": 120_000, "question.freio": "nok", "question.freio.__answer": "nok", "asset.plate": "ABC1D23" };

describe("condições do filtro de utilização da frota", () => {
  it("compara texto sem diferenciar maiúsculas e números como números", () => {
    expect(matchesFilter(values, { field: "asset.kind", operator: "eq", value: "cavalo" })).toBe(true);
    expect(matchesFilter(values, { field: "asset.kind", operator: "neq", value: "Carreta" })).toBe(true);
    expect(matchesFilter(values, { field: "asset.plate", operator: "contains", value: "1d2" })).toBe(true);
    expect(matchesFilter(values, { field: "asset.odometer_km", operator: "gt", value: "100000" })).toBe(true);
    expect(matchesFilter(values, { field: "asset.odometer_km", operator: "lte", value: "100000" })).toBe(false);
  });

  it("aceita limites e listas separados por vírgula", () => {
    expect(matchesFilter(values, { field: "asset.odometer_km", operator: "between", value: "100000, 130000" })).toBe(true);
    expect(matchesFilter(values, { field: "asset.odometer_km", operator: "between", value: "1, 2" })).toBe(false);
    expect(matchesFilter(values, { field: "asset.kind", operator: "in", value: "Van, Cavalo" })).toBe(true);
    expect(matchesFilter(values, { field: "asset.kind", operator: "in", value: "Van, Carreta" })).toBe(false);
  });

  it("encontra respostas Não OK e não casa quando o campo está vazio", () => {
    expect(matchesFilter(values, { field: "question.freio", operator: "is_nok", value: "" })).toBe(true);
    expect(matchesFilter(values, { field: "question.luz", operator: "is_nok", value: "" })).toBe(false);
    expect(matchesFilter(values, { field: "asset.modelo", operator: "eq", value: "x" })).toBe(false);
  });

  it("exige que todas as condições sejam atendidas", () => {
    expect(matchesAll(values, [])).toBe(true);
    expect(matchesAll(values, [{ field: "asset.kind", operator: "eq", value: "Cavalo" }, { field: "asset.odometer_km", operator: "gt", value: "999999" }])).toBe(false);
  });

  it("escreve as condições e as respostas em português", () => {
    expect(operatorLabel("between")).toBe("Entre dois valores");
    expect(answerText("nok")).toBe("Não OK");
    expect(answerText("na")).toBe("N/A");
    expect(answerText("ok")).toBe("OK");
    expect(answerText(undefined)).toBe("Não respondido");
    expect(answerText(1234.5)).toBe("1.234,5");
  });
});
