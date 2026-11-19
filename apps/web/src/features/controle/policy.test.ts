import { describe, expect, it } from "vitest";
import {
  applyLegacy, blockedByParent, computeChanges, disabledToggles, effectiveValues, filterToggles,
  controleTabFromSearch, groupLabel, groupToggles, legacyTargets, parentToggle, summarizeChanges, withValue, EMPTY_FILTER, type Toggle,
} from "./policy";

const t = (id: string, over: Partial<Toggle> = {}): Toggle => ({
  id, label: `Rótulo ${id}`, group: "modulos", core: false, origin: "anterior", default_enabled: true, consequence: `Consequência ${id}`, ...over,
});
function at(id: string): Toggle {
  const found = catalog.find((toggle) => toggle.id === id);
  if (!found) throw new Error(`chave de teste ausente: ${id}`);
  return found;
}
const catalog: Toggle[] = [
  t("mod.orquestrador"),
  t("auto.robos", { group: "automacoes", parent_id: "mod.orquestrador" }),
  t("mod.alertas", { origin: "novo", label: "Alertas", description: "Avisos automáticos" }),
  t("ia.inspecao_visual", { group: "ia", origin: "novo", label: "Inspeção visual das fotos" }),
  t("ia.abrir_nc", { group: "ia", origin: "novo", parent_id: "ia.inspecao_visual" }),
  t("nucleo.x", { core: true }),
];

describe("effectiveValues", () => {
  it("sem documento tudo vale o padrão", () => {
    expect(Object.values(effectiveValues(catalog, {})).every(Boolean)).toBe(true);
  });
  it("mãe desligada desliga a filha, mesmo com a filha ligada no documento", () => {
    const v = effectiveValues(catalog, { modules: { "mod.orquestrador": false, "auto.robos": true } });
    expect(v["auto.robos"]).toBe(false);
    expect(v["mod.orquestrador"]).toBe(false);
  });
  it("religar a mãe devolve a filha ao próprio valor", () => {
    expect(effectiveValues(catalog, { modules: { "auto.robos": false } })["auto.robos"]).toBe(false);
    expect(effectiveValues(catalog, { modules: { "mod.orquestrador": true } })["auto.robos"]).toBe(true);
  });
  it("núcleo não desliga e ciclo não trava", () => {
    expect(effectiveValues(catalog, { modules: { "nucleo.x": false } })["nucleo.x"]).toBe(true);
    const ciclo = [t("a", { parent_id: "b" }), t("b", { parent_id: "a" })];
    expect(effectiveValues(ciclo, {})).toEqual({ a: true, b: true });
  });
  it("respeita default_enabled = false", () => {
    expect(effectiveValues([t("z", { default_enabled: false })], {}).z).toBe(false);
  });
});

describe("withValue e computeChanges", () => {
  it("guarda só a diferença em relação ao padrão", () => {
    const off = withValue({}, at("mod.alertas"), false);
    expect(off.modules).toEqual({ "mod.alertas": false });
    expect(withValue(off, at("mod.alertas"), true).modules).toEqual({});
  });
  it("ignora núcleo", () => {
    expect(withValue({}, at("nucleo.x"), false)).toEqual({});
  });
  it("lista as mudanças do rascunho em relação ao publicado, incluindo a filha dependente", () => {
    const published = { modules: { "mod.alertas": false } };
    const draft = { modules: { "ia.inspecao_visual": false } };
    const changes = computeChanges(catalog, published, draft);
    expect(changes.map((c) => [c.toggle_id, c.from, c.to])).toEqual([
      ["mod.alertas", false, true],
      ["ia.inspecao_visual", true, false],
      ["ia.abrir_nc", true, false],
    ]);
    expect(changes[1]?.label).toBe("Inspeção visual das fotos");
  });
  it("sem diferença, sem mudanças", () => {
    expect(computeChanges(catalog, { modules: { "mod.alertas": false } }, { modules: { "mod.alertas": false } })).toEqual([]);
  });
});

describe("igual à plataforma anterior", () => {
  it("aponta só chaves novas e ligadas", () => {
    expect(legacyTargets(catalog, {}).map((x) => x.id)).toEqual(["mod.alertas", "ia.inspecao_visual", "ia.abrir_nc"]);
    expect(legacyTargets(catalog, { modules: { "mod.alertas": false } }).map((x) => x.id)).toEqual(["ia.inspecao_visual", "ia.abrir_nc"]);
  });
  it("aplica no rascunho sem tocar nas chaves anteriores", () => {
    const next = applyLegacy(catalog, {});
    expect(next.modules).toEqual({ "mod.alertas": false, "ia.inspecao_visual": false, "ia.abrir_nc": false });
    expect(legacyTargets(catalog, next)).toEqual([]);
  });
});

