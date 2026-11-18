import { describe, expect, it } from "vitest";
import { ACCESS_ROUTES, isPathEnabled, mappedKeys, routeFor } from "../../features/controle/menu-map";
import { navigation, visibleNavigation } from "./navigation";

const allItems = navigation.flatMap((group) => group.items);

describe("mapa chave -> menu/rotas", () => {
  it("todo item de menu de módulo está mapeado (falha se entrar um item novo sem chave)", () => {
    const unmapped = allItems
      .filter((item) => item.to.startsWith("/modulos/") || item.to === "/alertas" || item.to === "/indicadores")
      .filter((item) => routeFor(item.to) === undefined)
      .map((item) => item.to);
    expect(unmapped).toEqual([]);
  });
  it("não há rota duplicada no mapa", () => {
    const paths = ACCESS_ROUTES.map((route) => route.path);
    expect(new Set(paths).size).toBe(paths.length);
  });
  it("itens de núcleo não são mapeados", () => {
    for (const to of ["/", "/checklists", "/veiculos", "/nao-conformidades", "/cadastros/usuarios", "/configuracoes/controle"]) {
      expect(routeFor(to)).toBeUndefined();
    }
  });
  it("cobre as chaves de módulo do catálogo que têm tela", () => {
    expect(mappedKeys()).toEqual(expect.arrayContaining(["mod.financeiro", "mod.alertas", "mod.indicadores", "ia.consulta", "ia.inspecao_visual"]));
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
  it("sem projeção o menu fica inteiro (exceto itens de admin para não admin)", () => {
    const paths = visibleNavigation(navigation, { modules: undefined, isAdmin: false }).flatMap((g) => g.items.map((i) => i.to));
    expect(paths).toContain("/modulos/financeiro");
    expect(paths).not.toContain("/configuracoes/controle");
  });
  it("admin vê a Central de controle", () => {
    const paths = visibleNavigation(navigation, { modules: {}, isAdmin: true }).flatMap((g) => g.items.map((i) => i.to));
    expect(paths).toContain("/configuracoes/controle");
  });
  it("remove item desligado e grupo que ficou vazio", () => {
    const modules = Object.fromEntries(mappedKeys().map((key) => [key, false]));
    const groups = visibleNavigation(navigation, { modules, isAdmin: false });
    expect(groups.find((g) => g.label === "Módulos")).toBeUndefined();
    expect(groups.flatMap((g) => g.items.map((i) => i.to))).toContain("/checklists");
  });
});
