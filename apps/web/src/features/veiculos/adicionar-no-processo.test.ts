import { describe, expect, it } from "vitest";
import type { Board, BoardStage } from "../../lib/ops/boards-api";
import { OpsHttpError } from "../../lib/ops-api";
import {
  ADD_TO_PROCESS_BUTTON_LABEL,
  ADD_TO_PROCESS_CONFIRM_LABEL,
  ADD_TO_PROCESS_DIALOG_DESCRIPTION,
  ADD_TO_PROCESS_DIALOG_TITLE,
  ADD_TO_PROCESS_ERROR_MESSAGE,
  ADD_TO_PROCESS_FIELD_BOARD_LABEL,
  ADD_TO_PROCESS_FIELD_STAGE_LABEL,
  ADD_TO_PROCESS_REQUIRED_MESSAGE,
  ADD_TO_PROCESS_SKIPPED_MESSAGE,
  ADD_TO_PROCESS_SUCCESS_MESSAGE,
  canAddAssetsToProcess,
  CLEAR_SELECTION_BUTTON_LABEL,
  defaultStageIdForBoard,
  evaluateAddAssetsError,
  evaluateAddAssetsResponse,
  formatSelectedAssetsCount,
  selectableProcessBoards,
  selectProcessBoard,
  stagesForProcessBoard,
  validateAddAssetsToProcess,
} from "./adicionar-no-processo-logic";

const TENANT_A = "00000000-0000-4000-8000-000000000001";
const TENANT_B = "00000000-0000-4000-8000-000000000002";

function makeStage(overrides: Partial<BoardStage> & Pick<BoardStage, "id" | "title" | "position">): BoardStage {
  return {
    step: "open",
    color: "default",
    sla_minutes: null,
    sla_value: null,
    sla_unit: "hours",
    wip_limit: null,
    card_count: 0,
    avg_minutes_in_stage: null,
    overdue_count: 0,
    ...overrides,
  };
}

function makeBoard(overrides: Partial<Board> & Pick<Board, "id" | "name" | "kind">): Board {
  return {
    tenant_id: TENANT_A,
    description: "",
    position: 0,
    columns: [],
    cards: [],
    ...overrides,
  };
}

const sampleBoards: Board[] = [
  makeBoard({
    id: "board-prev",
    name: "Preventiva",
    kind: "preventive",
    position: 0,
    columns: [makeStage({ id: "st-prev-1", title: "Planejada", position: 1 })],
  }),
  makeBoard({
    id: "board-carregamento",
    name: "Carregamento",
    kind: "maintenance",
    position: 2,
    columns: [
      makeStage({ id: "st-car-2", title: "Em doca", position: 2 }),
      makeStage({ id: "st-car-1", title: "Fila de pátio", position: 1 }),
    ],
  }),
  makeBoard({
    id: "board-manut",
    name: "Manutenção corretiva",
    kind: "maintenance",
    position: 1,
    columns: [
      makeStage({ id: "st-man-1", title: "Triagem", position: 1 }),
      makeStage({ id: "st-man-2", title: "Oficina", position: 2 }),
    ],
  }),
];

describe("permissão e barra de seleção na lista de ativos", () => {
  it("libera seleção e Adicionar no processo apenas para administrador e gestor da empresa ativa", () => {
    expect(canAddAssetsToProcess(undefined)).toBe(false);

    expect(
      canAddAssetsToProcess({
        active_tenant: { id: TENANT_A },
        memberships: [{ role: "tenant_admin", scope_type: "tenant", scope_id: TENANT_A, tenant_id: TENANT_A }],
      }),
    ).toBe(true);

    expect(
      canAddAssetsToProcess({
        active_tenant: { id: TENANT_A },
        memberships: [{ role: "partner_admin", scope_type: "partner", scope_id: "p1", tenant_id: null }],
      }),
    ).toBe(true);

    expect(
      canAddAssetsToProcess({
        active_tenant: { id: TENANT_A },
        memberships: [{ role: "manager", scope_type: "unit", scope_id: "unit-1", tenant_id: TENANT_A }],
      }),
    ).toBe(true);

    for (const role of ["inspector", "driver", "viewer"]) {
      expect(
        canAddAssetsToProcess({
          active_tenant: { id: TENANT_A },
          memberships: [{ role, scope_type: "tenant", scope_id: TENANT_A, tenant_id: TENANT_A }],
        }),
      ).toBe(false);
    }

    expect(
      canAddAssetsToProcess({
        active_tenant: { id: TENANT_A },
        memberships: [{ role: "manager", scope_type: "tenant", scope_id: TENANT_B, tenant_id: TENANT_B }],
      }),
    ).toBe(false);
  });

  it("formata a contagem '{n} selecionados' e mantém os rótulos exigidos", () => {
    expect(formatSelectedAssetsCount(1)).toBe("1 selecionados");
    expect(formatSelectedAssetsCount(3)).toBe("3 selecionados");
    expect(CLEAR_SELECTION_BUTTON_LABEL).toBe("Limpar seleção");
    expect(ADD_TO_PROCESS_BUTTON_LABEL).toBe("Adicionar no processo");
    expect(ADD_TO_PROCESS_DIALOG_TITLE).toBe("Adicionar a um processo");
    expect(ADD_TO_PROCESS_DIALOG_DESCRIPTION).toBe("Escolha o processo");
    expect(ADD_TO_PROCESS_FIELD_BOARD_LABEL).toBe("Processo");
    expect(ADD_TO_PROCESS_FIELD_STAGE_LABEL).toBe("Etapa");
    expect(ADD_TO_PROCESS_CONFIRM_LABEL).toBe("Confirmar");
  });
});

