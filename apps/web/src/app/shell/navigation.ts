import type { LucideIcon } from "lucide-react";
import { isPathEnabled } from "../../features/controle/menu-map";
import {
  Activity, Bell, CalendarClock, ChartNoAxesCombined, CircleHelp, ClipboardCheck, Database, History,
  LayoutDashboard, Package, Receipt, BrainCircuit, ShoppingCart, Settings, Store, Truck, TriangleAlert,
  Warehouse, Workflow, Wrench,
} from "lucide-react";

export interface NavigationItem { to: string; label: string; icon: LucideIcon; adminOnly?: boolean }
/** `label` vazio = grupo sem título (itens 1 a 10 do menu da plataforma anterior). */
export interface NavigationGroup { id: string; label: string; items: NavigationItem[] }

/**
 * Menu lateral. Ordem e nomes seguem a plataforma anterior (itens 1 a 10, sem título de grupo);
 * o grupo "Frota" traz o que o kxfleet tem a mais. Não reordene: há teste que trava esta lista.
 */
export const navigation: NavigationGroup[] = [
  { id: "principal", label: "", items: [
    { to: "/", label: "Início", icon: LayoutDashboard },
    { to: "/indicadores", label: "Indicadores", icon: ChartNoAxesCombined },
    { to: "/modulos/gestao-diaria", label: "Gestão diária", icon: Activity },
    { to: "/modulos/aquisicoes", label: "Aquisição de Peças", icon: ShoppingCart },
    { to: "/modulos/almoxarifado", label: "Almoxarifado", icon: Warehouse },
    { to: "/checklists", label: "Dados da operação", icon: Database },
    { to: "/modulos/visao-historica", label: "Visão histórica", icon: History },
    { to: "/modulos/orquestrador", label: "Orquestrador", icon: Workflow },
    { to: "/modulos/portal-distribuidor", label: "Portal Distribuidor", icon: Store },
    { to: "/modulos/servicos", label: "Serviços", icon: Wrench },
  ] },
  { id: "frota", label: "Frota", items: [
    { to: "/veiculos", label: "Ativos", icon: Truck },
    { to: "/nao-conformidades", label: "Não conformidades", icon: TriangleAlert },
    { to: "/alertas", label: "Alertas", icon: Bell },
    { to: "/modulos/preventiva", label: "Preventiva", icon: CalendarClock },
    { to: "/modulos/pecas", label: "Peças", icon: Package },
    { to: "/modulos/financeiro", label: "Financeiro", icon: Receipt },
    { to: "/modulos/ia-inspecao", label: "Assistente de dados", icon: BrainCircuit },
  ] },
];

/** Rodapé do menu (sempre visível para quem está logado). */
export const footerNavigation: NavigationItem[] = [
  { to: "/configuracoes", label: "Configurações", icon: Settings },
  { to: "/ajuda", label: "Ajuda", icon: CircleHelp },
];

export const developerItem: NavigationItem = { to: "/dev/ui", label: "Galeria de UI", icon: ClipboardCheck };

/** Nome das telas que não estão no menu (topo da página). */
const EXTRA_TITLES: readonly { prefix: string; label: string }[] = [
  { prefix: "/configuracoes/marca", label: "Aparência da empresa" },
  { prefix: "/configuracoes/sso", label: "Login único (SSO)" },
  { prefix: "/configuracoes/budget-2fa", label: "Código de segurança de orçamentos" },
  { prefix: "/configuracoes/notificacoes", label: "Notificações" },
  { prefix: "/configuracoes/retencao", label: "Guarda de fotos e dados" },
  { prefix: "/configuracoes/auditoria", label: "Histórico de ações" },
  { prefix: "/configuracoes/controle", label: "Central de controle" },
  { prefix: "/brainstorming", label: "Central de controle" },
  { prefix: "/cadastros/usuarios", label: "Usuários" },
  { prefix: "/cadastros/unidades", label: "Filiais" },
  { prefix: "/cadastros/templates", label: "Formulários" },
  { prefix: "/modulos/cadastros-avancados", label: "Condutores e cadastros" },
  { prefix: "/modulos/dados-operacao", label: "Utilização da frota" },
  { prefix: "/alertas/regras", label: "Regras de alertas" },
];

function matches(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/** Nome da tela para o topo. Mais específico primeiro; "/" só casa com a raiz. */
export function pageTitleFor(pathname: string): string {
  const extra = EXTRA_TITLES.find((item) => matches(pathname, item.prefix));
  if (extra) return extra.label;
  const all = [...navigation.flatMap((group) => group.items), ...footerNavigation];
  const found = all
    .filter((item) => (item.to === "/" ? pathname === "/" : matches(pathname, item.to)))
    .sort((a, b) => b.to.length - a.to.length)[0];
  return found?.label ?? "HyperFleet";
}

export interface NavigationVisibility { modules: Record<string, boolean> | undefined; isAdmin: boolean }

/**
 * Menu visível para o usuário: esconde "só admin" de quem não é admin e telas cujas chaves
 * estão desligadas. Sem projeção (carregando/falhou) o menu fica como era: o servidor recusa.
 */
export function visibleNavigation(groups: NavigationGroup[], visibility: NavigationVisibility): NavigationGroup[] {
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => (!item.adminOnly || visibility.isAdmin) && isPathEnabled(item.to, visibility.modules)),
    }))
    .filter((group) => group.items.length > 0);
}
