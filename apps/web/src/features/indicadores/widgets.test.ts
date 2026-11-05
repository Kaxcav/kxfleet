import { describe, expect, it } from "vitest";
import type { Schema } from "../shared/api";
import { allWidgetIds, drillTarget, normalizeWidget, widgetsByTab } from "./widgets";

function result(data: unknown, type: "kpi" | "series" | "table" = "series"): Schema["WidgetResult"] { return { type, data: data as Schema["WidgetResult"]["data"] }; }

describe("mapeadores dos widgets", () => {
  it("cobre exatamente os 13 ids contratuais nas quatro abas", () => {
    expect(allWidgetIds).toHaveLength(13);
    expect(new Set(Object.values(widgetsByTab).flat().map((widget) => widget.id))).toEqual(new Set(allWidgetIds));
    for (const id of allWidgetIds) expect(() => normalizeWidget(id, result({ value: 1, rows: [] }, id.startsWith("kpi_") ? "kpi" : "series"))).not.toThrow();
  });

  it("normaliza KPI e séries do shape real da API", () => {
    expect(normalizeWidget("kpi_days_between", result({ value: 2.75 }, "kpi"))).toEqual({ type: "kpi", data: { value: 2.75, rows: [], valueLabel: "dias" } });
    const unit = normalizeWidget("by_unit", result({ rows: [{ unit_id: "unit-1", unit_name: "Betim", total: 42 }] }));
    expect(unit.data.rows[0]).toMatchObject({ label: "Betim", value: 42, unit_id: "unit-1" });
    const period = normalizeWidget("nc_by_period", result({ rows: [{ day: "2026-11-05", opened: 4, resolved: 2 }] }));
    expect(period.type).toBe("line");
    expect(period.data.rows[0]).toMatchObject({ label: "2026-11-05", value: 4, secondary: 2 });
  });

  it("isola erro de um widget sem derrubar os demais", () => {
    const failure = normalizeWidget("kpi_nc", { error: { type: "urn:kxfleet:query_failed", title: "Falha", status: 500 } });
    expect(failure.error).toBe("Falha");
    expect(normalizeWidget("kpi_total", result({ value: 18 }, "kpi")).error).toBeUndefined();
  });

  it("gera drill-down para listas e filtros correspondentes", () => {
    expect(drillTarget("kpi_rejected")).toEqual({ path: "/checklists", filters: { result: "rejected" } });
    expect(drillTarget("result_breakdown", { label: "Reprovadas", value: 3, result: "rejected" }).filters.result).toBe("rejected");
    expect(drillTarget("by_inspector", { label: "Ana", value: 3, inspector_user_id: "user-9" })).toEqual({ path: "/checklists", filters: { inspector_user_id: "user-9" } });
    expect(drillTarget("nc_index_by_vehicle", { label: "ABC1D23", value: 1, vehicle_id: "vehicle-1" })).toEqual({ path: "/nao-conformidades", filters: { vehicle_id: "vehicle-1" } });
  });
});


  it("propaga mês corrente e o dia do ponto de NC ao drill-down", () => {
    expect(drillTarget("kpi_nc_month")).toEqual({ path: "/nao-conformidades", filters: { period: "month", from: undefined, to: undefined } });
    expect(drillTarget("nc_by_period", { label: "2026-11-05", value: 4, day: "2026-11-05" })).toEqual({
      path: "/nao-conformidades",
      filters: { period: undefined, from: "2026-11-05", to: "2026-11-05" },
    });
  });
