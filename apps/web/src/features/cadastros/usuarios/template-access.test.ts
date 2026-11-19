import { describe, expect, it } from "vitest";
import { buildAccessBody, needsEmptySelectionConfirmation, normalizeMode, summarizeAccess, toggleId } from "./template-access";

describe("buildAccessBody", () => {
  it("em selected_templates envia os ids sem repetição", () => {
    expect(buildAccessBody("selected_templates", ["a", "b", "a"])).toStrictEqual({ mode: "selected_templates", template_ids: ["a", "b"] });
  });
  it("nos outros modos template_ids vai vazio", () => {
    expect(buildAccessBody("all_templates", ["a"])).toStrictEqual({ mode: "all_templates", template_ids: [] });
    expect(buildAccessBody("no_templates", ["a"])).toStrictEqual({ mode: "no_templates", template_ids: [] });
  });
});

describe("summarizeAccess", () => {
  it("só resume depois de carregado", () => {
    expect(summarizeAccess(undefined)).toBeUndefined();
  });
  it("todos, nenhum e contagem", () => {
    expect(summarizeAccess({ mode: "all_templates", template_ids: [] })).toBe("Todos");
    expect(summarizeAccess({ mode: "no_templates" })).toBe("Nenhum");
    expect(summarizeAccess({ mode: "selected_templates", template_ids: ["a"] })).toBe("1 formulário");
    expect(summarizeAccess({ mode: "selected_templates", template_ids: ["a", "b", "c"] })).toBe("3 formulários");
    expect(summarizeAccess({ mode: "selected_templates", template_ids: [] })).toBe("Nenhum");
  });
  it("modo desconhecido é tratado como todos", () => {
    expect(normalizeMode("xyz")).toBe("all_templates");
    expect(summarizeAccess({ mode: "xyz" })).toBe("Todos");
  });
});

describe("confirmação de seleção vazia", () => {
  it("só pede em selected_templates sem marcados", () => {
    expect(needsEmptySelectionConfirmation("selected_templates", [])).toBe(true);
    expect(needsEmptySelectionConfirmation("selected_templates", ["a"])).toBe(false);
    expect(needsEmptySelectionConfirmation("no_templates", [])).toBe(false);
  });
});

describe("toggleId", () => {
  it("marca sem duplicar e desmarca", () => {
    expect(toggleId(["a"], "b", true)).toStrictEqual(["a", "b"]);
    expect(toggleId(["a", "b"], "a", true)).toStrictEqual(["b", "a"]);
    expect(toggleId(["a", "b"], "a", false)).toStrictEqual(["b"]);
  });
});
