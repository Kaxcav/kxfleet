import { describe, expect, it } from "vitest";
import { buildVehicleQuery, normalizeLocalizadorInput, targetForEnter, toSuggestions, type LocalizadorVehicle } from "./localizador";

const vehicle = (id: string, plate: string, extra: Partial<LocalizadorVehicle> = {}): LocalizadorVehicle => ({ id, plate, kind: "truck", status: "active", ...extra });

describe("Localizador ID", () => {
  it("normaliza placa com hífen ou espaço e mantém outros IDs", () => {
    expect(normalizeLocalizadorInput(" abc-1d23 ")).toBe("ABC1D23");
    expect(normalizeLocalizadorInput("abc 1d")).toBe("ABC1D");
    expect(normalizeLocalizadorInput("FR-102")).toBe("FR-102");
  });
  it("só consulta com 2 ou mais caracteres", () => {
    expect(buildVehicleQuery("a").enabled).toBe(false);
    expect(buildVehicleQuery(" ").enabled).toBe(false);
    expect(buildVehicleQuery("ab-1")).toMatchObject({ enabled: true, q: "ab-1" });
    expect(buildVehicleQuery("ABC1D23")).toEqual({ enabled: true, q: "ABC1D23", limit: 8 });
  });
  it("ordena ID exato primeiro e limita a 8, com descrição em português", () => {
    const list = [vehicle("1", "ABC1D2X"), vehicle("2", "ABC1D23", { brand: "Volvo", model: "FH", fleet_number: "10", status: "blocked" }), ...Array.from({ length: 10 }, (_, i) => vehicle(`x${i}`, `ABC1D2${i}`))];
    const result = toSuggestions(list, "abc1d23");
    expect(result).toHaveLength(8);
    expect(result[0]).toEqual({ id: "2", plate: "ABC1D23", subtitle: "Caminhão · Volvo FH · Frota 10 · Bloqueado" });
  });
  it("Enter abre o destacado, o ID exato ou a lista", () => {
    const suggestions = toSuggestions([vehicle("1", "ABC1D23"), vehicle("2", "ABC1D24")], "abc1d2");
    expect(targetForEnter(suggestions, "abc1d2", 1)).toEqual({ type: "vehicle", id: suggestions[1]?.id });
    expect(targetForEnter(suggestions, "abc-1d23", -1)).toEqual({ type: "vehicle", id: "1" });
    expect(targetForEnter(suggestions, "abc1d2", -1)).toEqual({ type: "list", q: "ABC1D2" });
    expect(targetForEnter([], "   ", -1)).toEqual({ type: "none" });
  });
});
