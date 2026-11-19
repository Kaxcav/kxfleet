import { describe, expect, it } from "vitest";
import {
  countActiveRowFilters,
  decideGridAdvance,
  gridFooterRangeLabel,
  gridPageIndicator,
  isColumnExportable,
  isColumnFilterable,
  isColumnGroupable,
  isColumnSortable,
  loadedRowsScopeNotice,
  nextPageButtonTitle,
  prevPageButtonTitle,
} from "./enterprise-grid-logic";

describe("capacidades de coluna (DEF-TBL-001)", () => {
  it("mantém colunas normais ordenáveis, filtráveis, agrupáveis e exportáveis por padrão", () => {
    const col = { key: "plate" };
    expect(isColumnSortable(col)).toBe(true);
    expect(isColumnFilterable(col)).toBe(true);
    expect(isColumnGroupable(col)).toBe(true);
    expect(isColumnExportable(col)).toBe(true);
  });

  it("desliga ordenar, filtrar, agrupar e exportar automaticamente na coluna actions", () => {
    const actionsCol = { key: "actions" };
    expect(isColumnSortable(actionsCol)).toBe(false);
    expect(isColumnFilterable(actionsCol)).toBe(false);
    expect(isColumnGroupable(actionsCol)).toBe(false);
    expect(isColumnExportable(actionsCol)).toBe(false);
  });

  it("respeita colunas marcadas sem ordenar/filtrar como a coluna Selecionar de Não conformidades", () => {
    const selectCol = {
      key: "select",
      exportable: false,
      sortable: false,
      filterable: false,
      groupable: false,
    };
    expect(isColumnSortable(selectCol)).toBe(false);
    expect(isColumnFilterable(selectCol)).toBe(false);
    expect(isColumnGroupable(selectCol)).toBe(false);
    expect(isColumnExportable(selectCol)).toBe(false);

    // Mesmo sem passar `groupable`, coluna não ordenável ou não filtrável já sai de "Agrupar por"
    expect(isColumnGroupable({ key: "select", sortable: false, filterable: false })).toBe(false);
  });

  it("mantém colunas protegidas fora de ordenação, filtro de valores e agrupamento", () => {
    const confidentialCol = { key: "cpf", confidential: true };
    expect(isColumnSortable(confidentialCol)).toBe(false);
    expect(isColumnFilterable(confidentialCol)).toBe(false);
    expect(isColumnGroupable(confidentialCol)).toBe(false);
  });
});