describe("seleção de processo (quadros sem preventiva) e primeira etapa marcada", () => {
  it("exclui o quadro da preventiva e ordena os demais quadros por posição", () => {
    const available = selectableProcessBoards(sampleBoards);
    expect(available.map((b) => b.id)).toEqual(["board-manut", "board-carregamento"]);
    expect(available.some((b) => b.kind === "preventive")).toBe(false);
  });

  it("ordena as etapas do quadro escolhido por posição e já marca a primeira etapa", () => {
    const stages = stagesForProcessBoard(sampleBoards, "board-carregamento");
    expect(stages.map((s) => s.id)).toEqual(["st-car-1", "st-car-2"]);
    expect(defaultStageIdForBoard(sampleBoards, "board-carregamento")).toBe("st-car-1");

    const picked = selectProcessBoard(sampleBoards, "board-carregamento");
    expect(picked).toEqual({
      boardId: "board-carregamento",
      stageId: "st-car-1",
    });

    // Quadro da preventiva não retorna etapas
    expect(stagesForProcessBoard(sampleBoards, "board-prev")).toEqual([]);
    expect(selectProcessBoard(sampleBoards, "board-prev")).toEqual({
      boardId: "",
      stageId: "",
    });
  });
});

describe("validação e resultado do lote ao adicionar ativos no processo", () => {
  it("recusa campos vazios com 'Você precisa preencher os campos obrigatórios'", () => {
    expect(
      validateAddAssetsToProcess({
        boardId: "",
        stageId: "",
        vehicleIds: ["v1"],
        boards: sampleBoards,
      }),
    ).toEqual({
      ok: false,
      message: ADD_TO_PROCESS_REQUIRED_MESSAGE,
    });

    expect(
      validateAddAssetsToProcess({
        boardId: "board-manut",
        stageId: "",
        vehicleIds: ["v1"],
        boards: sampleBoards,
      }),
    ).toEqual({
      ok: false,
      message: ADD_TO_PROCESS_REQUIRED_MESSAGE,
    });

    expect(
      validateAddAssetsToProcess({
        boardId: "board-manut",
        stageId: "st-man-1",
        vehicleIds: [],
        boards: sampleBoards,
      }),
    ).toEqual({
      ok: false,
      message: ADD_TO_PROCESS_REQUIRED_MESSAGE,
    });

    const valid = validateAddAssetsToProcess({
      boardId: "board-manut",
      stageId: "st-man-1",
      vehicleIds: ["v1", "v2", "v1"],
      boards: sampleBoards,
    });
    expect(valid).toEqual({
      ok: true,
      boardId: "board-manut",
      stageId: "st-man-1",
      vehicleIds: ["v1", "v2"],
    });
  });

  it("quando todos entram, retorna 'Ativos adicionados ao processo', limpa a seleção e fecha o diálogo", () => {
    const outcome = evaluateAddAssetsResponse({
      added: 3,
      skipped: [],
    });

    expect(outcome).toEqual({
      kind: "all_added",
      message: ADD_TO_PROCESS_SUCCESS_MESSAGE,
      added: 3,
      skipped: [],
      clearSelection: true,
      closeDialog: true,
    });
    expect(outcome.message).toBe("Ativos adicionados ao processo");
  });

  it("quando algum ativo fica de fora, retorna 'Um ou mais ativo já foi adicionado no processo.' e preserva a lista placa + motivo no diálogo", () => {
    const outcome = evaluateAddAssetsResponse({
      added: 1,
      skipped: [
        {
          vehicle_id: "v2",
          plate: "ABC1D23",
          reason: "Este ativo já está neste processo.",
        },
        {
          vehicle_id: "v3",
          plate: "XYZ9K88",
          reason: "Ativo inativo não entra no processo.",
        },
      ],
    });

    expect(outcome).toEqual({
      kind: "some_skipped",
      message: ADD_TO_PROCESS_SKIPPED_MESSAGE,
      added: 1,
      skipped: [
        {
          vehicle_id: "v2",
          plate: "ABC1D23",
          reason: "Este ativo já está neste processo.",
        },
        {
          vehicle_id: "v3",
          plate: "XYZ9K88",
          reason: "Ativo inativo não entra no processo.",
        },
      ],
      clearSelection: false,
      closeDialog: false,
    });
    expect(outcome.message).toBe("Um ou mais ativo já foi adicionado no processo.");
  });

  it("quando a rota falha, retorna 'Não foi possível adicionar este ativo no processo. Tente novamente ou entre em contato com o suporte.'", () => {
    const outcome = evaluateAddAssetsError(new OpsHttpError("ops: erro interno", 500));

    expect(outcome).toEqual({
      kind: "error",
      message: ADD_TO_PROCESS_ERROR_MESSAGE,
      added: 0,
      skipped: [],
      clearSelection: false,
      closeDialog: false,
    });
    expect(outcome.message).toBe(
      "Não foi possível adicionar este ativo no processo. Tente novamente ou entre em contato com o suporte.",
    );
  });
});
