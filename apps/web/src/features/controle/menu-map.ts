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

export const ACCESS_ROUTES: readonly AccessRoute[] = [
  { path: "/indicadores", keys: ["mod.indicadores"], label: "BI & Indicadores" },
  { path: "/alertas", keys: ["mod.alertas"], label: "Alertas" },
  { path: "/modulos/gestao-diaria", keys: ["mod.gestao_diaria"], label: "Gestão diária" },
  { path: "/modulos/servicos", keys: ["mod.servicos"], label: "Serviços e OS" },
  { path: "/modulos/pecas", keys: ["mod.pecas"], label: "Peças" },
  { path: "/modulos/almoxarifado", keys: ["mod.almoxarifado"], label: "Almoxarifado" },
  { path: "/modulos/preventiva", keys: ["mod.preventiva"], label: "Preventiva" },
  { path: "/modulos/aquisicoes", keys: ["mod.aquisicoes"], label: "Aquisições" },
  { path: "/modulos/portal-distribuidor", keys: ["mod.portal_distribuidor"], label: "Portal do distribuidor" },
  { path: "/modulos/financeiro", keys: ["mod.financeiro"], label: "Financeiro" },
  { path: "/modulos/ia-inspecao", keys: ["ia.consulta", "ia.inspecao_visual"], label: "IA de inspeção" },
  { path: "/modulos/orquestrador", keys: ["mod.orquestrador"], label: "Orquestrador" },
  { path: "/modulos/dados-operacao", keys: ["mod.dados_operacao"], label: "Dados da operação" },
  { path: "/modulos/visao-historica", keys: ["mod.visao_historica"], label: "Visão histórica" },
  { path: "/modulos/cadastros-avancados", keys: ["mod.cadastros_avancados"], label: "Condutores & Comunicação" },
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
