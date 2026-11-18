/**
 * Quais filtros do topo cada tela usa (SPEC: Filial e Período só onde a tela lê o filtro).
 * Quando uma tela nova passar a ler `search.unit` ou `search.period`, acrescente o prefixo aqui.
 * A Empresa aparece em todas as telas (é o contexto), e só vira seletor para quem tem mais de uma.
 */
export interface TopbarFilters { unit: boolean; period: boolean }

const UNIT_SCREENS: readonly string[] = [
  "/", "/indicadores", "/checklists", "/veiculos", "/nao-conformidades", "/alertas",
  "/modulos/gestao-diaria", "/modulos/aquisicoes", "/modulos/almoxarifado", "/modulos/servicos",
  "/modulos/visao-historica", "/modulos/dados-operacao",
];
const PERIOD_SCREENS: readonly string[] = ["/indicadores", "/checklists", "/nao-conformidades"];

function matches(pathname: string, prefix: string): boolean {
  return prefix === "/" ? pathname === "/" : pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function filtersForPath(pathname: string): TopbarFilters {
  return {
    unit: UNIT_SCREENS.some((prefix) => matches(pathname, prefix)),
    period: PERIOD_SCREENS.some((prefix) => matches(pathname, prefix)),
  };
}
