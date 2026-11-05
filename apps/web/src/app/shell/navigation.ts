import type { LucideIcon } from "lucide-react";
import {
  Activity, Bell, Boxes, Building2, ChartNoAxesCombined, ClipboardCheck,
  ClipboardList, Database, FileClock, History, LayoutDashboard, Package,
  Palette, ScrollText, Settings2, ShieldCheck, Truck, Users, Warehouse,
  Wrench, TriangleAlert,
} from "lucide-react";

export interface NavigationItem { to: string; label: string; icon: LucideIcon }
export interface NavigationGroup { label: string; items: NavigationItem[] }

export const navigation: NavigationGroup[] = [
  { label: "Operação", items: [
    { to: "/", label: "Hoje", icon: LayoutDashboard },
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
  ] },
  { label: "Configurações", items: [
    { to: "/configuracoes/marca", label: "Marca", icon: Palette },
    { to: "/configuracoes/notificacoes", label: "Notificações", icon: Settings2 },
    { to: "/configuracoes/retencao", label: "Retenção", icon: ShieldCheck },
    { to: "/configuracoes/auditoria", label: "Auditoria", icon: ScrollText },
  ] },
  { label: "Módulos", items: [
    { to: "/modulos/gestao-diaria", label: "Gestão diária", icon: Activity },
    { to: "/modulos/pecas", label: "Peças", icon: Package },
    { to: "/modulos/almoxarifado", label: "Almoxarifado", icon: Warehouse },
    { to: "/modulos/dados-operacao", label: "Dados da operação", icon: Database },
    { to: "/modulos/visao-historica", label: "Visão histórica", icon: History },
    { to: "/modulos/portal-distribuidor", label: "Portal distribuidor", icon: Boxes },
    { to: "/modulos/servicos", label: "Serviços", icon: Wrench },
  ] },
];

export const developerItem: NavigationItem = { to: "/dev/ui", label: "Galeria de UI", icon: FileClock };
