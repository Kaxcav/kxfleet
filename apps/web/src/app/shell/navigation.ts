import type { LucideIcon } from "lucide-react";
import {
  Activity, Bell, Bot, Boxes, Building2, CalendarClock, ChartNoAxesCombined, ClipboardCheck,
  ClipboardList, Database, FileClock, History, LayoutDashboard, Package,
  Palette, Presentation, Receipt, ScrollText, Settings2, ShieldCheck, SlidersHorizontal, Sparkles, ShoppingCart, Truck, Users, Warehouse,
  Wrench, TriangleAlert,
} from "lucide-react";

export interface NavigationItem { to: string; label: string; icon: LucideIcon }
export interface NavigationGroup { label: string; items: NavigationItem[] }

export const navigation: NavigationGroup[] = [
  { label: "Operação", items: [
    { to: "/", label: "Hoje", icon: LayoutDashboard },
    { to: "/apresentacao", label: "Apresentação (Demo)", icon: Presentation },
    { to: "/indicadores", label: "Indicadores", icon: ChartNoAxesCombined },
    { to: "/checklists", label: "Vistorias", icon: ClipboardCheck },
    { to: "/veiculos", label: "Veículos", icon: Truck },
    { to: "/nao-conformidades", label: "Não conformidades", icon: TriangleAlert },
    { to: "/alertas", label: "Alertas", icon: Bell },
  ] },
  { label: "Cadastros", items: [
    { to: "/cadastros/unidades", label: "Unidades", icon: Building2 },
    { to: "/cadastros/usuarios", label: "Usuários", icon: Users },
    { to: "/cadastros/templates", label: "Templates", icon: ClipboardList },
    { to: "/cadastros/avancados", label: "Cadastros avançados", icon: SlidersHorizontal },
  ] },
  { label: "Configurações", items: [
    { to: "/configuracoes/marca", label: "Marca", icon: Palette },
    { to: "/configuracoes/notificacoes", label: "Notificações", icon: Settings2 },
    { to: "/configuracoes/retencao", label: "Retenção", icon: ShieldCheck },
    { to: "/configuracoes/auditoria", label: "Auditoria", icon: ScrollText },
  ] },
  { label: "Módulos", items: [
    { to: "/modulos/gestao-diaria", label: "Gestão diária", icon: Activity },
    { to: "/preventiva", label: "Preventiva", icon: CalendarClock },
    { to: "/modulos/servicos", label: "Serviços e OS", icon: Wrench },
    { to: "/aquisicoes", label: "Aquisições (P2P)", icon: ShoppingCart },
    { to: "/modulos/pecas", label: "Peças", icon: Package },
    { to: "/modulos/almoxarifado", label: "Almoxarifado", icon: Warehouse },
    { to: "/modulos/portal-distribuidor", label: "Portal distribuidor", icon: Boxes },
    { to: "/financeiro", label: "Conciliação NF", icon: Receipt },
    { to: "/orquestrador", label: "Orquestrador DAG", icon: Bot },
    { to: "/ia", label: "IA Visual", icon: Sparkles },
    { to: "/modulos/dados-operacao", label: "Dados da operação", icon: Database },
    { to: "/modulos/visao-historica", label: "Visão histórica", icon: History },
  ] },
];

export const developerItem: NavigationItem = { to: "/dev/ui", label: "Galeria de UI", icon: FileClock };
