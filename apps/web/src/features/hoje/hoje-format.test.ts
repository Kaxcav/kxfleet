import { describe, expect, it } from "vitest";
import { checklistsTodaySuffix, resolveAttentionChecklistTarget } from "./hoje-format";

describe("checklistsTodaySuffix", () => {
  it("não mostra 'de 0 previstos' quando não há previsão cadastrada", () => {
    expect(checklistsTodaySuffix(0)).toBe("feitos hoje");
    expect(checklistsTodaySuffix(-1)).toBe("feitos hoje");
    expect(checklistsTodaySuffix(null)).toBe("feitos hoje");
    expect(checklistsTodaySuffix(undefined)).toBe("feitos hoje");
  });

  it("mostra a previsão formatada em português quando maior que zero", () => {
    expect(checklistsTodaySuffix(1)).toBe("de 1 previsto");
    expect(checklistsTodaySuffix(20)).toBe("de 20 previstos");
    expect(checklistsTodaySuffix(1250)).toBe("de 1.250 previstos");
  });
});

describe("resolveAttentionChecklistTarget", () => {
  it("abre direto /checklists/$id quando há open_nc_checklist_id", () => {
    expect(
      resolveAttentionChecklistTarget({
        vehicle: { id: "veh-1" },
        open_nc_checklist_id: "chk-antigo-1",
      }),
    ).toEqual({ to: "/checklists/$id", params: { id: "chk-antigo-1" } });
  });

  it("abre a ficha do ativo (/veiculos/$id) sem forçar período Hoje quando não há NC aberta", () => {
    expect(resolveAttentionChecklistTarget({ vehicle: { id: "veh-1" } })).toEqual({
      to: "/veiculos/$id",
      params: { id: "veh-1" },
    });
    expect(resolveAttentionChecklistTarget({ vehicle: { id: "veh-1" }, open_nc_checklist_id: null })).toEqual({
      to: "/veiculos/$id",
      params: { id: "veh-1" },
    });
    expect(resolveAttentionChecklistTarget({ vehicle: { id: "veh-1" }, open_nc_checklist_id: "   " })).toEqual({
      to: "/veiculos/$id",
      params: { id: "veh-1" },
    });
  });
});
