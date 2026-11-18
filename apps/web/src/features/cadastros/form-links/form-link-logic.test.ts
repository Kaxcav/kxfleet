import { describe, expect, it } from "vitest";
import {
  buildCreateBody, canCancel, canGenerateLink, codeSwitchEnabled, EMPTY_LINK_FORM, endLabel, fieldFromServer, linkFormError, parseDays, statusLabel,
} from "./form-link-logic";

describe("gestão dos links de preenchimento", () => {
  it("a ação só existe para formulário publicado e com a chave ligada", () => {
    expect(canGenerateLink({ status: "active", current_version: 2 }, true)).toBe(true);
    expect(canGenerateLink({ status: "active", current_version: 2 }, false)).toBe(false);
    expect(canGenerateLink({ status: "active", current_version: 0 }, true)).toBe(false);
    expect(canGenerateLink({ status: "archived", current_version: 2 }, true)).toBe(false);
  });

  it("situações em português e só o ativo se cancela", () => {
    expect(["active", "answered", "expired", "cancelled"].map(statusLabel)).toEqual(["Ativo", "Respondido", "Expirado", "Cancelado"]);
    expect(canCancel({ status: "active" })).toBe(true);
    expect(canCancel({ status: "answered" })).toBe(false);
    expect(endLabel("VoG4")).toBe("…VoG4");
    expect(endLabel(undefined)).toBe("--");
  });

  it("o ativo é obrigatório", () => {
    expect(linkFormError(EMPTY_LINK_FORM)).toMatchObject({ field: "vehicle" });
    expect(linkFormError({ ...EMPTY_LINK_FORM, vehicleId: "v1" })).toBeUndefined();
  });

  it("validade de 1 a 90 dias (padrão 7)", () => {
    expect(EMPTY_LINK_FORM.days).toBe("7");
    expect(parseDays("90")).toBe(90);
    expect(parseDays("91")).toBeUndefined();
    expect(parseDays("0")).toBeUndefined();
    expect(parseDays("1,5")).toBeUndefined();
    expect(linkFormError({ ...EMPTY_LINK_FORM, vehicleId: "v1", days: "120" })).toMatchObject({ field: "days" });
  });

  it("o código por e-mail só liga com e-mail válido, e nunca vai no corpo sem e-mail", () => {
    expect(codeSwitchEnabled("")).toBe(false);
    expect(codeSwitchEnabled("oficina")).toBe(false);
    expect(codeSwitchEnabled(" oficina@exemplo.com.br ")).toBe(true);
    const body = buildCreateBody({ vehicleId: "v1", email: "", requireCode: true, days: "7", note: "" });
    expect(body).toEqual({ vehicle_id: "v1", expires_in_days: 7 });
  });

  it("monta o corpo do contrato: e-mail em minúsculas, nota aparada", () => {
    expect(buildCreateBody({ vehicleId: "v1", email: " Oficina@Exemplo.com.br ", requireCode: true, days: "30", note: " Oficina do João " })).toEqual({
      vehicle_id: "v1", recipient_email: "oficina@exemplo.com.br", expires_in_days: 30, require_email_code: true, note: "Oficina do João",
    });
  });

  it("nota longa e e-mail inválido são recusados antes de chamar o servidor", () => {
    expect(linkFormError({ ...EMPTY_LINK_FORM, vehicleId: "v1", note: "x".repeat(501) })).toMatchObject({ field: "note" });
    expect(linkFormError({ ...EMPTY_LINK_FORM, vehicleId: "v1", email: "a b" })).toMatchObject({ field: "email" });
  });

  it("campo do erro do servidor vira campo da tela", () => {
    expect(fieldFromServer("vehicle_id")).toBe("vehicle");
    expect(fieldFromServer("expires_in_days")).toBe("days");
    expect(fieldFromServer("outro")).toBeUndefined();
  });
});
