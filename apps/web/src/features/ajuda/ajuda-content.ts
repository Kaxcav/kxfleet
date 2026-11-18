/**
 * Conteúdo da página Ajuda (`/ajuda`): guia "Onde ficou cada coisa" e contato de suporte.
 * Texto sem nome de outra plataforma: a coluna da esquerda é "o que você usava".
 */

export interface WhereIsItRow {
  /** Nome que o colaborador já conhece. */
  before: string;
  /** Onde está agora, em palavras. */
  now: string;
  /** Destino do link. */
  to: string;
  /** Aba de destino, quando a tela tem abas (`?tab=`). */
  tab?: string;
}

export const WHERE_IS_IT: readonly WhereIsItRow[] = [
  { before: "Home", now: "Início", to: "/" },
  { before: "Indicadores", now: "Indicadores", to: "/indicadores" },
  { before: "Gestão diária", now: "Gestão diária", to: "/modulos/gestao-diaria" },
  { before: "Aquisição de Peças", now: "Aquisição de Peças", to: "/modulos/aquisicoes" },
  { before: "Almoxarifado", now: "Almoxarifado", to: "/modulos/almoxarifado" },
  { before: "Dados da operação (checklists realizados)", now: "Dados da operação", to: "/checklists" },
  { before: "Dados da operação (odômetro e preventiva)", now: "Utilização da frota", to: "/modulos/dados-operacao" },
  { before: "Visão histórica", now: "Visão histórica", to: "/modulos/visao-historica" },
  { before: "Orquestrador", now: "Orquestrador", to: "/modulos/orquestrador" },
  { before: "Portal Distribuidor", now: "Portal Distribuidor", to: "/modulos/portal-distribuidor" },
  { before: "Serviços (ordens de serviço)", now: "Serviços", to: "/modulos/servicos" },
  { before: "Localizador ID", now: "Campo \"Localizador ID\" no alto do menu", to: "/veiculos" },
  { before: "Configurações > Usuários", now: "Configurações > Usuários", to: "/cadastros/usuarios" },
  { before: "Configurações > Condutores", now: "Configurações > Condutores", to: "/modulos/cadastros-avancados", tab: "drivers" },
  { before: "Configurações > Single Sign-On", now: "Configurações > Login único (SSO)", to: "/configuracoes/sso" },
  { before: "Configurações > Filiais", now: "Configurações > Filiais", to: "/cadastros/unidades" },
  { before: "Configurações > Campos customizados", now: "Configurações > Campos customizados", to: "/modulos/cadastros-avancados", tab: "fields" },
  { before: "Configurações > Formulários", now: "Configurações > Formulários", to: "/cadastros/templates" },
  { before: "Configurações > Uploads", now: "Configurações > Uploads", to: "/modulos/cadastros-avancados", tab: "uploads" },
  { before: "Configurações > Preventiva", now: "Configurações > Preventiva", to: "/modulos/preventiva" },
  { before: "Configurações > Lista de Peças", now: "Configurações > Lista de Peças", to: "/modulos/pecas" },
  { before: "Configurações > Distribuidores", now: "Configurações > Distribuidores", to: "/modulos/portal-distribuidor" },
  { before: "Configurações > Aplicativo", now: "Configurações > Aplicativo", to: "/configuracoes/controle", tab: "aplicativo" },
  { before: "Configurações > Templates", now: "Configurações > Templates", to: "/modulos/cadastros-avancados", tab: "templates" },
];

/** Contato de suporte guardado nas configurações da empresa (texto livre, editado por um administrador). */
export const SUPPORT_CONTACT_KEY = "support_contact";
export const SUPPORT_CONTACT_MAX = 500;

export function supportContactFrom(settings: unknown): string {
  if (typeof settings !== "object" || settings === null) return "";
  const value = (settings as Record<string, unknown>)[SUPPORT_CONTACT_KEY];
  return typeof value === "string" ? value.trim() : "";
}

/** Normaliza o texto digitado antes de salvar (sem espaços nas pontas, no máximo 500 caracteres). */
export function cleanSupportContact(text: string): string {
  return text.trim().slice(0, SUPPORT_CONTACT_MAX);
}
