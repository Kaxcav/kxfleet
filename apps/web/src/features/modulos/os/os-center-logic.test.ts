import { describe, expect, it } from "vitest";
import {
  applyCenterBoxesInput,
  CENTER_BOXES_MESSAGE,
  centerToForm,
  emptyCenterForm,
  toCenterPayload,
  validateCenterBoxes,
  validateCenterForm,
} from "./os-center-logic";

describe("validação de Boxes em Nova oficina e Editar oficina (DEF-SRV-001)", () => {
  it("não troca valores negativos, zero, decimais ou vazios por 1 em silêncio", () => {
    const base = { ...emptyCenterForm(), name: "Oficina Norte" };

    for (const bad of ["-5", "-1", "-0", "0", "", "   ", "1,5", "2.5", "abc"]) {
      const next = { ...base, ...applyCenterBoxesInput(bad) };
      expect(next.boxesInput).toBe(bad);
      expect(validateCenterBoxes(next), `valor "${bad}"`).toBe(CENTER_BOXES_MESSAGE);
      expect(validateCenterForm(next), `formulário com "${bad}"`).toBe(CENTER_BOXES_MESSAGE);
    }

    const badBrowserInput = { ...base, ...applyCenterBoxesInput("", true) };
    expect(validateCenterBoxes(badBrowserInput)).toBe(CENTER_BOXES_MESSAGE);
    expect(validateCenterForm(badBrowserInput)).toBe(CENTER_BOXES_MESSAGE);
  });

  it("aceita inteiros a partir de 1 e monta o payload exato sem mascarar", () => {
    const valid = { ...emptyCenterForm(), name: "Oficina Norte", ...applyCenterBoxesInput("6") };
    expect(validateCenterBoxes(valid)).toBeUndefined();
    expect(validateCenterForm(valid)).toBeUndefined();
    expect(toCenterPayload(valid).capacity_boxes).toBe(6);

    const negative = { ...emptyCenterForm(), name: "Oficina Norte", ...applyCenterBoxesInput("-3") };
    expect(toCenterPayload(negative).capacity_boxes).toBe(-3);
  });

  it("preserva boxes inválidos vindos de registro antigo ao abrir a edição para exigir correção explícita", () => {
    const form = centerToForm({
      name: "Oficina Antiga",
      cnpj: "",
      city: "Goiânia",
      state: "GO",
      phone: "",
      segments: ["Geral"],
      capacity_boxes: 0,
    });
    expect(form.capacityBoxes).toBe(0);
    expect(validateCenterForm(form)).toBe(CENTER_BOXES_MESSAGE);
  });
});
