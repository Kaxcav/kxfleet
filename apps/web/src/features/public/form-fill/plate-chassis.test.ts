import { describe, expect, it } from "vitest";
import {
  CHASSIS_FORBIDDEN_LETTERS_MESSAGE,
  PLATE_OR_CHASSIS_MESSAGE,
  SELECT_PLATE_MESSAGE,
  filterPlateSuggestions,
  hasBarcodeDetector,
  normalizePlateOrChassisInput,
  plateChassisError,
  selectPlateError,
  validBrazilPlate,
  validVinChassis,
} from "./plate-chassis";

describe("placa brasileira e chassi (VIN)", () => {
  it("normaliza maiúsculas, espaços e hífen", () => {
    expect(normalizePlateOrChassisInput(" abc-1234 ")).toBe("ABC1234");
    expect(normalizePlateOrChassisInput("bnt 0w75")).toBe("BNT0W75");
  });

  it("aceita placas no padrão antigo (ABC1234) e Mercosul (ABC1D23) e recusa '12'", () => {
    expect(validBrazilPlate("ABC1234")).toBe(true);
    expect(validBrazilPlate("abc-1234")).toBe(true);
    expect(validBrazilPlate("ABC1D23")).toBe(true);
    expect(selectPlateError("ABC1D23")).toBeUndefined();

    expect(validBrazilPlate("12")).toBe(false);
    expect(validBrazilPlate("ABCD123")).toBe(false);
    expect(validBrazilPlate("9BWZZZ377VT004251")).toBe(false);
    expect(selectPlateError("12")).toBe(SELECT_PLATE_MESSAGE);
  });

  it("aceita placa ou chassi de 17 caracteres sem I/O/Q em ler placa/chassi", () => {
    expect(plateChassisError("ABC1234")).toBeUndefined();
    expect(plateChassisError("ABC1D23")).toBeUndefined();
    expect(plateChassisError("9BWZZZ377VT004251")).toBeUndefined();
    expect(validVinChassis("9bwzzz377vt004251")).toEqual({ ok: true, hasForbiddenLetter: false });

    expect(plateChassisError("12")).toBe(PLATE_OR_CHASSIS_MESSAGE);
    expect(plateChassisError("9BWZZZ377VT00425I")).toBe(CHASSIS_FORBIDDEN_LETTERS_MESSAGE);
    expect(plateChassisError("9BWZZZ377VT00425O")).toBe(CHASSIS_FORBIDDEN_LETTERS_MESSAGE);
    expect(plateChassisError("9BWZZZ377VT00425Q")).toBe(CHASSIS_FORBIDDEN_LETTERS_MESSAGE);
  });

  it("filtra sugestões de placas apenas quando a sessão as fornece", () => {
    expect(filterPlateSuggestions(undefined, "ABC")).toEqual([]);
    expect(filterPlateSuggestions(["ABC1D23", "ABC1234", "XYZ9K88"], "abc")).toEqual(["ABC1D23", "ABC1234"]);
    expect(filterPlateSuggestions(["ABC1D23"], "ABC1D23")).toEqual([]);
  });

  it("detecta suporte a BarcodeDetector + câmera de forma segura", () => {
    expect(hasBarcodeDetector(undefined)).toBe(false);
    expect(hasBarcodeDetector({})).toBe(false);
    expect(hasBarcodeDetector({ BarcodeDetector: function FakeBarcodeDetector() {} })).toBe(false);
    expect(
      hasBarcodeDetector({
        BarcodeDetector: function FakeBarcodeDetector() {},
        navigator: { mediaDevices: { getUserMedia: () => Promise.resolve() } },
      }),
    ).toBe(true);
  });
});
