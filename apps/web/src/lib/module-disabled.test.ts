import { describe, expect, it } from "vitest";
import { isModuleDisabledProblem, MODULE_DISABLED_MESSAGE } from "./module-disabled";
import { ApiError } from "./api";

describe("module_disabled", () => {
  it("reconhece pelo campo code", () => {
    expect(isModuleDisabledProblem({ code: "module_disabled", status: 403 })).toBe(true);
  });
  it("reconhece pelo type urn:kxfleet:module_disabled", () => {
    expect(isModuleDisabledProblem({ type: "urn:kxfleet:module_disabled", title: "x", status: 403 })).toBe(true);
  });
  it("não confunde outros erros", () => {
    expect(isModuleDisabledProblem({ type: "urn:kxfleet:forbidden" })).toBe(false);
    expect(isModuleDisabledProblem(undefined)).toBe(false);
    expect(isModuleDisabledProblem("module_disabled")).toBe(false);
  });
  it("ApiError mostra a mensagem clara em vez do texto técnico", () => {
    const error = new ApiError(403, { type: "urn:kxfleet:module_disabled", title: "module_disabled", status: 403, detail: "toggle mod.financeiro off" });
    expect(error.message).toBe(MODULE_DISABLED_MESSAGE);
    expect(error.moduleDisabled).toBe(true);
  });
});
