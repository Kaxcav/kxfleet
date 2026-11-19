import type { components } from "contracts/gen/ts/types";
import { humanizeCode } from "../shared/labels";

export type Toggle = components["schemas"]["AccessToggle"];
export type PolicyDocument = components["schemas"]["AccessPolicyDocument"];
export type Change = components["schemas"]["AccessChange"];

/** Ordem e nome dos grupos exibidos ao usuário. Grupos desconhecidos entram ao final, na ordem do catálogo. */
export const GROUP_LABELS: Record<string, string> = {
  modulos: "Módulos",
  ia: "Inteligência artificial",
  automacoes: "Automações",
  saidas: "Saídas",
  ajuda: "Ajuda e treinamento",
  aplicativo: "Aplicativo",
};
const GROUP_ORDER = Object.keys(GROUP_LABELS);

/** O catálogo vem do servidor: um grupo novo aparece com nome legível (nunca o código cru) em vez de ser escondido. */
export function groupLabel(group: string): string { return GROUP_LABELS[group] ?? humanizeCode(group); }

/** Abas da Central de controle. O Hub de Configurações abre a aba pelo `?tab=` (ex.: aplicativo). */
export type ControleTab = "geral" | "funcoes" | "aplicativo" | "historico";
const CONTROLE_TABS: readonly ControleTab[] = ["geral", "funcoes", "aplicativo", "historico"];

/** Aba pedida na URL; valor desconhecido abre a Visão geral. */
export function controleTabFromSearch(value: string | undefined): ControleTab {
  return CONTROLE_TABS.find((tab) => tab === value) ?? "geral";
}

/** Valor próprio da chave no documento (sem olhar a mãe). Núcleo é sempre ligado. */
export function ownValue(toggle: Toggle, doc: PolicyDocument): boolean {
  if (toggle.core) return true;
  return doc.modules?.[toggle.id] ?? toggle.default_enabled;
}

/** Valor efetivo de todas as chaves: padrão + diferença do documento + regra da mãe (mãe desligada = filha desligada). */
export function effectiveValues(catalog: readonly Toggle[], doc: PolicyDocument): Record<string, boolean> {
  const byId = new Map(catalog.map((toggle) => [toggle.id, toggle]));
  const memo = new Map<string, boolean>();
  const resolve = (toggle: Toggle, seen: ReadonlySet<string>): boolean => {
    const cached = memo.get(toggle.id);
    if (cached !== undefined) return cached;
    let value = ownValue(toggle, doc);
    const parent = toggle.parent_id ? byId.get(toggle.parent_id) : undefined;
    if (value && parent && !seen.has(parent.id)) value = resolve(parent, new Set([...seen, toggle.id]));
    memo.set(toggle.id, value);
    return value;
  };
  const result: Record<string, boolean> = {};
  for (const toggle of catalog) result[toggle.id] = resolve(toggle, new Set([toggle.id]));
  return result;
}

/** Grava a chave no documento guardando só a diferença em relação ao padrão. */
export function withValue(doc: PolicyDocument, toggle: Toggle, value: boolean): PolicyDocument {
  if (toggle.core) return doc;
  const others = Object.entries(doc.modules ?? {}).filter(([id]) => id !== toggle.id);
  const modules = Object.fromEntries(value === toggle.default_enabled ? others : [...others, [toggle.id, value]]);
  return { ...doc, modules };
}

/**
 * Mudanças de `next` em relação a `base`, na ordem do catálogo, com rótulo e consequência.
 * Inclui as filhas arrastadas pela mãe (mesma regra de `Diff` no servidor) e preserva mudanças
 * explícitas da filha quando a mãe permanece desligada.
 */
export function computeChanges(catalog: readonly Toggle[], base: PolicyDocument, next: PolicyDocument): Change[] {
  const effBase = effectiveValues(catalog, base);
  const effNext = effectiveValues(catalog, next);
  const changes: Change[] = [];
  for (const toggle of catalog) {
    if (toggle.core) continue;
    let from = effBase[toggle.id] ?? true;
    let to = effNext[toggle.id] ?? true;
    if (from === to) {
      const ownFrom = ownValue(toggle, base);
      const ownTo = ownValue(toggle, next);
      if (ownFrom === ownTo) continue;
      from = ownFrom;
      to = ownTo;
    }
    const consequence = to ? "Volta a funcionar; os dados guardados reaparecem." : toggle.consequence;
    changes.push({ toggle_id: toggle.id, label: toggle.label, from, to, consequence });
  }
  return changes;
}

