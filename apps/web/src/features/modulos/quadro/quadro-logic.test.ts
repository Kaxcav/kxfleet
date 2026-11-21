import { describe, expect, it } from "vitest";
import {
  ADD_CARD_EMPTY_MESSAGE, ADD_CARD_SUCCESS_MESSAGE, addCardStageHelpText, ALL, ASSET_NEEDS_DETAIL_BADGE, ASSET_PANEL_HINT,
  BATCH_MOVE_REQUIRED_MESSAGE, BATCH_MOVE_SUCCESS_MESSAGE, batchMoveFailureHeading, batchRemoveDisabledReason,
  boardDeleteDisabledReason, boardMoveDisabled, boardOptionLabel, boardQueryString, boardTotalCards, buildMentionIds,
  canAddCardToBoard, cardCode, cardIsAsset, cardIsMovable, COLOR_PALETTE, deadlineRuleText, DEFAULT_FILTERS,
  DETAIL_OS_SUCCESS_MESSAGE, doneToggleLabel, dueBadge, filterMembers, filterSelectedCards, findMentionQuery, formatSpan,
  hasActiveFilters, insertMention, isHexColor, isoToLocalInput, LIST_COLUMNS, localInputToIso, minutesToSla,
  movableProcessBoards, moveNeedsConfirmation, parseHiddenColumns, parseRefreshPreference, parseWipLimit, quadroPermissions,
  REFRESH_OPTIONS, refreshIntervalMs, refreshText, REMOVE_PROCESS_DISABLED_REASON, REMOVE_PROCESS_SUCCESS_MESSAGE,
  REMOVE_PROCESS_TITLE, removeBatchConfirmText, removeFromProcessConfirmText, SELECT_ALL_ARIA_LABEL, selectActiveBoard,
  selectionCountText, selectRowAriaLabel, serializeRefreshPreference, slaBadge, slaPatch, slaToMinutes, sortBoards,
  stageCountLabel, stageMoveDisabled, stagesForProcessBoard, stageSlaField, stageTimeLabel, summarizeBatchMove, taskProgress,
  toggleCardSelection, toggleListColumn, toggleSelectAllCards, updatedAtText, validateBatchMoveInput, visibleListColumns,
  visibleTasks,
} from "./quadro-logic";

/** Item da lista de teste; falha se não existir (evita a asserção "!"). */
function boardAt<T>(list: readonly T[], index: number): T {
  const item = list[index];
  if (item === undefined) throw new Error(`lista de teste sem o item ${index}`);
  return item;
}


describe("meta: minutos e unidade", () => {
  it("converte valor e unidade em minutos", () => {
    expect(slaToMinutes("2", "hours")).toBe(120);
    expect(slaToMinutes("1,5", "hours")).toBe(90);
    expect(slaToMinutes("3", "days")).toBe(4320);
    expect(slaToMinutes("45", "minutes")).toBe(45);
    expect(slaToMinutes("", "days")).toBeNull();
    expect(slaToMinutes("0", "hours")).toBeUndefined();
    expect(slaToMinutes("abc", "hours")).toBeUndefined();
    expect(slaToMinutes("0,1", "minutes")).toBeUndefined();
  });
  it("escolhe a maior unidade exata na volta", () => {
    expect(minutesToSla(1440)).toEqual({ value: "1", unit: "days" });
    expect(minutesToSla(120)).toEqual({ value: "2", unit: "hours" });
    expect(minutesToSla(90)).toEqual({ value: "90", unit: "minutes" });
    expect(minutesToSla(null)).toEqual({ value: "", unit: "hours" });
  });
  it("prefere o valor e a unidade que o servidor guardou", () => {
    expect(stageSlaField({ sla_value: 3, sla_unit: "days", sla_minutes: 4320 })).toEqual({ value: "3", unit: "days" });
    expect(stageSlaField({ sla_value: null, sla_unit: "hours", sla_minutes: 150 })).toEqual({ value: "150", unit: "minutes" });
  });
  it("monta o corpo do PATCH da meta", () => {
    expect(slaPatch("2", "hours")).toEqual({ sla_value: 2, sla_unit: "hours" });
    expect(slaPatch("", "days")).toEqual({ sla_value: null, sla_unit: "days" });
    expect(slaPatch("-1", "days")).toBeUndefined();
  });
  it("lê o limite de vagas", () => {
    expect(parseWipLimit("")).toBeNull();
    expect(parseWipLimit("8")).toBe(8);
    expect(parseWipLimit("0")).toBeUndefined();
    expect(parseWipLimit("2,5")).toBeUndefined();
  });
});

