/**
 * Mapa único: chave da Central de controle → itens de menu e rotas do site.
 * Regra: o item/rota some quando TODAS as chaves listadas estão desligadas
 * (ex.: a tela de IA só some com consulta e inspeção visual desligadas).
 * Chaves sem tela própria (saídas, automações, aplicativo, "IA abre NC") agem
 * em botões ou no servidor e não entram aqui.
 */
export interface AccessRoute {
  /** Prefixo do caminho (vale para o caminho e para as subrotas). */
  path: string;
  /** Chaves que mantêm a tela disponível (basta uma ligada). */
  keys: readonly string[];
  /** Nome da tela, usado na página de "módulo desligado". */
  label: string;
}

/** Telas de núcleo dentro de /modulos/*: não têm chave e não podem ser desligadas (usam só rotas de núcleo ou compartilhadas). */
export const CORE_MODULE_PATHS: readonly string[] = ["/modulos/dados-operacao", "/modulos/visao-historica"];

export const ACCESS_ROUTES: readonly AccessRoute[] = [
  { path: "/indicadores", keys: ["mod.indicadores"], label: "Indicadores" },
  { path: "/alertas", keys: ["mod.alertas"], label: "Alertas" },
  { path: "/modulos/gestao-diaria", keys: ["mod.gestao_diaria"], label: "Gestão diária" },
  { path: "/modulos/servicos", keys: ["mod.servicos"], label: "Serviços" },
  { path: "/modulos/pecas", keys: ["mod.pecas"], label: "Peças" },
  { path: "/modulos/almoxarifado", keys: ["mod.almoxarifado"], label: "Almoxarifado" },
  { path: "/modulos/preventiva", keys: ["mod.preventiva"], label: "Preventiva" },
  { path: "/modulos/aquisicoes", keys: ["mod.aquisicoes"], label: "Aquisição de Peças" },
  { path: "/modulos/portal-distribuidor", keys: ["mod.portal_distribuidor"], label: "Portal Distribuidor" },
  { path: "/modulos/financeiro", keys: ["mod.financeiro"], label: "Financeiro" },
  { path: "/modulos/ia-inspecao", keys: ["ia.consulta", "ia.inspecao_visual"], label: "Assistente de dados" },
  { path: "/modulos/orquestrador", keys: ["mod.orquestrador"], label: "Orquestrador" },
  { path: "/modulos/cadastros-avancados", keys: ["mod.cadastros_avancados"], label: "Condutores e cadastros" },
];

function matches(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/** Entrada do mapa que governa o caminho, se houver (caminho de núcleo devolve undefined). */
export function routeFor(pathname: string): AccessRoute | undefined {
  return ACCESS_ROUTES.find((route) => matches(pathname, route.path));
}

/** Sem projeção ou sem entrada no mapa = disponível. */
export function isPathEnabled(pathname: string, modules: Record<string, boolean> | undefined): boolean {
  const route = routeFor(pathname);
  if (!route || !modules) return true;
  return route.keys.some((key) => modules[key] ?? true);
}

/** Todas as chaves que têm item de menu ou rota. */
export function mappedKeys(): string[] {
  return [...new Set(ACCESS_ROUTES.flatMap((route) => route.keys))];
}
