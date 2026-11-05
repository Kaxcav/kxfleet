import { describe, expect, it } from "vitest";
import { chartRowFromClick, type DashboardRow } from "../src/domain/dashboard-widget";

const rows: DashboardRow[] = [
  { label: "Unidade A", value: 10, unit_id: "unit-a" },
  { label: "Unidade B", value: 20, unit_id: "unit-b" },
];

describe("payload do drill-down de gráficos", () => {
  it("usa a categoria efetivamente clicada", () => {
    const state = { activePayload: [{ payload: rows[1] }] };
    expect(chartRowFromClick(state, rows)).toEqual(rows[1]);
    expect(chartRowFromClick({ payload: rows[1] }, rows)).toEqual(rows[1]);
    expect(chartRowFromClick(rows[1], rows)).toEqual(rows[1]);
  });

  it("usa a primeira linha somente quando não há payload ativo", () => {
    expect(chartRowFromClick({}, rows)).toEqual(rows[0]);
    expect(chartRowFromClick(undefined, rows)).toEqual(rows[0]);
    expect(chartRowFromClick({ activePayload: [] }, rows)).toEqual(rows[0]);
  });
});