describe("formatação de tempo", () => {
  it("escreve dias, horas e minutos", () => {
    expect(formatSpan(0)).toBe("0 min");
    expect(formatSpan(45)).toBe("45 min");
    expect(formatSpan(120)).toBe("2 h");
    expect(formatSpan(1510)).toBe("1 d 1 h 10 min");
    expect(formatSpan(1440)).toBe("1 d");
    expect(formatSpan(-5)).toBe("0 min");
    expect(formatSpan(null)).toBe("0 min");
  });
  it("monta o texto Meta / Atual do cabeçalho", () => {
    expect(stageTimeLabel({ sla_minutes: 120, avg_minutes_in_stage: 65 })).toBe("Meta: 2 h / Atual: 1 h 5 min");
    expect(stageTimeLabel({ sla_minutes: 120, avg_minutes_in_stage: null })).toBe("Meta: 2 h / Atual: --");
    expect(stageTimeLabel({ sla_minutes: null, avg_minutes_in_stage: 30 })).toBe("Atual: 30 min");
    expect(stageTimeLabel({ sla_minutes: null, avg_minutes_in_stage: null })).toBeUndefined();
  });
  it("mostra a contagem com vagas só quando há limite", () => {
    expect(stageCountLabel(3, 10)).toBe("3 de 10");
    expect(stageCountLabel(3, null)).toBe("3");
  });
});

describe("selos de prazo", () => {
  it("data de entrega", () => {
    expect(dueBadge("none", null)).toBeUndefined();
    expect(dueBadge("done", null)).toEqual({ label: "Concluída", tone: "ok" });
    expect(dueBadge("on_time", 600)).toEqual({ label: "No prazo", detail: "Restam 10 h", tone: "ok" });
    expect(dueBadge("near", 90)).toEqual({ label: "Perto do limite", detail: "Restam 1 h 30 min", tone: "warn" });
    expect(dueBadge("late", -1500)).toEqual({ label: "Atraso", detail: "há 1 d 1 h", tone: "fail" });
    expect(dueBadge("on_time", null)?.detail).toBeUndefined();
  });
  it("meta da etapa", () => {
    expect(slaBadge("none", null)).toBeUndefined();
    expect(slaBadge("near", 120)).toEqual({ label: "Perto do limite", detail: "Meta: 2 h", tone: "warn" });
    expect(slaBadge("late", null)).toEqual({ label: "Atraso", detail: undefined, tone: "fail" });
    expect(slaBadge("on_time", 60)?.tone).toBe("ok");
  });
  it("explica a regra com os percentuais do servidor", () => {
    const text = deadlineRuleText({ sla_near_percent: 80, due_near_percent: 20 });
    expect(text).toContain("80%");
    expect(text).toContain("20%");
  });
});

describe("tarefas", () => {
  const tasks = [{ done: true }, { done: false }, { done: true }, { done: false }];
  it("calcula o progresso", () => {
    expect(taskProgress(tasks)).toEqual({ done: 2, total: 4, percent: 50 });
    expect(taskProgress([])).toEqual({ done: 0, total: 0, percent: 0 });
  });
  it("esconde e mostra as concluídas", () => {
    expect(visibleTasks(tasks, true)).toHaveLength(2);
    expect(visibleTasks(tasks, false)).toHaveLength(4);
    expect(doneToggleLabel(false, 2)).toBe("Esconder concluidas");
    expect(doneToggleLabel(true, 2)).toBe("Mostrar concluidas (2)");
  });
});

