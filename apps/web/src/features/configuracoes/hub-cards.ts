/**
 * Cartões do hub de Configurações (`/configuracoes`).
 *
 * Regra: só existe cartão para tela que de fato faz aquilo. Descrições seguem a plataforma anterior
 * quando o cartão é o mesmo. `adminOnly` esconde de quem não administra a empresa; as chaves da
 * Central de controle escondem o cartão quando a tela de destino está desligada (menu-map).
 * `tab` é o parâmetro `?tab=` da tela de destino (hoje só a Central de controle e os cadastros avançados
 * têm abas; quando a tela passar a ler o parâmetro, o cartão já abre na aba certa).
 */
import type { LucideIcon } from "lucide-react";
import {
  Bell, Building2, CalendarClock, ClipboardList, ClipboardPen, CreditCard, DatabaseBackup, History, KeyRound, ListChecks, ListPlus, Mail,
  MonitorSmartphone, Package, Palette, ShieldCheck, ShoppingCart, SlidersHorizontal, Store, Truck, Upload, UserRound, Users, Warehouse, Webhook, Wrench,
} from "lucide-react";
import { isPathEnabled } from "../controle/menu-map";

export type HubSectionId = "pessoas" | "dados" | "manutencao" | "plataforma";

export interface HubCard {
  id: string;
  section: HubSectionId;
  title: string;
  description: string;
  to: string;
  tab?: string;
  icon: LucideIcon;
  adminOnly?: boolean;
}

export interface HubSection { id: HubSectionId; title: string; cards: HubCard[] }

export const HUB_SECTION_TITLES: Record<HubSectionId, string> = {
  pessoas: "PESSOAS E ACESSO",
  dados: "DADOS E CAMPOS",
  manutencao: "MANUTENÇÃO",
  plataforma: "PLATAFORMA",
};

const CADASTROS = "/modulos/cadastros-avancados";

