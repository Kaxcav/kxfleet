import type { LucideIcon } from "lucide-react";
import {
  Activity, Bell, Building2, ChartNoAxesCombined, ClipboardCheck,
  ClipboardList, Database, FileClock, History, KeyRound, LayoutDashboard, Package,
  Palette, ScrollText, Settings2, ShieldCheck, Store, Truck, Users,
  Warehouse, Wrench, TriangleAlert, CalendarClock, Receipt, BrainCircuit, ShoppingCart, Workflow, UsersRound,
} from "lucide-react";

export interface NavigationItem { to: string; label: string; icon: LucideIcon }
export interface NavigationGroup { label: string; items: NavigationItem[] }

export const navigation: NavigationGroup[] = [
  { label: "Operação", items: [
    { to: "/", label: "Hoje", icon: LayoutDashboard },
    { to: "/indicadores", label: "BI & Indicadores", icon: ChartNoAxesCombined },
    { to: "/checklists", label: "Vistorias (LGPD)", icon: ClipboardCheck },
    { to: "/veiculos", label: "Veículos", icon: Truck },
    { to: "/nao-conformidades", label: "Não conformidades", icon: TriangleAlert },
    { to: "/alertas", label: "Alertas", icon: Bell },
  ] },
  { label: "Cadastros", items: [
    { to: "/cadastros/unidades", label: "Empresas, Deptos & Setores", icon: Building2 },
    { to: "/cadastros/usuarios", label: "Usuários & IAM O365", icon: Users },
    { to: "/cadastros/templates", label: "Templates & Sigilo", icon: ClipboardList },
    { to: "/modulos/cadastros-avancados", label: "Condutores & Comunicação", icon: UsersRound },
  ] },
  { label: "Configurações", items: [
    { to: "/configuracoes/marca", label: "Marca, Layout & O365", icon: Palette },
    { to: "/configuracoes/sso", label: "SSO / Entra ID", icon: KeyRound },
    { to: "/configuracoes/budget-2fa", label: "2FA de Orçamento", icon: ShieldCheck },
    { to: "/configuracoes/notificacoes", label: "Notificações", icon: Settings2 },
    { to: "/configuracoes/retencao", label: "Retenção & LGPD", icon: ShieldCheck },
    { to: "/configuracoes/auditoria", label: "Auditoria & Segurança", icon: ScrollText },
  ] },
  { label: "Módulos", items: [
    { to: "/modulos/gestao-diaria", label: "Gestão diária", icon: Activity },
    { to: "/modulos/servicos", label: "Serviços e OS", icon: Wrench },
    { to: "/modulos/pecas", label: "Peças", icon: Package },
    { to: "/modulos/almoxarifado", label: "Almoxarifado", icon: Warehouse },
    { to: "/modulos/preventiva", label: "Preventiva", icon: CalendarClock },
    { to: "/modulos/aquisicoes", label: "Aquisições", icon: ShoppingCart },
    { to: "/modulos/portal-distribuidor", label: "Portal do distribuidor", icon: Store },
    { to: "/modulos/financeiro", label: "Financeiro", icon: Receipt },
    { to: "/modulos/ia-inspecao", label: "IA de inspeção", icon: BrainCircuit },
    { to: "/modulos/orquestrador", label: "Orquestrador", icon: Workflow },
    { to: "/modulos/dados-operacao", label: "Dados da operação", icon: Database },
    { to: "/modulos/visao-historica", label: "Visão histórica", icon: History },
  ] },
];

export const developerItem: NavigationItem = { to: "/dev/ui", label: "Galeria de UI", icon: FileClock };