describe("menção", () => {
  const members = [{ id: "1", name: "Ana Souza" }, { id: "2", name: "José Álvaro" }, { id: "3", name: "Ana Maria" }];
  it("acha o @trecho no cursor", () => {
    expect(findMentionQuery("oi @an", 6)).toEqual({ start: 3, query: "an" });
    expect(findMentionQuery("@", 1)).toEqual({ start: 0, query: "" });
    expect(findMentionQuery("oi @ana e", 9)).toBeNull();
    expect(findMentionQuery("mail@dominio", 12)).toBeNull();
    expect(findMentionQuery("sem arroba", 4)).toBeNull();
    expect(findMentionQuery("oi @an", 3)).toBeNull();
  });
  it("filtra membros sem acento e sem caixa", () => {
    expect(filterMembers(members, "ana").map((m) => m.id)).toEqual(["1", "3"]);
    expect(filterMembers(members, "jose").map((m) => m.id)).toEqual(["2"]);
    expect(filterMembers(members, "").length).toBe(3);
    expect(filterMembers(members, "zzz")).toEqual([]);
    expect(filterMembers(members, "", 2)).toHaveLength(2);
  });
  it("insere a menção no lugar do trecho", () => {
    const query = findMentionQuery("oi @an", 6);
    expect(query).not.toBeNull();
    if (!query) return;
    const result = insertMention("oi @an", query, 6, { id: "1", name: "Ana Souza" });
    expect(result).toEqual({ text: "oi @Ana Souza ", cursor: 14 });
  });
  it("manda só os ids de quem ainda aparece no texto", () => {
    const picked = [{ id: "1", name: "Ana Souza" }, { id: "2", name: "José Álvaro" }, { id: "1", name: "Ana Souza" }];
    expect(buildMentionIds("Oi @Ana Souza, veja isso", picked)).toEqual(["1"]);
    expect(buildMentionIds("Sem ninguém", picked)).toEqual([]);
    expect(buildMentionIds("@José Álvaro e @Ana Souza", picked)).toEqual(["1", "2"]);
    expect(buildMentionIds("@Ana Souzamaria", picked)).toEqual([]);
  });
});

describe("filtros viram query string", () => {
  it("sem filtro, nada", () => {
    expect(boardQueryString(DEFAULT_FILTERS)).toBe("");
    expect(hasActiveFilters(DEFAULT_FILTERS)).toBe(false);
  });
  it("monta cada parâmetro do contrato", () => {
    const query = boardQueryString({
      ...DEFAULT_FILTERS, stage: "s1", order: "due_date", deadline: "late", sla: "near", label: "l1", responsible: "u1", executor: "u2",
      unit: "f1", criticality: "urgent", kind: "corrective",
    });
    expect(query).toBe("?stage=s1&order=due_date&due=late&sla=near&label_id=l1&responsible_id=u1&executor_id=u2&unit_id=f1&criticality=urgent&kind=corrective");
  });
  it("prazos e etiquetas especiais", () => {
    expect(boardQueryString({ ...DEFAULT_FILTERS, deadline: "none" })).toBe("?due=none");
    expect(boardQueryString({ ...DEFAULT_FILTERS, deadline: "tasks_overdue" })).toBe("?tasks_overdue=1");
    expect(boardQueryString({ ...DEFAULT_FILTERS, label: "none" })).toBe("?no_labels=1");
  });
  it("a filial do topo vale quando a barra não escolheu outra", () => {
    expect(boardQueryString(DEFAULT_FILTERS, "top")).toBe("?unit_id=top");
    expect(boardQueryString({ ...DEFAULT_FILTERS, unit: "bar" }, "top")).toBe("?unit_id=bar");
    expect(boardQueryString({ ...DEFAULT_FILTERS, unit: ALL })).toBe("");
  });
  it("sabe quando há filtro ativo", () => {
    expect(hasActiveFilters({ ...DEFAULT_FILTERS, kind: "preventive" })).toBe(true);
  });
});