describe("resumo de publicação", () => {
  it("separa desligar de religar na ordem do catálogo", () => {
    const changes = computeChanges(catalog, { modules: { "mod.alertas": false } }, { modules: { "ia.abrir_nc": false, "mod.orquestrador": false } });
    const summary = summarizeChanges([...changes].reverse(), catalog);
    expect(summary.turnOff.map((c) => c.toggle_id)).toEqual(["mod.orquestrador", "auto.robos", "ia.abrir_nc"]);
    expect(summary.turnOn.map((c) => c.toggle_id)).toEqual(["mod.alertas"]);
  });
});

describe("agrupamento, filtro e dependência", () => {
  it("agrupa na ordem fixa e deixa grupo desconhecido no fim", () => {
    const groups = groupToggles([t("a", { group: "xyz" }), t("b", { group: "saidas" }), t("c", { group: "modulos" })]);
    expect(groups.map((g) => g.group)).toEqual(["modulos", "saidas", "xyz"]);
  });
  it("lista desligadas agrupadas, incluindo filha por dependência, sem núcleo", () => {
    const groups = disabledToggles(catalog, { modules: { "mod.orquestrador": false } });
    expect(groups.flatMap((g) => g.items.map((i) => i.id))).toEqual(["mod.orquestrador", "auto.robos"]);
    expect(disabledToggles(catalog, {})).toEqual([]);
  });
  it("busca sem acento nem caixa, e filtros", () => {
    const eff = effectiveValues(catalog, { modules: { "mod.alertas": false } });
    expect(filterToggles(catalog, { ...EMPTY_FILTER, query: "INSPECAO" }, eff).map((x) => x.id)).toEqual(["ia.inspecao_visual"]);
    expect(filterToggles(catalog, { ...EMPTY_FILTER, query: "avisos" }, eff).map((x) => x.id)).toEqual(["mod.alertas"]);
    expect(filterToggles(catalog, { ...EMPTY_FILTER, onlyOff: true }, eff).map((x) => x.id)).toEqual(["mod.alertas"]);
    expect(filterToggles(catalog, { ...EMPTY_FILTER, onlyNew: true }, eff).map((x) => x.id)).toEqual(["mod.alertas", "ia.inspecao_visual", "ia.abrir_nc"]);
    expect(filterToggles(catalog, { query: "alert", onlyOff: false, onlyNew: true }, eff)).toHaveLength(1);
  });
  it("informa sempre a mãe de que a filha depende, e indica bloqueio quando a mãe está desligada", () => {
    expect(parentToggle(at("ia.abrir_nc"), catalog)?.label).toBe("Inspeção visual das fotos");
    expect(parentToggle(at("mod.alertas"), catalog)).toBeUndefined();
    const eff = effectiveValues(catalog, { modules: { "ia.inspecao_visual": false } });
    expect(blockedByParent(at("ia.abrir_nc"), catalog, eff)?.id).toBe("ia.inspecao_visual");
    expect(blockedByParent(at("auto.robos"), catalog, eff)).toBeUndefined();
  });
});

describe("grupos novos e aba pedida pela URL", () => {
  it("mostra o grupo Ajuda e treinamento e dá nome legível a qualquer grupo desconhecido", () => {
    expect(groupLabel("ajuda")).toBe("Ajuda e treinamento");
    expect(groupLabel("modulos")).toBe("Módulos");
    expect(groupLabel("relatorios_extras")).toBe("Relatorios extras");
  });
  it("não esconde o grupo novo: ele entra na lista, depois dos grupos conhecidos e antes do aplicativo", () => {
    const groups = groupToggles([t("a", { group: "xyz" }), t("b", { group: "ajuda" }), t("c", { group: "aplicativo" }), t("d", { group: "modulos" })]);
    expect(groups.map((g) => g.group)).toEqual(["modulos", "ajuda", "aplicativo", "xyz"]);
    expect(groups.find((g) => g.group === "ajuda")?.label).toBe("Ajuda e treinamento");
    expect(groups.find((g) => g.group === "xyz")?.label).toBe("Xyz");
  });
  it("abre a aba pedida em ?tab= e cai na Visão geral quando o valor não existe", () => {
    expect(controleTabFromSearch("aplicativo")).toBe("aplicativo");
    expect(controleTabFromSearch("funcoes")).toBe("funcoes");
    expect(controleTabFromSearch("historico")).toBe("historico");
    expect(controleTabFromSearch(undefined)).toBe("geral");
    expect(controleTabFromSearch("nao-existe")).toBe("geral");
  });
});
