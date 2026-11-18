import { describe, expect, it } from "vitest";
import { CADASTROS_TAB_INFO, CADASTROS_TABS, CNH_CATEGORIES, tabFromSearch, TRIGGER_OPTIONS, triggerLabel } from "./cadastros-utils";

describe("abas de Condutores e cadastros", () => {
  it("abre a aba pedida pelo ?tab= e cai em Condutores quando o valor não existe", () => {
    expect(tabFromSearch("fields")).toBe("fields");
    expect(tabFromSearch("uploads")).toBe("uploads");
    expect(tabFromSearch("templates")).toBe("templates");
    expect(tabFromSearch("drivers")).toBe("drivers");
    expect(tabFromSearch(undefined)).toBe("drivers");
    expect(tabFromSearch("qualquer-coisa")).toBe("drivers");
  });

  it("tem o título conhecido para cada aba do Hub de Configurações", () => {
    expect(CADASTROS_TAB_INFO.drivers.title).toBe("Condutores");
    expect(CADASTROS_TAB_INFO.fields.title).toBe("Campos customizados");
    expect(CADASTROS_TAB_INFO.uploads.title).toBe("Uploads");
    expect(CADASTROS_TAB_INFO.templates.title).toBe("Templates");
    expect(CADASTROS_TABS.every((tab) => CADASTROS_TAB_INFO[tab].description.length > 0)).toBe(true);
  });

  it("oferece as categorias de CNH com legenda completa", () => {
    expect(CNH_CATEGORIES).toContain("AE");
    expect(CNH_CATEGORIES).toContain("B");
    expect(CNH_CATEGORIES).toHaveLength(9);
  });
});

describe("quando enviar o template", () => {
  it("traduz eventos conhecidos e humaniza os desconhecidos", () => {
    expect(triggerLabel("vehicle.blocked")).toBe("Ativo bloqueado");
    expect(triggerLabel("nonconformity.opened")).toBe("Não conformidade aberta");
    expect(triggerLabel("")).toBe("Envio manual");
    expect(triggerLabel(undefined)).toBe("Envio manual");
  });

  it("lista as opções escolhíveis a partir do mapa de rótulos", () => {
    expect(TRIGGER_OPTIONS.some((option) => option.value === "vehicle.blocked" && option.label === "Ativo bloqueado")).toBe(true);
  });
});