describe("etapas e cartões", () => {
  it("O.S. não cancelada e cartão de ativo se movem para quem opera", () => {
    expect(cardIsAsset({ id: "asset:1" })).toBe(true);
    expect(cardIsAsset({ id: "x", kind: "asset" })).toBe(true);
    expect(cardIsAsset({ id: "os:1", kind: "corrective" })).toBe(false);
    expect(cardIsAsset({ id: "nc:1" })).toBe(false);

    expect(cardIsMovable({ id: "os:1", cancelled: false }, true)).toBe(true);
    expect(cardIsMovable({ id: "os:1", cancelled: false }, false)).toBe(false);
    expect(cardIsMovable({ id: "os:1", cancelled: true }, true)).toBe(false);
    expect(cardIsMovable({ id: "asset:1", cancelled: false }, true)).toBe(true);
    expect(cardIsMovable({ id: "asset:1", cancelled: false }, false)).toBe(false);
    expect(cardIsMovable({ id: "nc:1", cancelled: false }, true)).toBe(false);
  });
  it("etapa concluída pede confirmação", () => {
    expect(moveNeedsConfirmation({ step: "completed" })).toBe(true);
    expect(moveNeedsConfirmation({ step: "in_progress" })).toBe(false);
  });
  it("desabilita mover nas pontas", () => {
    const stages = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect(stageMoveDisabled(stages, "a", "left")).toBe(true);
    expect(stageMoveDisabled(stages, "a", "right")).toBe(false);
    expect(stageMoveDisabled(stages, "c", "right")).toBe(true);
    expect(stageMoveDisabled(stages, "x", "right")).toBe(true);
  });
  it("código do cartão", () => {
    expect(cardCode({ work_order_id: "OS-2026-0001", vehicle_plate: "AAA0A00" })).toBe("OS-2026-0001");
    expect(cardCode({ work_order_id: undefined, vehicle_plate: "AAA0A00" })).toBe("AAA0A00");
  });
});

describe("seletor de quadros e quadro padrão", () => {
  const boards = [
    { id: "b-prev", name: "Preventiva", kind: "preventive" as const, position: 2, columns: [{ card_count: 1 }, { card_count: 2 }] },
    { id: "b-main", name: "Manutenção", kind: "maintenance" as const, position: 1, columns: [{ card_count: 3 }, { card_count: 0 }] },
    { id: "b-proc", name: "Carregamento", kind: "maintenance" as const, position: 3, columns: [{ card_count: 0 }] },
  ];

  it("ordena os quadros pela posição", () => {
    expect(sortBoards(boards).map((b) => b.id)).toEqual(["b-main", "b-prev", "b-proc"]);
  });

  it("escolhe o quadro selecionado ou cai no quadro padrão (Manutenção)", () => {
    expect(selectActiveBoard(boards, "b-prev")?.id).toBe("b-prev");
    expect(selectActiveBoard(boards, "b-proc")?.id).toBe("b-proc");
    expect(selectActiveBoard(boards, null)?.id).toBe("b-main");
    expect(selectActiveBoard(boards, "")?.id).toBe("b-main");
    expect(selectActiveBoard(boards, "inexistente")?.id).toBe("b-main");
    expect(selectActiveBoard([], "b-main")).toBeUndefined();
  });

  it("prefere o primeiro quadro de manutenção mesmo se a preventiva vier na frente", () => {
    const inverted = [
      { id: "b-prev", name: "Preventiva", kind: "preventive" as const, position: 1 },
      { id: "b-main", name: "Manutenção", kind: "maintenance" as const, position: 2 },
    ];
    expect(selectActiveBoard(inverted, undefined)?.id).toBe("b-main");
  });

  it("soma os cartões das etapas e monta o rótulo do seletor", () => {
    expect(boardTotalCards(boardAt(boards, 0))).toBe(3);
    expect(boardTotalCards(boardAt(boards, 2))).toBe(0);
    expect(boardTotalCards({ cards: [{}, {}] })).toBe(2);
    expect(boardOptionLabel(boardAt(boards, 1))).toBe("Manutenção (3)");
    expect(boardOptionLabel(boardAt(boards, 2))).toBe("Carregamento (0)");
  });

  it("desabilita mover quadro nas pontas e bloqueia exclusão de quadro com cartão ou último quadro", () => {
    expect(boardMoveDisabled(boards, "b-main", "left")).toBe(true);
    expect(boardMoveDisabled(boards, "b-main", "right")).toBe(false);
    expect(boardMoveDisabled(boards, "b-proc", "right")).toBe(true);
    expect(boardMoveDisabled(boards, "inexistente", "left")).toBe(true);

    expect(boardDeleteDisabledReason([boardAt(boards, 1)], boardAt(boards, 2))).toContain("último quadro");
    expect(boardDeleteDisabledReason(boards, boardAt(boards, 1))).toContain("tem cartões");
    expect(boardDeleteDisabledReason(boards, boardAt(boards, 2))).toBeUndefined();
  });

  it("permissões: só administrador gerencia quadros e etapas", () => {
    expect(quadroPermissions({ canOperate: true, isAdmin: true })).toEqual({ canOperate: true, canManageStages: true, canManageBoards: true });
    expect(quadroPermissions({ canOperate: true, isAdmin: false })).toEqual({ canOperate: true, canManageStages: false, canManageBoards: false });
    expect(quadroPermissions({ canOperate: false, isAdmin: false })).toEqual({ canOperate: false, canManageStages: false, canManageBoards: false });
  });
});

