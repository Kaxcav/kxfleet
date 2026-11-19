import { describe, expect, it } from "vitest";
import {
  buildVehiclePickerQuery,
  formatVehiclePrimary,
  formatVehicleSecondary,
  matchesVehicleSearch,
  mergeAndRankVehicles,
  nextHighlightedIndex,
  normalizeVehicleSearch,
  VEHICLE_PICKER_LIMIT,
  type VehiclePickerOption,
} from "./vehicle-picker-logic";

function makeVehicle(index: number, overrides: Partial<VehiclePickerOption> = {}): VehiclePickerOption {
  const num = String(index).padStart(4, "0");
  return {
    id: `v-${index}`,
    plate: `KXF${num}`,
    fleet_number: String(index),
    kind: "truck",
    brand: "Volvo",
    model: "FH 540",
    status: "active",
    ...overrides,
  };
}

describe("normalizeVehicleSearch e buildVehiclePickerQuery", () => {
  it("normaliza placa com hífen ou espaço e tira o prefixo Frota", () => {
    expect(normalizeVehicleSearch(" abc-1d23 ")).toBe("ABC1D23");
    expect(normalizeVehicleSearch("abc 1234")).toBe("ABC1234");
    expect(normalizeVehicleSearch("Frota 250")).toBe("250");
    expect(normalizeVehicleSearch("Nº frota: 042")).toBe("042");
    expect(normalizeVehicleSearch("   ")).toBe("");
  });

  it("monta parâmetros para GET /vehicles com e sem filtro de filial", () => {
    expect(buildVehiclePickerQuery("", undefined)).toEqual({ limit: VEHICLE_PICKER_LIMIT });
    expect(buildVehiclePickerQuery("abc-1d23", "u-1")).toEqual({
      q: "ABC1D23",
      unit_id: "u-1",
      limit: VEHICLE_PICKER_LIMIT,
    });
  });
});

describe("formatação das linhas do ativo", () => {
  it("mostra placa com número de frota e subtítulo em português", () => {
    const v = makeVehicle(108, { plate: "BRA2E19", fleet_number: "108", kind: "tractor", brand: "Scania", model: "R450", status: "active" });
    expect(formatVehiclePrimary(v)).toBe("BRA2E19 · Frota 108");
    expect(formatVehicleSecondary(v)).toBe("Cavalo · Scania R450 · Ativo");

    expect(formatVehiclePrimary({ plate: "XYZ9999", fleet_number: null })).toBe("XYZ9999");
  });
});

describe("busca e ordenação em frotas com mais de 100 ativos", () => {
  const initial100 = Array.from({ length: 100 }, (_, i) => makeVehicle(i + 1));
  const vehicle245 = makeVehicle(245, { plate: "QWE9J45", fleet_number: "245" });

  it("encontra ativo além dos 100 iniciais quando o servidor devolve pela busca", () => {
    const result = mergeAndRankVehicles([vehicle245], initial100, "245");
    expect(result.map((v) => v.id)).toEqual(["v-245"]);
  });

  it("mantém ativo selecionado fora dos 100 iniciais visível no topo quando a busca está vazia", () => {
    const result = mergeAndRankVehicles(undefined, initial100.slice(0, 3), "", vehicle245);
    expect(result[0]?.id).toBe("v-245");
    expect(result).toHaveLength(4);
  });

  it("ordena correspondência exata de placa ou frota antes de prefixo e trecho", () => {
    const candidates: VehiclePickerOption[] = [
      makeVehicle(1, { id: "contains", plate: "ZZ120ZZ", fleet_number: "900" }),
      makeVehicle(2, { id: "prefix-fleet", plate: "AAA0001", fleet_number: "1205" }),
      makeVehicle(3, { id: "exact-fleet", plate: "BBB0002", fleet_number: "120" }),
    ];
    const ranked = mergeAndRankVehicles(candidates, [], "120");
    expect(ranked.map((v) => v.id)).toEqual(["exact-fleet", "prefix-fleet", "contains"]);
  });

  it("filtra a lista local enquanto a consulta remota ainda não respondeu", () => {
    expect(matchesVehicleSearch(vehicle245, "qwe-9j45")).toBe(true);
    expect(matchesVehicleSearch(vehicle245, "Frota 245")).toBe(true);
    expect(matchesVehicleSearch(vehicle245, "999")).toBe(false);
  });
});

describe("navegação por teclado", () => {
  it("avança e volta nos limites da lista", () => {
    expect(nextHighlightedIndex(-1, 0, "down")).toBe(-1);
    expect(nextHighlightedIndex(-1, 3, "down")).toBe(0);
    expect(nextHighlightedIndex(0, 3, "down")).toBe(1);
    expect(nextHighlightedIndex(2, 3, "down")).toBe(2);
    expect(nextHighlightedIndex(2, 3, "up")).toBe(1);
    expect(nextHighlightedIndex(0, 3, "up")).toBe(0);
  });
});