/** Chaves `origin = novo` que hoje estão ligadas: são as que "Deixar igual à plataforma anterior" desliga. */
export function legacyTargets(catalog: readonly Toggle[], doc: PolicyDocument): Toggle[] {
  return catalog.filter((toggle) => !toggle.core && toggle.origin === "novo" && ownValue(toggle, doc));
}

/** Documento com todas as chaves `origin = novo` desligadas (não publica). */
export function applyLegacy(catalog: readonly Toggle[], doc: PolicyDocument): PolicyDocument {
  return legacyTargets(catalog, doc).reduce((current, toggle) => withValue(current, toggle, false), doc);
}

export interface PublishSummary { turnOff: Change[]; turnOn: Change[] }

/** Separa o que será desligado do que será religado, mantendo a ordem do catálogo. */
export function summarizeChanges(changes: readonly Change[], catalog: readonly Toggle[]): PublishSummary {
  const order = new Map(catalog.map((toggle, index) => [toggle.id, index]));
  const sorted = [...changes].sort((a, b) => (order.get(a.toggle_id) ?? 0) - (order.get(b.toggle_id) ?? 0));
  return { turnOff: sorted.filter((change) => !change.to), turnOn: sorted.filter((change) => change.to) };
}

export interface ToggleGroup { group: string; label: string; items: Toggle[] }

/** Agrupa na ordem fixa dos grupos; dentro de cada grupo, na ordem do catálogo. Grupos vazios não aparecem. */
export function groupToggles(toggles: readonly Toggle[]): ToggleGroup[] {
  const present = [...new Set(toggles.map((toggle) => toggle.group))];
  const ordered = [
    ...GROUP_ORDER.filter((group) => present.includes(group)),
    ...present.filter((group) => !GROUP_ORDER.includes(group)),
  ];
  return ordered.map((group) => ({ group, label: groupLabel(group), items: toggles.filter((toggle) => toggle.group === group) }));
}

/** O que está desligado (efetivo) agora, agrupado. Núcleo nunca aparece. */
export function disabledToggles(catalog: readonly Toggle[], doc: PolicyDocument): ToggleGroup[] {
  const effective = effectiveValues(catalog, doc);
  return groupToggles(catalog.filter((toggle) => !toggle.core && !effective[toggle.id]));
}

export interface ToggleFilter { query: string; onlyOff: boolean; onlyNew: boolean }
export const EMPTY_FILTER: ToggleFilter = { query: "", onlyOff: false, onlyNew: false };

function normalize(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

/** Busca por nome/descrição (sem acento, sem caixa) e filtros "só desligadas" / "só novas no kxfleet". */
export function filterToggles(toggles: readonly Toggle[], filter: ToggleFilter, effective: Record<string, boolean>): Toggle[] {
  const query = normalize(filter.query);
  return toggles.filter((toggle) => {
    if (filter.onlyOff && effective[toggle.id] !== false) return false;
    if (filter.onlyNew && toggle.origin !== "novo") return false;
    if (!query) return true;
    return normalize(`${toggle.label} ${toggle.description ?? ""}`).includes(query);
  });
}

/** Chave-mãe da qual esta função depende (visível mesmo quando a mãe está ligada). */
export function parentToggle(toggle: Toggle, catalog: readonly Toggle[]): Toggle | undefined {
  if (!toggle.parent_id) return undefined;
  return catalog.find((candidate) => candidate.id === toggle.parent_id);
}

/** Mãe de uma chave, quando ela está desligada e puxa a filha para baixo. */
export function blockedByParent(toggle: Toggle, catalog: readonly Toggle[], effective: Record<string, boolean>): Toggle | undefined {
  if (!toggle.parent_id || effective[toggle.parent_id] !== false) return undefined;
  return parentToggle(toggle, catalog);
}