describe("data de entrega", () => {
  it("ida e volta entre ISO e campo local", () => {
    const iso = "2026-03-10T15:30:00.000Z";
    const local = isoToLocalInput(iso);
    expect(local).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(localInputToIso(local)).toBe(iso);
    expect(isoToLocalInput(undefined)).toBe("");
    expect(localInputToIso("")).toBeNull();
  });
});

describe("cores", () => {
  it("a paleta tem 8 cores válidas e distintas", () => {
    expect(COLOR_PALETTE).toHaveLength(8);
    expect(COLOR_PALETTE.every((color) => isHexColor(color.value))).toBe(true);
    expect(new Set(COLOR_PALETTE.map((color) => color.value)).size).toBe(8);
  });
});

describe("colunas da lista", () => {
  it("mostra todas por padrão, na ordem da referência", () => {
    const visible = visibleListColumns([]);
    expect(visible).toHaveLength(LIST_COLUMNS.length);
    expect(visible[0]).toBe("id");
  });
  it("esconde e mostra, mas sempre sobra uma", () => {
    let hidden: string[] = [];
    hidden = toggleListColumn(hidden, "tasks");
    expect(visibleListColumns(hidden)).not.toContain("tasks");
    hidden = toggleListColumn(hidden, "tasks");
    expect(visibleListColumns(hidden)).toContain("tasks");
    for (const column of LIST_COLUMNS) hidden = toggleListColumn(hidden, column.key);
    expect(visibleListColumns(hidden)).toHaveLength(1);
  });
  it("lê a preferência guardada com segurança", () => {
    expect(parseHiddenColumns(null)).toEqual([]);
    expect(parseHiddenColumns("lixo")).toEqual([]);
    expect(parseHiddenColumns('["tasks","inexistente"]')).toEqual(["tasks"]);
    expect(parseHiddenColumns(JSON.stringify(LIST_COLUMNS.map((column) => column.key)))).toEqual([]);
  });
});