describe("decisão de buscar mais ao avançar e rodapé (DEF-PAG-001/002/003)", () => {
  it("navega só localmente quando não há mais registros no servidor", () => {
    expect(
      decideGridAdvance({
        currentPage: 1,
        pageSize: 20,
        filteredCount: 40,
        hasMore: false,
        canLoadMore: false,
      }),
    ).toEqual({ canAdvance: true, shouldLoadMore: false, targetPage: 2 });

    expect(
      decideGridAdvance({
        currentPage: 2,
        pageSize: 20,
        filteredCount: 40,
        hasMore: false,
        canLoadMore: false,
      }),
    ).toEqual({ canAdvance: false, shouldLoadMore: false, targetPage: 2 });
  });

  it("na última página completa carregada mantém Próxima página ligada, busca mais e avança para as linhas novas", () => {
    // Caso de Não conformidades (100 carregados, páginas de 20: página 5 é a última carregada)
    expect(
      decideGridAdvance({
        currentPage: 4,
        pageSize: 20,
        filteredCount: 100,
        hasMore: true,
        canLoadMore: true,
      }),
    ).toEqual({ canAdvance: true, shouldLoadMore: false, targetPage: 5 });

    expect(
      decideGridAdvance({
        currentPage: 5,
        pageSize: 20,
        filteredCount: 100,
        hasMore: true,
        canLoadMore: true,
      }),
    ).toEqual({ canAdvance: true, shouldLoadMore: true, targetPage: 6 });
  });

  it("completa página parcial ao avançar (ex.: 30 ativos com página de 20) sem pular linhas", () => {
    // Da página 1 (1-20) para a 2 (que só tem 21-30): avança para a 2 e já busca 31-60
    expect(
      decideGridAdvance({
        currentPage: 1,
        pageSize: 20,
        filteredCount: 30,
        hasMore: true,
        canLoadMore: true,
      }),
    ).toEqual({ canAdvance: true, shouldLoadMore: true, targetPage: 2 });

    // Caso já esteja na página 2 parcial (21-30) e clique em Próxima página, completa a página 2 (21-40)
    expect(
      decideGridAdvance({
        currentPage: 2,
        pageSize: 20,
        filteredCount: 30,
        hasMore: true,
        canLoadMore: true,
      }),
    ).toEqual({ canAdvance: true, shouldLoadMore: true, targetPage: 2 });

    // Enquanto carrega, bloqueia novos cliques
    expect(
      decideGridAdvance({
        currentPage: 2,
        pageSize: 20,
        filteredCount: 30,
        hasMore: true,
        loadingMore: true,
        canLoadMore: true,
      }),
    ).toEqual({ canAdvance: false, shouldLoadMore: false, targetPage: 2 });
  });

  it("formata o rodapé com 'mais de' e indicador de página coerente quando há mais no servidor", () => {
    expect(
      gridFooterRangeLabel({
        currentPage: 1,
        pageSize: 20,
        filteredCount: 30,
        hasMore: true,
        hasRowFilter: false,
      }),
    ).toBe("Exibindo 1 - 20 de mais de 30");

    expect(
      gridFooterRangeLabel({
        currentPage: 1,
        pageSize: 20,
        filteredCount: 5,
        hasMore: true,
        hasRowFilter: true,
      }),
    ).toBe("Exibindo 1 - 5 de 5");

    expect(gridPageIndicator({ currentPage: 2, pageSize: 20, filteredCount: 30, hasMore: true })).toBe("Página 2");
    expect(gridPageIndicator({ currentPage: 2, pageSize: 20, filteredCount: 30, hasMore: false })).toBe("2 de 2");
  });

  it("exibe aviso discreto somente quando há mais no servidor e pesquisa/filtro/agrupamento/ordenação ativos", () => {
    const idleState = {
      globalSearch: "",
      columnSearchText: {},
      columnExcludedValues: {},
      groupByKey: "none",
      sortRulesCount: 0,
    };
    expect(countActiveRowFilters(idleState)).toBe(0);
    expect(loadedRowsScopeNotice({ hasMore: true, loadedCount: 30, state: idleState })).toBeNull();
    expect(
      loadedRowsScopeNotice({
        hasMore: false,
        loadedCount: 30,
        state: { ...idleState, globalSearch: "ABC" },
      }),
    ).toBeNull();

    expect(
      loadedRowsScopeNotice({
        hasMore: true,
        loadedCount: 30,
        state: { ...idleState, globalSearch: "ABC" },
      }),
    ).toBe("Pesquisa, filtro e agrupamento valem só para os 30 registros já carregados.");

    expect(
      loadedRowsScopeNotice({
        hasMore: true,
        loadedCount: 50,
        state: { ...idleState, groupByKey: "status" },
      }),
    ).toBe("Pesquisa, filtro e agrupamento valem só para os 50 registros já carregados.");
  });

  it("explica nos títulos dos botões de paginação quando estão desabilitados ou quando carregam mais", () => {
    expect(prevPageButtonTitle(1)).toBe("Você já está na primeira página");
    expect(prevPageButtonTitle(2)).toBe("Página anterior");
    expect(nextPageButtonTitle({ canAdvance: false, shouldLoadMore: false })).toBe("Você já está na última página");
    expect(nextPageButtonTitle({ canAdvance: false, shouldLoadMore: false, loadingMore: true })).toBe(
      "Carregando mais registros…",
    );
    expect(nextPageButtonTitle({ canAdvance: true, shouldLoadMore: true })).toBe(
      "Próxima página (carrega mais registros)",
    );
    expect(nextPageButtonTitle({ canAdvance: true, shouldLoadMore: false })).toBe("Próxima página");
  });
});
