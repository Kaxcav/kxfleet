import { describe, expect, it } from "vitest";
import { ACCESS_ROUTES, CORE_MODULE_PATHS, isPathEnabled, mappedKeys, routeFor } from "../../features/controle/menu-map";
import { footerNavigation, navigation, pageTitleFor, visibleNavigation } from "./navigation";
import { filtersForPath } from "./topbar-filters";

const allItems = navigation.flatMap((group) => group.items);

describe("ordem e nomes do menu (trava a lista da SPEC)", () => {
  it("itens 1 a 10, sem título de grupo, na ordem da plataforma anterior", () => {
    const first = navigation[0];
    expect(first?.label).toBe("");
    expect(first?.items.map((item) => [item.label, item.to])).toEqual([
      ["Início", "/"],
      ["Indicadores", "/indicadores"],
      ["Gestão diária", "/modulos/gestao-diaria"],
      ["Aquisição de Peças", "/modulos/aquisicoes"],
      ["Almoxarifado", "/modulos/almoxarifado"],
      ["Dados da operação", "/checklists"],
      ["Visão histórica", "/modulos/visao-historica"],
      ["Orquestrador", "/modulos/orquestrador"],
      ["Portal Distribuidor", "/modulos/portal-distribuidor"],
      ["Serviços", "/modulos/servicos"],
    ]);
  });
  it("grupo Frota com os itens 11 a 17", () => {
    const frota = navigation[1];
    expect(frota?.label).toBe("Frota");
    expect(frota?.items.map((item) => [item.label, item.to])).toEqual([
      ["Ativos", "/veiculos"],
      ["Não conformidades", "/nao-conformidades"],
      ["Alertas", "/alertas"],
      ["Preventiva", "/modulos/preventiva"],
      ["Peças", "/modulos/pecas"],
      ["Financeiro", "/modulos/financeiro"],
      ["Assistente de dados", "/modulos/ia-inspecao"],
    ]);
    expect(navigation).toHaveLength(2);
  });
  it("rodapé: Configurações e Ajuda", () => {
    expect(footerNavigation.map((item) => [item.label, item.to])).toEqual([["Configurações", "/configuracoes"], ["Ajuda", "/ajuda"]]);
  });
  it("o título do topo acompanha o nome do menu", () => {
    for (const item of [...allItems, ...footerNavigation]) expect(pageTitleFor(item.to)).toBe(item.label);
    expect(pageTitleFor("/checklists/abc")).toBe("Dados da operação");
    expect(pageTitleFor("/configuracoes/marca")).toBe("Aparência da empresa");
    expect(pageTitleFor("/configuracoes/retencao")).toBe("Guarda de fotos e dados");
  });
});

describe("mapa chave -> menu/rotas", () => {
  it("todo item de menu de módulo está mapeado, exceto os de núcleo (lista explícita)", () => {
    const unmapped = allItems
      .filter((item) => item.to.startsWith("/modulos/") || item.to === "/alertas" || item.to === "/indicadores")
      .filter((item) => !CORE_MODULE_PATHS.includes(item.to))
      .filter((item) => routeFor(item.to) === undefined)
      .map((item) => item.to);
    expect(unmapped).toEqual([]);
  });
  it("as telas de núcleo não têm chave", () => {
    expect([...CORE_MODULE_PATHS]).toEqual(["/modulos/dados-operacao", "/modulos/visao-historica"]);
    for (const path of CORE_MODULE_PATHS) expect(routeFor(path)).toBeUndefined();
  });
  it("não há rota duplicada no mapa", () => {
    const paths = ACCESS_ROUTES.map((route) => route.path);
    expect(new Set(paths).size).toBe(paths.length);
  });
  it("itens de núcleo não são mapeados", () => {
    for (const to of ["/", "/checklists", "/veiculos", "/nao-conformidades", "/cadastros/usuarios", "/configuracoes/controle", "/configuracoes", "/ajuda"]) {
      expect(routeFor(to)).toBeUndefined();
    }
  });
  it("cobre as chaves de módulo do catálogo que têm tela", () => {
    expect(mappedKeys()).toEqual(expect.arrayContaining(["mod.financeiro", "mod.alertas", "mod.indicadores", "ia.consulta", "ia.inspecao_visual"]));
    expect(mappedKeys()).not.toContain("mod.dados_operacao");
    expect(mappedKeys()).not.toContain("mod.visao_historica");
  });
  it("mod.financeiro desligado esconde /modulos/financeiro e subrotas", () => {
    const modules = { "mod.financeiro": false };
    expect(isPathEnabled("/modulos/financeiro", modules)).toBe(false);
    expect(isPathEnabled("/modulos/financeiro/x", modules)).toBe(false);
    expect(isPathEnabled("/modulos/financeiro-outro", modules)).toBe(true);
    expect(isPathEnabled("/modulos/pecas", modules)).toBe(true);
  });
  it("a tela de IA só some com as duas chaves desligadas", () => {
    expect(isPathEnabled("/modulos/ia-inspecao", { "ia.consulta": false, "ia.inspecao_visual": true })).toBe(true);
    expect(isPathEnabled("/modulos/ia-inspecao", { "ia.consulta": true, "ia.inspecao_visual": false })).toBe(true);
    expect(isPathEnabled("/modulos/ia-inspecao", { "ia.consulta": false, "ia.inspecao_visual": false })).toBe(false);
  });
  it("sub-rotas de alertas seguem mod.alertas", () => {
    expect(isPathEnabled("/alertas/regras", { "mod.alertas": false })).toBe(false);
  });
});

describe("visibleNavigation", () => {
  it("sem projeção o menu fica inteiro", () => {
    const paths = visibleNavigation(navigation, { modules: undefined, isAdmin: false }).flatMap((g) => g.items.map((i) => i.to));
    expect(paths).toContain("/modulos/financeiro");
    expect(paths).toHaveLength(allItems.length);
  });
  it("remove item desligado e o grupo que ficou vazio", () => {
    const modules = Object.fromEntries(mappedKeys().map((key) => [key, false]));
    const groups = visibleNavigation(navigation, { modules, isAdmin: false });
    expect(groups.find((g) => g.id === "frota")?.items.map((i) => i.to)).toEqual(["/veiculos", "/nao-conformidades"]);
    expect(groups.flatMap((g) => g.items.map((i) => i.to))).toContain("/checklists");
  });
  it("respeita itens só de administrador", () => {
    const first = allItems[0];
    if (!first) throw new Error("menu vazio");
    const groups = [{ id: "x", label: "", items: [{ ...first, adminOnly: true }] }];
    expect(visibleNavigation(groups, { modules: {}, isAdmin: false })).toEqual([]);
    expect(visibleNavigation(groups, { modules: {}, isAdmin: true })).toHaveLength(1);
  });
});

describe("filtros do topo por tela", () => {
  it("Filial e Período só onde a tela usa", () => {
    expect(filtersForPath("/")).toEqual({ unit: true, period: false });
    expect(filtersForPath("/checklists")).toEqual({ unit: true, period: true });
    expect(filtersForPath("/checklists/abc")).toEqual({ unit: true, period: true });
    expect(filtersForPath("/configuracoes")).toEqual({ unit: false, period: false });
    expect(filtersForPath("/ajuda")).toEqual({ unit: false, period: false });
    expect(filtersForPath("/cadastros/usuarios")).toEqual({ unit: false, period: false });
  });
});