describe("atualização automática", () => {
  it("padrão de 5 minutos, desativável e validada", () => {
    expect(parseRefreshPreference(null)).toBe(5);
    expect(parseRefreshPreference("off")).toBeNull();
    expect(parseRefreshPreference("20")).toBe(20);
    expect(parseRefreshPreference("7")).toBe(5);
    expect(serializeRefreshPreference(null)).toBe("off");
    expect(serializeRefreshPreference(10)).toBe("10");
  });
  it("texto e intervalo", () => {
    expect(refreshText(5)).toBe("Carregamento automático ativado de 5 min");
    expect(refreshText(30)).toBe("Carregamento automático ativado de 30 min");
    expect(refreshText(null)).toBe("Carregamento automático desativado");
    expect(refreshIntervalMs(10)).toBe(600000);
    expect(refreshIntervalMs(null)).toBe(false);
    expect(REFRESH_OPTIONS).toEqual([5, 10, 20, 30]);
  });
  it("hora da última atualização", () => {
    expect(updatedAtText(0)).toBeUndefined();
    expect(updatedAtText(new Date(2026, 0, 5, 9, 7).getTime())).toBe("09:07");
  });
});

describe("cartão de ativo, adicionar card e remover do processo", () => {
  it("esconde Adicionar card no quadro da preventiva e para quem só consulta", () => {
    expect(canAddCardToBoard({ kind: "maintenance" }, true)).toBe(true);
    expect(canAddCardToBoard({ kind: "preventive" }, true)).toBe(false);
    expect(canAddCardToBoard({ kind: "maintenance" }, false)).toBe(false);
    expect(canAddCardToBoard(undefined, true)).toBe(false);
  });

  it("monta textos literais do cartão de ativo, Adicionar card e Detalhar O.S", () => {
    expect(ASSET_NEEDS_DETAIL_BADGE).toBe("Falta detalhar");
    expect(ASSET_PANEL_HINT).toBe("Detalhe a O.S. para usar tarefas, etiquetas, comentários e data de entrega.");
    expect(DETAIL_OS_SUCCESS_MESSAGE).toBe("O.S. aberta.");
    expect(ADD_CARD_EMPTY_MESSAGE).toBe("Nenhum ativo encontrado. Verifique se já está no fluxo.");
    expect(ADD_CARD_SUCCESS_MESSAGE).toBe("Ativo adicionado ao processo.");
    expect(addCardStageHelpText("Triagem")).toBe("O ativo será incluído na etapa Triagem.");
  });

  it("monta textos de confirmação e sucesso do Remover do processo", () => {
    expect(REMOVE_PROCESS_TITLE).toBe("Remover do processo");
    expect(REMOVE_PROCESS_SUCCESS_MESSAGE).toBe("Ativo removido com sucesso.");
    expect(removeFromProcessConfirmText("ABC1D23")).toBe(
      "Atenção: você está prestes a remover o ativo ABC1D23 do processo. A ação não poderá ser desfeita.",
    );
    expect(removeBatchConfirmText(3)).toBe(
      "Atenção: você está prestes a remover 3 ativos do processo. A ação não poderá ser desfeita.",
    );
  });
});

