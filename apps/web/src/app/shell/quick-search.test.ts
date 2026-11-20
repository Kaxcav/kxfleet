import { describe, expect, it } from "vitest";
import {
  QUICK_SEARCH_EMPTY_TEXT,
  buildQuickSearchItems,
  filterQuickSearchItems,
  normalizeQuickSearch,
} from "./quick-search";

const labelsOf = (items: readonly { label: string }[]) => items.map((item) => item.label);

describe("busca rápida de telas (Ctrl+K)", () => {
  it("lista o menu principal e as subtelas de Configurações e Cadastros para administrador", () => {
    const items = buildQuickSearchItems({ modules: {}, isAdmin: true });
    const labels = labelsOf(items);

    expect(labels).toEqual(
      expect.arrayContaining([
        "Início",
        "Ativos",
        "Configurações",
        "Ajuda",
        "Usuários",
        "Formulários",
        "Filiais e setores",
        "Condutores e cadastros",
        "Central de controle",
        "Integrações",
        "Aparência da empresa",
        "Histórico de ações",
        "Regras de alertas",
        "Notificações",
        "Login único (SSO)",
        "Código de segurança de orçamentos",
        "Guarda de fotos e dados",
        "Utilização da frota",
      ]),
    );
    expect(new Set(items.map((item) => item.id)).size).toBe(items.length);
  });

  it("esconde subtelas exclusivas de administrador para outros perfis", () => {
    const items = buildQuickSearchItems({ modules: {}, isAdmin: false });
    const labels = labelsOf(items);

    expect(labels).toEqual(
      expect.arrayContaining([
        "Formulários",
        "Filiais e setores",
        "Condutores e cadastros",
        "Campos customizados",
        "Uploads",
        "Regras de alertas",
        "Lista de Serviços",
        "Ordem de Serviço",
      ]),
    );

    for (const adminScreen of [
      "Usuários",
      "Central de controle",
      "Integrações",
      "Aparência da empresa",
      "Histórico de ações",
      "Notificações",
      "Login único (SSO)",
      "Código de segurança de orçamentos",
      "Guarda de fotos e dados",
      "Aplicativo",
    ]) {
      expect(labels).not.toContain(adminScreen);
    }
  });

  it("respeita as chaves desligadas na Central de controle tanto no menu quanto nas subtelas", () => {
    const items = buildQuickSearchItems({
      modules: {
        "mod.alertas": false,
        "mod.cadastros_avancados": false,
        "mod.financeiro": false,
      },
      isAdmin: true,
    });
    const labels = labelsOf(items);

    expect(labels).not.toContain("Alertas");
    expect(labels).not.toContain("Regras de alertas");
    expect(labels).not.toContain("Condutores e cadastros");
    expect(labels).not.toContain("Campos customizados");
    expect(labels).not.toContain("Uploads");
    expect(labels).not.toContain("Templates");
    expect(labels).not.toContain("Financeiro");
    expect(labels).toContain("Usuários");
    expect(labels).toContain("Formulários");
  });

  it("acha telas com ou sem acento e ignora maiúsculas", () => {
    const items = buildQuickSearchItems({ modules: {}, isAdmin: true });

    expect(normalizeQuickSearch("  Usuários  ")).toBe("usuarios");
    expect(labelsOf(filterQuickSearchItems(items, "usuarios"))).toContain("Usuários");
    expect(labelsOf(filterQuickSearchItems(items, "USUÁRIOS"))).toContain("Usuários");
    expect(labelsOf(filterQuickSearchItems(items, "formularios"))).toContain("Formulários");
    expect(labelsOf(filterQuickSearchItems(items, "aparencia"))).toContain("Aparência da empresa");
    expect(labelsOf(filterQuickSearchItems(items, "historico acoes"))).toContain("Histórico de ações");
    expect(labelsOf(filterQuickSearchItems(items, "login unico"))).toContain("Login único (SSO)");
    expect(labelsOf(filterQuickSearchItems(items, "notificacoes"))).toContain("Notificações");
    expect(labelsOf(filterQuickSearchItems(items, "integracoes"))).toContain("Integrações");
  });

  it("devolve vazio para placa inexistente nas telas e expõe a mensagem orientando o Enter", () => {
    const items = buildQuickSearchItems({ modules: {}, isAdmin: true });

    expect(filterQuickSearchItems(items, "ABC1D23")).toEqual([]);
    expect(QUICK_SEARCH_EMPTY_TEXT).toBe(
      "Nenhuma tela com esse nome. Aperte Enter para buscar um ativo com esse texto.",
    );
  });
});