export const HUB_CARDS: readonly HubCard[] = [
  { id: "usuarios", section: "pessoas", title: "Usuários", description: "Convide seu time e administre permissões para cada perfil.", to: "/cadastros/usuarios", icon: Users, adminOnly: true },
  { id: "condutores", section: "pessoas", title: "Condutores", description: "Organize a base de registro de condutores na plataforma.", to: CADASTROS, tab: "drivers", icon: UserRound },
  { id: "sso", section: "pessoas", title: "Login único (SSO)", description: "Deixe sua equipe entrar com a conta de trabalho da Microsoft.", to: "/configuracoes/sso", icon: KeyRound, adminOnly: true },
  { id: "budget-2fa", section: "pessoas", title: "Código de segurança de orçamentos", description: "Exija um código do celular para aprovar orçamentos no portal.", to: "/configuracoes/budget-2fa", icon: ShieldCheck, adminOnly: true },
  { id: "controle", section: "pessoas", title: "Central de controle", description: "Escolha quais telas e funções ficam ligadas para a sua empresa.", to: "/configuracoes/controle", icon: SlidersHorizontal, adminOnly: true },

  { id: "filiais", section: "dados", title: "Filiais", description: "Cadastre a empresa (com CNPJ), os departamentos, os setores e as filiais, com cidade, estado e fuso horário.", to: "/cadastros/unidades", icon: Building2 },
  { id: "campos", section: "dados", title: "Campos customizados", description: "Personalize os campos de cadastro dos seus ativos.", to: CADASTROS, tab: "fields", icon: ListPlus },
  { id: "formularios", section: "dados", title: "Formulários", description: "Personalize formulários garantindo uma coleta de dados eficiente.", to: "/cadastros/templates", icon: ClipboardList },
  { id: "uploads", section: "dados", title: "Uploads", description: "Importe sua base de ativos e condutores em massa.", to: CADASTROS, tab: "uploads", icon: Upload },

  { id: "ordem-de-servico", section: "manutencao", title: "Ordem de Serviço", description: "Configure categorias, prioridades e regras de responsável e executor das Ordens de Serviço.", to: "/configuracoes/ordem-de-servico", icon: ClipboardPen },
  { id: "manutencao-externa", section: "manutencao", title: "Manutenção Externa", description: "Defina quem aprova os orçamentos das oficinas externas.", to: "/configuracoes/manutencao-externa", icon: Truck },
  { id: "aquisicao", section: "manutencao", title: "Aquisição de Peças", description: "Configure seu processo de aquisição de peças e sua lista de contatos.", to: "/configuracoes/aquisicao", icon: ShoppingCart },
  { id: "preventiva", section: "manutencao", title: "Preventiva", description: "Crie seus intervalos e planos de preventiva.", to: "/modulos/preventiva", icon: CalendarClock },
  { id: "oficinas", section: "manutencao", title: "Oficinas", description: "Gerencie as oficinas disponíveis para atendimento externo.", to: "/modulos/servicos", icon: Wrench },
  { id: "lista-servicos", section: "manutencao", title: "Lista de Serviços", description: "Gerencie a lista de serviços disponíveis para as operações de manutenção.", to: "/configuracoes/lista-de-servicos", icon: ListChecks },
  { id: "lista-pecas", section: "manutencao", title: "Lista de Peças", description: "Gerencie a lista de peças disponíveis para as operações de manutenção.", to: "/modulos/pecas", icon: Package },
  { id: "condicoes-pagamento", section: "manutencao", title: "Condições de Pagamento", description: "Lista de condições de pagamento que a oficina ou o distribuidor pode escolher ao responder uma cotação.", to: "/configuracoes/condicoes-de-pagamento", icon: CreditCard },
  { id: "distribuidores", section: "manutencao", title: "Distribuidores", description: "Gerencie a base de distribuidores cadastrados na plataforma.", to: "/modulos/portal-distribuidor", icon: Store },
  { id: "almoxarifado", section: "manutencao", title: "Almoxarifado", description: "Escolha as informações do ativo que aparecem nos pedidos de peça do almoxarifado.", to: "/configuracoes/almoxarifado", icon: Warehouse },

  { id: "aplicativo", section: "plataforma", title: "Aplicativo", description: "Escolha o que o aplicativo do operador pode fazer no preenchimento de checklists.", to: "/configuracoes/controle", tab: "aplicativo", icon: MonitorSmartphone, adminOnly: true },
  { id: "templates", section: "plataforma", title: "Templates", description: "Padronize os modelos de e-mail e de mensagens que o sistema envia.", to: CADASTROS, tab: "templates", icon: Mail },
  { id: "aparencia", section: "plataforma", title: "Aparência da empresa", description: "Nome, logo, cores e tamanho das linhas das tabelas.", to: "/configuracoes/marca", icon: Palette, adminOnly: true },
  { id: "integracoes", section: "plataforma", title: "Integrações", description: "Avise o sistema da sua empresa, por webhook, quando uma ordem de serviço é aberta e em outros acontecimentos.", to: "/configuracoes/integracoes", icon: Webhook, adminOnly: true },
  { id: "notificacoes", section: "plataforma", title: "Notificações", description: "Escolha o nome que aparece como remetente dos e-mails da sua empresa.", to: "/configuracoes/notificacoes", icon: Bell, adminOnly: true },
  { id: "retencao", section: "plataforma", title: "Guarda de fotos e dados", description: "Defina por quanto tempo as fotos e assinaturas dos checklists ficam guardadas.", to: "/configuracoes/retencao", icon: DatabaseBackup, adminOnly: true },
  { id: "auditoria", section: "plataforma", title: "Histórico de ações", description: "Veja quem fez o quê e quando no sistema.", to: "/configuracoes/auditoria", icon: History, adminOnly: true },
];

export interface HubAccess { modules: Record<string, boolean> | undefined; isAdmin: boolean }

export function canOpenCard(card: HubCard, access: HubAccess): boolean {
  if (card.adminOnly && !access.isAdmin) return false;
  return isPathEnabled(card.to, access.modules);
}

/** Seções com só os cartões que o usuário pode abrir; seção vazia some. */
export function visibleHubSections(access: HubAccess, cards: readonly HubCard[] = HUB_CARDS): HubSection[] {
  return (Object.keys(HUB_SECTION_TITLES) as HubSectionId[])
    .map((id) => ({ id, title: HUB_SECTION_TITLES[id], cards: cards.filter((card) => card.section === id && canOpenCard(card, access)) }))
    .filter((section) => section.cards.length > 0);
}