describe("seleção na lista e ações em lote", () => {
  const cards = [
    { id: "asset:1", kind: "asset" as const, title: "ABC1D23", vehicle_plate: "ABC1D23" },
    { id: "asset:2", kind: "asset" as const, title: "XYZ9K88", vehicle_plate: "XYZ9K88" },
    { id: "os:1", kind: "corrective" as const, title: "Manutenção do ativo DEF4G56", work_order_id: "OS-2026-0001", vehicle_plate: "DEF4G56" },
  ];

  it("rótulos acessíveis e contador da barra de seleção", () => {
    expect(SELECT_ALL_ARIA_LABEL).toBe("Selecionar todos");
    expect(selectRowAriaLabel(boardAt(cards, 0))).toBe("Selecionar ABC1D23");
    expect(selectRowAriaLabel(boardAt(cards, 2))).toBe("Selecionar Manutenção do ativo DEF4G56");
    expect(selectionCountText(1)).toBe("1 selecionado");
    expect(selectionCountText(3)).toBe("3 selecionados");
  });

  it("marca e desmarca linha a linha e todos de uma vez", () => {
    let selected: string[] = [];
    selected = toggleCardSelection(selected, "asset:1");
    expect(selected).toEqual(["asset:1"]);
    selected = toggleCardSelection(selected, "asset:2");
    expect(selected).toEqual(["asset:1", "asset:2"]);
    selected = toggleCardSelection(selected, "asset:1");
    expect(selected).toEqual(["asset:2"]);

    const all = toggleSelectAllCards(cards, selected);
    expect(all).toEqual(["asset:2", "asset:1", "os:1"]);
    const none = toggleSelectAllCards(cards, all);
    expect(none).toEqual([]);
    expect(toggleSelectAllCards([], ["asset:1"])).toEqual([]);

    expect(filterSelectedCards(cards, ["asset:2", "inexistente"]).map((c) => c.id)).toEqual(["asset:2"]);
    expect(filterSelectedCards(cards, [])).toEqual([]);
  });

  it("desliga Remover do processo com explicação quando algum selecionado não é cartão de ativo", () => {
    expect(batchRemoveDisabledReason([])).toBeUndefined();
    expect(batchRemoveDisabledReason([boardAt(cards, 0), boardAt(cards, 1)])).toBeUndefined();
    expect(batchRemoveDisabledReason([boardAt(cards, 0), boardAt(cards, 2)])).toBe(REMOVE_PROCESS_DISABLED_REASON);
    expect(batchRemoveDisabledReason([{ id: "nc:1" }])).toBe("Só cartões de ativo sem O.S. saem do processo.");
  });

  it("filtra processos e etapas do diálogo Mover em lote e valida campos obrigatórios", () => {
    const boards = [
      { id: "b-prev", name: "Preventiva", kind: "preventive" as const, position: 2, columns: [{ id: "s-p1", title: "Aberta", position: 1 }] },
      { id: "b-proc", name: "Carregamento", kind: "maintenance" as const, position: 3, columns: [{ id: "s-c2", title: "Conferência", position: 2 }, { id: "s-c1", title: "Fila", position: 1 }] },
      { id: "b-main", name: "Manutenção", kind: "maintenance" as const, position: 1, columns: [{ id: "s-m1", title: "Aberta", position: 1 }] },
    ];
    expect(movableProcessBoards(boards).map((b) => b.id)).toEqual(["b-main", "b-proc"]);
    expect(stagesForProcessBoard(boards, "b-proc").map((s) => s.id)).toEqual(["s-c1", "s-c2"]);
    expect(stagesForProcessBoard(boards, "inexistente")).toEqual([]);

    expect(validateBatchMoveInput("", "")).toBe(BATCH_MOVE_REQUIRED_MESSAGE);
    expect(validateBatchMoveInput("b-main", "")).toBe("Você precisa preencher os campos obrigatórios");
    expect(validateBatchMoveInput("", "s-m1")).toBe("Você precisa preencher os campos obrigatórios");
    expect(validateBatchMoveInput("b-main", "s-m1")).toBeUndefined();
  });

  it("resume o retorno do mover em lote: sucesso total limpa seleção e falha parcial mantém os que falharam", () => {
    const ok = summarizeBatchMove({ moved: 3, failed: [] });
    expect(ok).toEqual({
      allMoved: true,
      summaryText: BATCH_MOVE_SUCCESS_MESSAGE,
      failed: [],
      remainingSelectedIds: [],
    });
    expect(ok.summaryText).toBe("Movimentação realizada com sucesso.");

    const partial = summarizeBatchMove({
      moved: 2,
      failed: [{ card_id: "asset:9", title: "ABC1D23", reason: "Este ativo já está neste processo." }],
    });
    expect(partial.allMoved).toBe(false);
    expect(partial.summaryText).toBe("2 movidos. 1 não pôde ser movido:");
    expect(batchMoveFailureHeading(2, 1)).toBe("2 movidos. 1 não pôde ser movido:");
    expect(batchMoveFailureHeading(1, 2)).toBe("1 movido. 2 não puderam ser movidos:");
    expect(removeBatchConfirmText(1)).toContain("remover 1 ativo do processo");
    expect(partial.failed).toEqual([{ card_id: "asset:9", title: "ABC1D23", reason: "Este ativo já está neste processo." }]);
    expect(partial.remainingSelectedIds).toEqual(["asset:9"]);
  });
});
