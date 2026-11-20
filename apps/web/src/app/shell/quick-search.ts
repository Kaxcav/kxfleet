/**
 * Itens e busca sem acento da janela "Buscar placa ou tela" (Ctrl+K no topo).
 * Reúne o menu lateral, o rodapé e as subtelas de Configurações e Cadastros,
 * seguindo as mesmas regras de perfil (`isAdmin`) e da Central de controle (`modules`).
 */
import type { LucideIcon } from "lucide-react";
import { Activity, Settings2 } from "lucide-react";
import { HUB_CARDS, canOpenCard, type HubCard } from "../../features/configuracoes/hub-cards";
import { isPathEnabled } from "../../features/controle/menu-map";
import { footerNavigation, navigation, visibleNavigation, type NavigationVisibility } from "./navigation";

export type QuickSearchGroup = "menu" | "subtelas";

export interface QuickSearchItem {
  id: string;
  group: QuickSearchGroup;
  label: string;
  to: string;
  tab?: string;
  icon: LucideIcon;
  keywords: readonly string[];
  /** Texto combinado (original + sem acento) para o componente de comando. */
  searchValue: string;
}

export const QUICK_SEARCH_EMPTY_TEXT =
  "Nenhuma tela com esse nome. Aperte Enter para buscar um ativo com esse texto.";

const MENU_EXTRA_KEYWORDS: Readonly<Record<string, readonly string[]>> = {
  "/checklists": ["Checklists", "Checklists realizados"],
  "/veiculos": ["Veículos", "Frota"],
  "/modulos/orquestrador": ["Robôs"],
  "/modulos/servicos": ["Ordens de serviço", "Oficinas"],
  "/modulos/pecas": ["Lista de Peças"],
  "/modulos/portal-distribuidor": ["Distribuidores"],
};

const HUB_LABEL_OVERRIDES: Readonly<Record<string, { label: string; keywords?: readonly string[] }>> = {
  filiais: {
    label: "Filiais e setores",
    keywords: ["Filiais", "Unidades", "Departamentos", "Setores", "Empresas"],
  },
  condutores: {
    label: "Condutores e cadastros",
    keywords: ["Condutores", "Motoristas", "CNH"],
  },
  aquisicao: {
    label: "Aquisição de Peças (Configurações)",
    keywords: ["Aquisição de Peças", "Compradores"],
  },
  almoxarifado: {
    label: "Almoxarifado (Configurações)",
    keywords: ["Almoxarifado", "Setup do Almoxarifado"],
  },
};

const EXTRA_SUBSCREENS: readonly {
  id: string;
  label: string;
  to: string;
  icon: LucideIcon;
  adminOnly?: boolean;
  keywords: readonly string[];
}[] = [
  {
    id: "regras-alertas",
    label: "Regras de alertas",
    to: "/alertas/regras",
    icon: Settings2,
    keywords: ["Alertas", "Configurar regras"],
  },
  {
    id: "utilizacao-frota",
    label: "Utilização da frota",
    to: "/modulos/dados-operacao",
    icon: Activity,
    keywords: ["Dados da operação", "Frota"],
  },
];

/** Normaliza texto para comparação sem diferenciar maiúsculas nem acentos. */
export function normalizeQuickSearch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR")
    .replace(/\s+/g, " ")
    .trim();
}

function makeSearchValue(id: string, label: string, keywords: readonly string[], to: string): string {
  const raw = [label, ...keywords].join(" ");
  return `${raw} ${normalizeQuickSearch(raw)} ${to} ${id}`;
}

function destinationKey(to: string, tab?: string): string {
  return tab ? `${to}?tab=${tab}` : to;
}

function hubCardToItem(card: HubCard): QuickSearchItem {
  const override = HUB_LABEL_OVERRIDES[card.id];
  const label = override?.label ?? card.title;
  const keywords = [...new Set([card.title, ...(override?.keywords ?? [])])].filter((word) => word !== label);
  const id = `sub:${card.id}`;
  return {
    id,
    group: "subtelas",
    label,
    to: card.to,
    tab: card.tab,
    icon: card.icon,
    keywords,
    searchValue: makeSearchValue(id, label, keywords, card.to),
  };
}

/**
 * Monta a lista de telas da busca rápida respeitando perfil (`isAdmin`) e
 * chaves da Central de controle (`modules`), sem duplicar destinos do menu.
 */
export function buildQuickSearchItems(visibility: NavigationVisibility): QuickSearchItem[] {
  const items: QuickSearchItem[] = [];
  const seenDestinations = new Set<string>();

  const menuEntries = [
    ...visibleNavigation(navigation, visibility).flatMap((group) => group.items),
    ...footerNavigation,
  ];
  for (const entry of menuEntries) {
    const key = destinationKey(entry.to);
    if (seenDestinations.has(key)) continue;
    seenDestinations.add(key);
    const id = `menu:${entry.to}`;
    const keywords = MENU_EXTRA_KEYWORDS[entry.to] ?? [];
    items.push({
      id,
      group: "menu",
      label: entry.label,
      to: entry.to,
      icon: entry.icon,
      keywords,
      searchValue: makeSearchValue(id, entry.label, keywords, entry.to),
    });
  }

  for (const card of HUB_CARDS) {
    if (!canOpenCard(card, visibility)) continue;
    const key = destinationKey(card.to, card.tab);
    if (seenDestinations.has(key)) continue;
    seenDestinations.add(key);
    items.push(hubCardToItem(card));
  }

  for (const extra of EXTRA_SUBSCREENS) {
    if (extra.adminOnly && !visibility.isAdmin) continue;
    if (!isPathEnabled(extra.to, visibility.modules)) continue;
    const key = destinationKey(extra.to);
    if (seenDestinations.has(key)) continue;
    seenDestinations.add(key);
    const id = `sub:${extra.id}`;
    items.push({
      id,
      group: "subtelas",
      label: extra.label,
      to: extra.to,
      icon: extra.icon,
      keywords: extra.keywords,
      searchValue: makeSearchValue(id, extra.label, extra.keywords, extra.to),
    });
  }

  return items;
}

function matchRank(item: QuickSearchItem, queryNormalized: string): number {
  const labelNormalized = normalizeQuickSearch(item.label);
  if (labelNormalized === queryNormalized) return 0;
  if (labelNormalized.startsWith(queryNormalized)) return 1;
  if (labelNormalized.includes(queryNormalized)) return 2;
  return 3;
}

/** Filtra itens da busca rápida com ou sem acento; consulta vazia devolve todos. */
export function filterQuickSearchItems(items: readonly QuickSearchItem[], query: string): QuickSearchItem[] {
  const normalized = normalizeQuickSearch(query);
  if (!normalized) return [...items];
  const tokens = normalized.split(" ");
  return items
    .map((item, index) => ({
      item,
      index,
      haystack: normalizeQuickSearch([item.label, ...item.keywords].join(" ")),
    }))
    .filter(({ haystack }) => tokens.every((token) => haystack.includes(token)))
    .sort((a, b) => matchRank(a.item, normalized) - matchRank(b.item, normalized) || a.index - b.index)
    .map(({ item }) => item);
}
