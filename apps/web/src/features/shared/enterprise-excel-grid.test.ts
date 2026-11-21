import { describe, expect, it } from "vitest";
import {
  type EnterpriseExcelGridColumn,
  GRID_HEADER_SELECT_LABEL,
  resolveGridSelectionState,
  resolveRowSelectionLabel,
  toggleGridPageSelection,
  toggleGridRowSelection,
  toSelectedIdSet,
} from "./enterprise-excel-grid";

interface SampleAssetRow {
  id: string;
  plate: string;
  model: string;
  secretDoc?: string;
}

const sampleColumns: EnterpriseExcelGridColumn<SampleAssetRow>[] = [
  { key: "plate", label: "ID (Ex. Placa)", getValue: (row) => row.plate },
  { key: "model", label: "Modelo", getValue: (row) => row.model },
];

describe("seleção na tabela comum (EnterpriseExcelGrid)", () => {
  it("permanece desligada por padrão sem adicionar coluna nem marcar linhas", () => {
    const stateDefault = resolveGridSelectionState({
      pageRowIds: ["v1", "v2", "v3"],
      selectedIds: ["v1", "v2"],
    });
    expect(stateDefault.enabled).toBe(false);
    expect(stateDefault.extraColumnsCount).toBe(0);
    expect(stateDefault.selectedCount).toBe(0);
    expect(stateDefault.pageSelectedCount).toBe(0);
    expect(stateDefault.allPageSelected).toBe(false);
    expect(stateDefault.somePageSelected).toBe(false);
    expect(stateDefault.headerChecked).toBe(false);

    const stateExplicitFalse = resolveGridSelectionState({
      selectable: false,
      pageRowIds: ["v1", "v2"],
      selectedIds: new Set(["v1", "v2"]),
    });
    expect(stateExplicitFalse.enabled).toBe(false);
    expect(stateExplicitFalse.extraColumnsCount).toBe(0);

    // Quando desligada, cliques de linha ou de cabeçalho não produzem seleção
    expect(
      toggleGridRowSelection({
        selectable: false,
        selectedIds: ["v1"],
        rowId: "v2",
      }).size,
    ).toBe(0);

    expect(
      toggleGridPageSelection({
        selectable: false,
        selectedIds: ["v1"],
        pageRowIds: ["v1", "v2"],
      }).size,
    ).toBe(0);
  });

  it("quando ligada, calcula o estado do cabeçalho da página visível (desmarcado, parcial e todos marcados)", () => {
    const noneSelected = resolveGridSelectionState({
      selectable: true,
      pageRowIds: ["v1", "v2", "v3"],
      selectedIds: [],
    });
    expect(noneSelected.enabled).toBe(true);
    expect(noneSelected.extraColumnsCount).toBe(1);
    expect(noneSelected.selectedCount).toBe(0);
    expect(noneSelected.pageSelectedCount).toBe(0);
    expect(noneSelected.allPageSelected).toBe(false);
    expect(noneSelected.somePageSelected).toBe(false);
    expect(noneSelected.headerChecked).toBe(false);

    const partialSelected = resolveGridSelectionState({
      selectable: true,
      pageRowIds: ["v1", "v2", "v3"],
      selectedIds: ["v2", "other-page-id"],
    });
    expect(partialSelected.selectedCount).toBe(2);
    expect(partialSelected.pageSelectedCount).toBe(1);
    expect(partialSelected.allPageSelected).toBe(false);
    expect(partialSelected.somePageSelected).toBe(true);
    expect(partialSelected.headerChecked).toBe("indeterminate");

    const allPageSelected = resolveGridSelectionState({
      selectable: true,
      pageRowIds: ["v1", "v2"],
      selectedIds: new Set(["v1", "v2", "other-page-id"]),
    });
    expect(allPageSelected.selectedCount).toBe(3);
    expect(allPageSelected.pageSelectedCount).toBe(2);
    expect(allPageSelected.allPageSelected).toBe(true);
    expect(allPageSelected.somePageSelected).toBe(false);
    expect(allPageSelected.headerChecked).toBe(true);

    // Página vazia não marca o cabeçalho
    const emptyPage = resolveGridSelectionState({
      selectable: true,
      pageRowIds: [],
      selectedIds: ["v1"],
    });
    expect(emptyPage.allPageSelected).toBe(false);
    expect(emptyPage.somePageSelected).toBe(false);
    expect(emptyPage.headerChecked).toBe(false);
  });

  it("marca e desmarca linha individual preservando as demais linhas selecionadas", () => {
    const first = toggleGridRowSelection({
      selectable: true,
      selectedIds: new Set<string>(),
      rowId: "v1",
    });
    expect(Array.from(first)).toEqual(["v1"]);

    const second = toggleGridRowSelection({
      selectable: true,
      selectedIds: first,
      rowId: "v2",
    });
    expect(Array.from(second)).toEqual(["v1", "v2"]);

    const removedFirst = toggleGridRowSelection({
      selectable: true,
      selectedIds: second,
      rowId: "v1",
    });
    expect(Array.from(removedFirst)).toEqual(["v2"]);
  });

  it("marca e desmarca apenas a página visível no cabeçalho sem perder seleções de outras páginas", () => {
    const page1Ids = ["v1", "v2"];
    const page2Ids = ["v3", "v4"];

    // Marca toda a página 1
    const afterPage1 = toggleGridPageSelection({
      selectable: true,
      selectedIds: [],
      pageRowIds: page1Ids,
    });
    expect(Array.from(afterPage1)).toEqual(["v1", "v2"]);

    // Na página 2, com apenas v3 marcado, clicar no cabeçalho completa a página 2 e mantém a página 1
    const withPartialPage2 = toSelectedIdSet(["v1", "v2", "v3"]);
    const afterSelectAllPage2 = toggleGridPageSelection({
      selectable: true,
      selectedIds: withPartialPage2,
      pageRowIds: page2Ids,
    });
    expect(Array.from(afterSelectAllPage2)).toEqual(["v1", "v2", "v3", "v4"]);

    // Clicar novamente no cabeçalho da página 2 desmarca só a página 2 e preserva a página 1
    const afterUnselectPage2 = toggleGridPageSelection({
      selectable: true,
      selectedIds: afterSelectAllPage2,
      pageRowIds: page2Ids,
    });
    expect(Array.from(afterUnselectPage2)).toEqual(["v1", "v2"]);
  });

  it("gera rótulo acessível para a caixa da linha e para o cabeçalho da página visível", () => {
    expect(GRID_HEADER_SELECT_LABEL).toBe("Selecionar todos da página visível");

    const row: SampleAssetRow = { id: "v1", plate: "ABC1D23", model: "Volvo FH" };

    expect(
      resolveRowSelectionLabel({
        row,
        rowIndex: 0,
        rowId: row.id,
        columns: sampleColumns,
        getRowSelectionLabel: (item) => `Selecionar ativo ${item.plate}`,
      }),
    ).toBe("Selecionar ativo ABC1D23");

    expect(
      resolveRowSelectionLabel({
        row,
        rowIndex: 0,
        rowId: row.id,
        columns: sampleColumns,
      }),
    ).toBe("Selecionar ABC1D23");

    expect(
      resolveRowSelectionLabel({
        row: { id: "v99", plate: "", model: "" },
        rowIndex: 4,
        rowId: "v99",
        columns: sampleColumns,
      }),
    ).toBe("Selecionar linha v99");
  });
});
