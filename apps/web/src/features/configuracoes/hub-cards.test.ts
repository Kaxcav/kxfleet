import { describe, expect, it } from "vitest";
import { HUB_CARDS, HUB_SECTION_TITLES, visibleHubSections } from "./hub-cards";
import { AUDIT_ACTION_LABELS, auditActionLabel } from "./audit-labels";

const ids = (access: Parameters<typeof visibleHubSections>[0]) => visibleHubSections(access).flatMap((section) => section.cards.map((card) => card.id));

describe("hub de Configurações", () => {
  it("quatro seções com título em caixa alta, na ordem da SPEC", () => {
    expect(Object.values(HUB_SECTION_TITLES)).toEqual(["PESSOAS E ACESSO", "DADOS E CAMPOS", "MANUTENÇÃO", "PLATAFORMA"]);
    expect(visibleHubSections({ modules: undefined, isAdmin: true }).map((section) => section.title)).toEqual(Object.values(HUB_SECTION_TITLES));
  });
  it("administrador vê todos os cartões", () => {
    expect(ids({ modules: {}, isAdmin: true })).toHaveLength(HUB_CARDS.length);
  });
  it("quem não administra só vê cartões abertos a todos", () => {
    const visible = ids({ modules: {}, isAdmin: false });
    expect(visible).toEqual(["condutores", "filiais", "campos", "formularios", "uploads", "ordem-de-servico", "manutencao-externa", "aquisicao", "preventiva", "oficinas", "lista-servicos", "lista-pecas", "condicoes-pagamento", "distribuidores", "almoxarifado", "templates"]);
    expect(visible).not.toContain("usuarios");
    expect(visible).not.toContain("controle");
  });
  it("função desligada esconde o cartão da tela e a seção vazia some", () => {
    const off = { "mod.cadastros_avancados": false, "mod.preventiva": false, "mod.pecas": false, "mod.portal_distribuidor": false, "mod.servicos": false };
    const visible = ids({ modules: off, isAdmin: false });
    expect(visible).toEqual(["filiais", "formularios", "ordem-de-servico", "manutencao-externa", "aquisicao", "lista-servicos", "condicoes-pagamento", "almoxarifado"]);
    expect(visibleHubSections({ modules: off, isAdmin: false }).map((section) => section.id)).toEqual(["dados", "manutencao"]);
  });
  it("todo cartão tem título, descrição e destino", () => {
    for (const card of HUB_CARDS) {
      expect(card.title.length).toBeGreaterThan(0);
      expect(card.description.length).toBeGreaterThan(10);
      expect(card.to.startsWith("/")).toBe(true);
    }
    expect(new Set(HUB_CARDS.map((card) => card.id)).size).toBe(HUB_CARDS.length);
  });
});

describe("Histórico de ações", () => {
  it("traduz o código da ação e nunca mostra o código cru", () => {
    expect(auditActionLabel("template.published")).toBe("Formulário publicado");
    // ação que ainda não tem tradução cai num texto em português, nunca no código cru
    expect(auditActionLabel("algo.novo_aqui")).toBe("Outra ação registrada no sistema");
    expect(Object.entries(AUDIT_ACTION_LABELS).every(([code, label]) => label !== code)).toBe(true);
  });
});

describe("textos dos cartões", () => {
  it("não prometem o que as telas não fazem", () => {
    const text = HUB_CARDS.map((card) => card.description).join(" ").toLowerCase();
    expect(text).not.toContain("faturamento");
    expect(text).not.toContain("canais padrão");
  });
});
