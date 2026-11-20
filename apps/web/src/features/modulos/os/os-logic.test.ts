import { describe, expect, it } from "vitest";
import { ApiError } from "../../../lib/api";
import { OpsHttpError, serviceOrderQueryString, type KanbanCard, type ServiceOrderAppointment, type ServiceOrderItem } from "../../../lib/ops-api";
import {
  appointmentCountLabel, auctionPanel, categoryErrorText, averageOpenAgeHours, buildNcOriginSummary, canOperateOrders, cardCanMove, cardMarks, cardOrderId, centerDistanceLabel, centerHasRating, createSubmitLock, criticalityLabel,
  DEFAULT_SERVICE_FILTERS, draftsFromSettings, extractNcDriverReport, fieldToMinutes, filterAvailableNcs, findOpenCorrective, firstAppointmentDraftProblem, formatElapsed, formatMinutes,
  groupAppointments, hasActiveServiceFilters, historyKindLabel, historyValueLabel, minutesToField, NC_EMPTY_DRIVER_REPORT, ncDisplayLabel, ncNoteHeading, newAppointmentLabel, orderDetailMetrics,
  orderMarks, osErrorMessage, osIdFromTab, osTabValue, parseOrderNumbers, settingsFromDrafts, toServiceOrderFilters, validateAppointmentDraft, validateNcResolutionNote,
  workOrderFromNcErrorMessage,
} from "./os-logic";
import { centerToForm, emptyCenterForm, toCenterPayload, validateCenterForm } from "./os-center-logic";
import { buildPrintSheet, escapeHtml, renderPrintHtml } from "./os-print";
import { APPOINTMENT_STATUS_COLORS } from "./os-status-colors";

/**
 * CNPJ formatado com os dígitos verificadores certos, montado a partir de uma raiz fictícia de 12 números.
 * O número é calculado, não escrito: a varredura de dados pessoais acusa CNPJ válido escrito no código.
 */
function cnpjForTest(root: string): string {
  const digits = [...root].map(Number);
  for (const weights of [[5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]]) {
    const rest = weights.reduce((sum, weight, index) => sum + weight * (digits[index] ?? 0), 0) % 11;
    digits.push(rest < 2 ? 0 : 11 - rest);
  }
  const s = digits.join("");
  return `${s.slice(0, 2)}.${s.slice(2, 5)}.${s.slice(5, 8)}/${s.slice(8, 12)}-${s.slice(12)}`;
}

function appointment(overrides: Partial<ServiceOrderAppointment>): ServiceOrderAppointment {
  return { id: "a1", service_order_id: "o1", name: "Vazamento de óleo", category: "Motor", status: "unresolved", critical: false, complementary: false, opened_at: "2026-11-01T10:00:00Z", created_at: "2026-11-01T10:00:00Z", updated_at: "2026-11-01T10:00:00Z", ...overrides };
}

function order(overrides: Partial<ServiceOrderItem>): ServiceOrderItem {
  return {
    id: "o1", code: "OS-2026-0001", vehicle_id: "v1", vehicle_plate: "ABC1D23", unit_id: "u1", unit_name: "Matriz", kind: "corrective", category: "Geral",
    step: "open", title: "Teste", workshop_id: "w1", workshop_name: "Oficina", odometer_km: 0, estimated_cost: 0, actual_cost: 0, sla_hours: 8,
    started_at: "2026-11-01T10:00:00Z", children_count: 0, chat_messages: [], criticality: null, complexity: null, origin: "internal", sos: false,
    categories: [], appointment_counts: { unresolved: 0, in_resolution: 0, awaiting_validation: 0, resolved: 0, no_action_needed: 0, archived: 0 },
    appointments_open: 0, appointments_total: 0, ...overrides,
  };
}

describe("agrupamento dos apontamentos por situação", () => {
  it("sempre devolve os cinco grupos na ordem da spec, com contagem", () => {
    const groups = groupAppointments([
      appointment({ id: "1", status: "unresolved" }), appointment({ id: "2", status: "in_resolution" }),
      appointment({ id: "3", status: "resolved" }), appointment({ id: "4", status: "no_action_needed" }), appointment({ id: "5", status: "archived" }),
    ]);
    expect(groups.map((group) => group.label)).toEqual(["Aberto", "Em andamento", "Aguardando validação", "Concluído", "Arquivado"]);
    expect(groups.map((group) => group.count)).toEqual([1, 1, 0, 2, 1]);
  });

  it("ordena por abertura e não perde nenhum item", () => {
    const groups = groupAppointments([appointment({ id: "b", opened_at: "2026-11-02T00:00:00Z" }), appointment({ id: "a", opened_at: "2026-11-01T00:00:00Z" })]);
    expect(groups[0]?.items.map((item) => item.id)).toEqual(["a", "b"]);
  });

  it("lista vazia dá cinco grupos vazios", () => {
    expect(groupAppointments([]).every((group) => group.count === 0)).toBe(true);
  });
});

describe("cores literais do selo de situação", () => {
  it("Resolvido e Conforme usam a mesma cor, e todas as seis situações têm cor", () => {
    expect(Object.keys(APPOINTMENT_STATUS_COLORS)).toHaveLength(6);
    expect(APPOINTMENT_STATUS_COLORS.resolved).toEqual(APPOINTMENT_STATUS_COLORS.no_action_needed);
    expect(APPOINTMENT_STATUS_COLORS.unresolved.color).toBe("#d2190b"); // color-literal-ok
    expect(APPOINTMENT_STATUS_COLORS.archived.borderColor).toBe("#858585"); // color-literal-ok
  });
});

describe("cartão do quadro", () => {
  const base = { origin: "internal" as const, sos: false, cancelled: false };
  it("só mostra as marcas que o servidor entrega", () => {
    expect(cardMarks(base)).toEqual([]);
    expect(cardMarks({ origin: "app", sos: true, cancelled: true }).map((mark) => mark.label)).toEqual(["APP", "SOS", "Cancelada"]);
    expect(cardMarks({ ...base, origin: "app" })[0]?.title).toBe("Ordem de Serviço aberta pelo aplicativo");
    expect(cardMarks({ ...base, cancelled: true })[0]?.title).toBe("Ordem de Serviço Cancelada");
    expect(cardMarks({ ...base, sos: true })[0]?.title).toBe("Atendimento SOS");
  });
  it("marcas a partir da O.S.", () => {
    expect(orderMarks(order({ step: "cancelled", sos: true })).map((mark) => mark.label)).toEqual(["SOS", "Cancelada"]);
  });
  it("contagem de apontamentos e criticidade", () => {
    expect(appointmentCountLabel(2, 5)).toBe("2 de 5 abertos");
    expect(appointmentCountLabel(1, 3)).toBe("1 de 3 aberto");
    expect(appointmentCountLabel(0, 0)).toBe("Sem apontamentos");
    expect(criticalityLabel(null)).toBe("Sem criticidade");
    expect(criticalityLabel("urgent")).toBe("Urgente");
  });
  it("id da O.S. vem do id do cartão; cartão de não conformidade não tem detalhe", () => {
    expect(cardOrderId({ id: "os:abc" })).toBe("abc");
    expect(cardOrderId({ id: "nc:abc" })).toBeUndefined();
    expect(cardOrderId({ id: "os:" })).toBeUndefined();
  });
  it("cartão cancelado ou de quem só consulta não se move", () => {
    const card = { id: "os:1", cancelled: false } as Pick<KanbanCard, "id" | "cancelled">;
    expect(cardCanMove(card, true)).toBe(true);
    expect(cardCanMove(card, false)).toBe(false);
    expect(cardCanMove({ ...card, cancelled: true }, true)).toBe(false);
  });
});

describe("endereço do detalhe", () => {
  it("vai e volta pelo parâmetro do endereço", () => {
    expect(osIdFromTab(osTabValue("123"))).toBe("123");
    expect(osIdFromTab("drivers")).toBeUndefined();
    expect(osIdFromTab(undefined)).toBeUndefined();
    expect(osIdFromTab("os:")).toBeUndefined();
  });
});

describe("papéis", () => {
  it("só administrador e gestor operam", () => {
    expect(canOperateOrders([{ role: "manager" }])).toBe(true);
    expect(canOperateOrders([{ role: "tenant_admin" }])).toBe(true);
    expect(canOperateOrders([{ role: "viewer" }])).toBe(false);
    expect(canOperateOrders([{ role: "viewer" }, { role: "manager" }])).toBe(true);
    expect(canOperateOrders([{ role: "driver" }, { role: "inspector" }])).toBe(false);
    expect(canOperateOrders(undefined)).toBe(false);
  });
});

describe("tempo decorrido", () => {
  const now = new Date("2026-11-10T12:00:00Z");
  it("formata minutos, horas e dias", () => {
    expect(formatElapsed("2026-11-10T11:48:00Z", now)).toBe("12 min");
    expect(formatElapsed("2026-11-10T06:40:00Z", now)).toBe("5 h 20 min");
    expect(formatElapsed("2026-11-10T07:00:00Z", now)).toBe("5 h");
    expect(formatElapsed("2026-11-07T09:00:00Z", now)).toBe("3 d 3 h");
    expect(formatElapsed("2026-11-09T12:00:00Z", now)).toBe("1 d");
  });
  it("data inválida ou no futuro vira zero", () => {
    expect(formatElapsed("lixo", now)).toBe("0 min");
    expect(formatElapsed("2026-11-11T00:00:00Z", now)).toBe("0 min");
  });
  it("idade média das corretivas abertas ignora preventivas e fechadas", () => {
    const orders = [
      order({ started_at: "2026-11-10T10:00:00Z" }), order({ started_at: "2026-11-10T08:00:00Z" }),
      order({ kind: "preventive", started_at: "2026-11-01T00:00:00Z" }), order({ step: "completed", started_at: "2026-11-01T00:00:00Z" }),
      order({ step: "cancelled", started_at: "2026-11-01T00:00:00Z" }),
    ];
    expect(averageOpenAgeHours(orders, now)).toBe(3);
    expect(averageOpenAgeHours([], now)).toBeUndefined();
  });
});

describe("metas das etapas", () => {
  it("escolhe a maior unidade exata", () => {
    expect(minutesToField(1440)).toEqual({ value: "1", unit: "days" });
    expect(minutesToField(120)).toEqual({ value: "2", unit: "hours" });
    expect(minutesToField(90)).toEqual({ value: "90", unit: "minutes" });
    expect(minutesToField(null)).toEqual({ value: "", unit: "hours" });
  });
  it("converte o campo em minutos; vazio é sem meta e inválido é recusado", () => {
    expect(fieldToMinutes("2", "hours")).toBe(120);
    expect(fieldToMinutes("1,5", "hours")).toBe(90);
    expect(fieldToMinutes("1", "days")).toBe(1440);
    expect(fieldToMinutes("", "hours")).toBeNull();
    expect(fieldToMinutes("0", "hours")).toBeUndefined();
    expect(fieldToMinutes("abc", "minutes")).toBeUndefined();
  });
  it("formata a meta para o cabeçalho da coluna", () => {
    expect(formatMinutes(120)).toBe("2 h");
    expect(formatMinutes(45)).toBe("45 min");
    expect(formatMinutes(1680)).toBe("1 d 4 h");
  });
  it("monta o PUT com nulos onde não há meta nem limite", () => {
    const drafts = draftsFromSettings([
      { step: "open", column_id: "c1", title: "Triagem", sla_minutes: 120, wip_limit: 5 },
      { step: "in_progress", column_id: "c2", title: "Em execução", sla_minutes: null, wip_limit: null },
    ]);
    expect(settingsFromDrafts(drafts)).toEqual({ ok: true, settings: [{ step: "open", sla_minutes: 120, wip_limit: 5 }, { step: "in_progress", sla_minutes: null, wip_limit: null }] });
  });
  it("recusa vagas e metas inválidas dizendo qual etapa", () => {
    const [first] = draftsFromSettings([{ step: "open", column_id: "c1", title: "Triagem", sla_minutes: null, wip_limit: null }]);
    const base = first ?? { step: "open" as const, title: "Triagem", slaValue: "", slaUnit: "hours" as const, wip: "" };
    expect(settingsFromDrafts([{ ...base, wip: "2,5" }])).toMatchObject({ ok: false, message: expect.stringContaining("Triagem") });
    expect(settingsFromDrafts([{ ...base, slaValue: "-3" }])).toMatchObject({ ok: false });
  });
});

describe("filtros de Serviços", () => {
  it("só envia o que foi preenchido e usa a filial do topo quando não há filial própria", () => {
    expect(toServiceOrderFilters(DEFAULT_SERVICE_FILTERS)).toEqual({ sort: "created_desc" });
    expect(serviceOrderQueryString(toServiceOrderFilters({ ...DEFAULT_SERVICE_FILTERS, sos: true, overdue: true, q: " abc ", criticality: "high" }, "u9")))
      .toBe("?sort=created_desc&criticality=high&unit_id=u9&sos=true&overdue=true&q=abc");
    expect(toServiceOrderFilters({ ...DEFAULT_SERVICE_FILTERS, unitId: "u2" }, "u9").unit_id).toBe("u2");
  });
  it("sabe quando há filtro ativo", () => {
    expect(hasActiveServiceFilters(DEFAULT_SERVICE_FILTERS)).toBe(false);
    expect(hasActiveServiceFilters({ ...DEFAULT_SERVICE_FILTERS, sort: "code" })).toBe(true);
    expect(hasActiveServiceFilters({ ...DEFAULT_SERVICE_FILTERS, origin: "app" })).toBe(true);
  });
  it("query string vazia sem filtros", () => {
    expect(serviceOrderQueryString()).toBe("");
    expect(serviceOrderQueryString({ vehicle_id: "v1" })).toBe("?vehicle_id=v1");
  });
});

describe("vincular a O.S. existente", () => {
  it("acha a corretiva aberta mais antiga do ativo e ignora fechadas, preventivas e outros ativos", () => {
    const orders = [
      order({ id: "new", code: "OS-2", created_at: "2026-11-05T00:00:00Z" }),
      order({ id: "old", code: "OS-1", created_at: "2026-11-01T00:00:00Z" }),
      order({ id: "done", code: "OS-0", step: "completed", created_at: "2026-10-01T00:00:00Z" }),
      order({ id: "prev", code: "OS-3", kind: "preventive", created_at: "2026-10-01T00:00:00Z" }),
      order({ id: "other", code: "OS-4", vehicle_id: "v2", created_at: "2026-10-01T00:00:00Z" }),
    ];
    expect(findOpenCorrective(orders, "v1")?.id).toBe("old");
    expect(findOpenCorrective(orders, "v3")).toBeUndefined();
  });
});

describe("apontamento novo", () => {
  it("botão muda em O.S. em andamento", () => {
    expect(newAppointmentLabel({ step: "open" })).toBe("Adicionar");
    expect(newAppointmentLabel({ step: "in_progress" })).toBe("+ Apontamento complementar");
  });
  it("exige nome e categoria e explica claramente o que falta", () => {
    expect(validateAppointmentDraft({ name: " ", category: "" })).toBe("Informe o nome e escolha a categoria do apontamento.");
    expect(validateAppointmentDraft({ name: " ", category: "Motor" })).toBe("Informe o nome do apontamento.");
    expect(validateAppointmentDraft({ name: "x", category: "" })).toBe("Escolha a categoria do apontamento.");
    expect(validateAppointmentDraft({ name: "x", category: "Motor" })).toBeUndefined();
    expect(firstAppointmentDraftProblem([{ name: "Freio", category: "Freios" }, { name: "", category: "Motor" }])).toBe("Apontamento 2: Informe o nome do apontamento.");
    expect(firstAppointmentDraftProblem([{ name: "Freio", category: "Freios" }])).toBeUndefined();
  });
});

describe("categoria recusada e leilão", () => {
  it("a recusa de categoria vira texto para o campo; outros erros não", () => {
    const text = "Categoria inválida. Escolha uma das categorias cadastradas na configuração de Ordem de Serviço.";
    expect(categoryErrorText(new OpsHttpError(text, 400))).toBe(text);
    expect(categoryErrorText(new OpsHttpError("Informe o motivo.", 400))).toBeUndefined();
    expect(categoryErrorText(new OpsHttpError(text, 500))).toBeUndefined();
    expect(categoryErrorText(new Error(text))).toBeUndefined();
  });
  it("o leilão só aparece aberto e o botão Aceitar segue can_accept", () => {
    const candidates = [{ id: "1", name: "Ana" }, { id: "2", name: "Bruno" }];
    expect(auctionPanel(undefined)).toEqual({ visible: false, canAccept: false, candidateNames: "" });
    expect(auctionPanel({ open: false, candidates, accepted_by: "1", can_accept: false }).visible).toBe(false);
    expect(auctionPanel({ open: true, candidates, accepted_by: "", can_accept: true })).toEqual({ visible: true, canAccept: true, candidateNames: "Ana, Bruno" });
    expect(auctionPanel({ open: true, candidates, accepted_by: "", can_accept: false }).canAccept).toBe(false);
  });
  it("rótulos em português do histórico de responsável, executor e leilão", () => {
    expect(historyKindLabel("responsible_assigned")).toBe("Responsável definido");
    expect(historyKindLabel("executor_assigned")).toBe("Executor definido");
    expect(historyKindLabel("auction_opened")).toBe("Leilão aberto");
    expect(historyKindLabel("auction_accepted")).toBe("Leilão aceito");
  });
});

describe("mensagens de erro", () => {
  it("mostra o texto que o servidor mandou nos erros de regra, inclusive 403", () => {
    expect(osErrorMessage(new OpsHttpError("Seu perfil não permite esta ação.", 403))).toBe("Seu perfil não permite esta ação.");
    expect(osErrorMessage(new OpsHttpError("Informe o motivo do cancelamento.", 400))).toBe("Informe o motivo do cancelamento.");
  });
  it("erro de servidor ou sem texto usa a frase amigável", () => {
    expect(osErrorMessage(new OpsHttpError("HTTP 500", 500), "Falhou.")).not.toContain("HTTP");
    expect(osErrorMessage(new OpsHttpError("HTTP 403", 403))).toContain("permissão");
  });
  it("409 da não conformidade fala que ela já tem O.S.", () => {
    expect(workOrderFromNcErrorMessage(new ApiError(409))).toContain("já tem uma O.S.");
    expect(workOrderFromNcErrorMessage(new ApiError(500))).not.toContain("já tem uma O.S.");
  });
});

describe("histórico", () => {
  it("traduz tipos e valores conhecidos", () => {
    expect(historyKindLabel("step_changed")).toBe("Mudança de etapa");
    expect(historyKindLabel("algo_novo")).toBe("Algo novo");
    expect(historyValueLabel("in_progress")).toBe("Em Progresso");
    expect(historyValueLabel("unresolved")).toBe("Não resolvido");
    expect(historyValueLabel("")).toBeUndefined();
  });
});

describe("folha para imprimir", () => {
  const formatDate = (iso: string) => iso.slice(0, 10);
  it("usa só dados reais e deixa o resto em branco", () => {
    const sheet = buildPrintSheet(order({ categories: ["Motor", "Freios"] }), [
      appointment({ name: "Vazamento <b>", description: "Pinga no chão", critical: true }), appointment({ id: "x", status: "archived" }),
      appointment({ id: "y", name: "Ruído", complementary: true }),
    ], { client: "Transportes Alfa", formatDate });
    expect(sheet.items).toHaveLength(2);
    expect(sheet.model).toBe("");
    expect(sheet.category).toBe("Motor, Freios");
    const html = renderPrintHtml(sheet);
    for (const text of ["Cliente", "Categoria", "Modelo", "Placa", "Recebido em", "Problema identificado:", "Peça a trocar (se necessário):", "Serviço a realizar:", "Realizado", "Não realizado", "Conforme", "Não conforme", "Item complementar", "Assinatura do mecânico", "Data"]) {
      expect(html).toContain(text);
    }
    expect(html).toContain("Transportes Alfa");
    expect(html).toContain("ABC1D23");
    expect(html).toContain("Vazamento &lt;b&gt; — Pinga no chão");
    expect(html).not.toContain("<b>");
    expect(html).toContain("Apontamento crítico");
  });
  it("sem apontamentos sai um bloco em branco", () => {
    const html = renderPrintHtml(buildPrintSheet(order({}), [], { formatDate }));
    expect(html.match(/Problema identificado:/g)).toHaveLength(1);
  });
  it("escapa HTML", () => {
    expect(escapeHtml(`<a href="x">&'`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&#39;");
  });
});

describe("oficina: distância e nota só se informadas", () => {
  const format = (value: number, digits: number) => value.toFixed(digits).replace(".", ",");
  it("zero quer dizer não informado", () => {
    expect(centerDistanceLabel({ distance_km: 0 }, format)).toBeUndefined();
    expect(centerDistanceLabel({ distance_km: 12.34 }, format)).toBe("12,3 km");
    expect(centerHasRating({ rating: 0 })).toBe(false);
    expect(centerHasRating({ rating: 4.5 })).toBe(true);
  });
});

describe("números da Nova O.S. e detalhe (D-011)", () => {
  it("aceita odômetro, prazo e custo válidos ou em branco", () => {
    expect(parseOrderNumbers({ odometer: "152300", slaHours: "24", estimatedCost: "1500" })).toEqual({
      ok: true,
      value: { odometerKm: 152300, slaHours: 24, estimatedCost: 1500 },
      errors: {},
    });
    expect(parseOrderNumbers({ odometer: "", slaHours: "", estimatedCost: "12,50" })).toEqual({
      ok: true,
      value: { odometerKm: 0, slaHours: undefined, estimatedCost: 12.5 },
      errors: {},
    });
  });

  it("recusa odômetro negativo, prazo menor que 1 hora e custo negativo sem trocar em silêncio", () => {
    const invalid = parseOrderNumbers({ odometer: "-100", slaHours: "0", estimatedCost: "-50" });
    expect(invalid.ok).toBe(false);
    expect(invalid.errors.odometer).toContain("negativo");
    expect(invalid.errors.slaHours).toContain("1 hora");
    expect(invalid.errors.estimatedCost).toContain("negativo");

    expect(parseOrderNumbers({ odometer: "-0", slaHours: "-2", estimatedCost: "-0" }).ok).toBe(false);
    expect(parseOrderNumbers({ odometer: "10,5", slaHours: "1", estimatedCost: "0" }).ok).toBe(false);
    expect(parseOrderNumbers({ odometer: "10", slaHours: "1,5", estimatedCost: "0" }).ok).toBe(false);
    expect(parseOrderNumbers({ odometer: "", slaHours: "", estimatedCost: "", badOdometer: true }).ok).toBe(false);
  });

  it("mostra odômetro, prazo e custo estimado no detalhe só quando existem", () => {
    const full = orderDetailMetrics(order({ odometer_km: 152300, sla_hours: 24, estimated_cost: 1500 }));
    expect(full.map((item) => item.label)).toEqual(["ODÔMETRO", "PRAZO", "CUSTO ESTIMADO"]);
    expect(full[0]?.value).toBe("152.300 km");
    expect(full[1]?.value).toBe("24 horas");
    expect(full[2]?.value).toMatch(/R\$\s*1\.500,00/);

    const singleHour = orderDetailMetrics(order({ odometer_km: 0, sla_hours: 1, estimated_cost: 0 }));
    expect(singleHour).toEqual([{ key: "sla", label: "PRAZO", value: "1 hora" }]);

    expect(orderDetailMetrics(order({ odometer_km: 0, sla_hours: 0, estimated_cost: 0 }))).toEqual([]);
  });
});

describe("não conformidades na Nova O.S. (D-012)", () => {
  const ncs = [
    { id: "nc-open-v1", vehicle_id: "v1", status: "open" as const, work_order_id: null, item_code: "freio_de_servico_ok", item_label: "Freio de serviço OK?" },
    { id: "nc-linked-wo", vehicle_id: "v1", status: "open" as const, work_order_id: "wo-1", item_code: "luz_freio" },
    { id: "nc-linked-so", vehicle_id: "v1", status: "open" as const, work_order_id: null, item_code: "q_apontos" },
    { id: "nc-progress-v1", vehicle_id: "v1", status: "in_progress" as const, work_order_id: "wo-2", item_code: "pneu_liso" },
    { id: "nc-other-vehicle", vehicle_id: "v2", status: "open" as const, work_order_id: null, item_code: "retrovisor" },
  ];

  it("filtra só abertas e sem O.S. do ativo escolhido", () => {
    const filtered = filterAvailableNcs(ncs, "v1", [{ nc_id: "nc-linked-so" }]);
    expect(filtered.map((nc) => nc.id)).toEqual(["nc-open-v1"]);
    expect(filterAvailableNcs(ncs, "")).toEqual([]);
  });

  it("usa item_label quando vier e cai em humanizeCode(item_code) quando não vier", () => {
    expect(ncDisplayLabel({ item_code: "freio_de_servico_ok", item_label: "Freio de serviço OK?" })).toBe("Freio de serviço OK?");
    expect(ncDisplayLabel({ item_code: "freio_de_servico_ok", item_label: "  " })).toBe("Freio de servico ok");
    expect(ncDisplayLabel({ item_code: "freio_de_servico_ok" })).toBe("Freio de servico ok");
  });
});

describe("trava síncrona de envio (D-013)", () => {
  it("bloqueia segundo clique no mesmo quadro e libera após resposta ou erro", async () => {
    const lock = createSubmitLock();
    let calls = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });

    const first = lock.run(async () => {
      calls += 1;
      await gate;
      return "OS-1";
    });
    expect(lock.locked).toBe(true);
    const second = lock.run(async () => {
      calls += 1;
      return "OS-2";
    });
    expect(await second).toBeUndefined();
    expect(calls).toBe(1);

    release();
    expect(await first).toBe("OS-1");
    expect(lock.locked).toBe(false);

    await expect(lock.run(async () => { throw new Error("falha"); })).rejects.toThrow("falha");
    expect(lock.locked).toBe(false);
    expect(await lock.run(async () => "OS-3")).toBe("OS-3");
  });
});

describe("cadastro e edição de oficina (Item 21)", () => {
  it("aplica as mesmas validações de nome, CNPJ, telefone, UF, WhatsApp, e-mails e boxes", () => {
    expect(validateCenterForm(emptyCenterForm())).toBe("Informe o nome da oficina.");
    expect(validateCenterForm({ ...emptyCenterForm(), name: "Oficina Alfa", cnpj: "11.111.111/1111-11" })).toContain("CNPJ inválido");
    expect(validateCenterForm({ ...emptyCenterForm(), name: "Oficina Alfa", phone: "123" })).toContain("DDD");
    expect(validateCenterForm({ ...emptyCenterForm(), name: "Oficina Alfa", state: "XX" })).toContain("UF inválida");
    expect(validateCenterForm({ ...emptyCenterForm(), name: "Oficina Alfa", emails: ["invalido"] })).toContain("invalido");
    expect(validateCenterForm({
      name: "Oficina Alfa",
      cnpj: cnpjForTest("112223330001"),
      city: "Campinas",
      state: "sp",
      phone: "(19) 99876-5432",
      segments: "Freios, Motor",
      capacityBoxes: 3,
      emails: ["contato@alfa.com.br"],
      whatsapp: "+55 (19) 99876-5432",
    })).toBeUndefined();
  });

  it("converte dados da oficina para o formulário de edição e monta o payload limpo", () => {
    const form = centerToForm(
      { name: "Oficina Central", cnpj: "", city: "Curitiba", state: "PR", phone: "(41) 3333-4444", segments: ["Suspensão", "Freios"], capacity_boxes: 4 },
      { contact_emails: ["atendimento@central.com.br"], whatsapp: "(41) 99999-0000" },
    );
    expect(form.segments).toBe("Suspensão, Freios");
    expect(form.emails).toEqual(["atendimento@central.com.br"]);
    expect(toCenterPayload({ ...form, segments: " " }).segments).toEqual(["Geral"]);
  });
});

describe("resolução e exibição da nota de não conformidade (Item 23)", () => {
  it("exige informar como foi resolvida e escolhe o título certo da nota", () => {
    expect(validateNcResolutionNote("   ")).toBe("Informe como a não conformidade foi resolvida.");
    expect(validateNcResolutionNote("Troca da mangueira de ar")).toBeUndefined();
    expect(ncNoteHeading("resolved")).toBe("Como foi resolvida");
    expect(ncNoteHeading("dismissed")).toBe("Motivo do descarte");
    expect(ncNoteHeading("open")).toBe("Observação");
  });

  it("extrai o relato do motorista da resposta da questão no checklist e só exibe Como foi resolvida quando resolvida (DEF-NC-OS-001)", () => {
    const items = [
      { item_code: "freio_estacionamento", value_text: "  Cabo frouxo na descida  " },
      { item_code: "farol_dianteiro", value_text: "   " },
      { item_code: "item_sigiloso", value_text: "Segredo", confidential: true, masked: true },
      {
        item_code: "apontamentos_freio",
        value_json: {
          appointments: [
            { code: "lona", ok: false, note: "Lona gasta até o rebite" },
            { code: "tambor", ok: true, note: "Ignorar" },
          ],
          description: "Roda traseira esquerda esquentando",
        },
      },
    ];
    const schema = {
      sections: [{ items: [{ code: "apontamentos_freio", config: { appointments: [{ code: "lona", label: "Lona de freio" }] } }] }],
    };

    expect(extractNcDriverReport(items, "freio_estacionamento")).toBe("Cabo frouxo na descida");
    expect(extractNcDriverReport(items, "farol_dianteiro")).toBeUndefined();
    expect(extractNcDriverReport(items, "item_sigiloso")).toBeUndefined();
    expect(extractNcDriverReport(items, "apontamentos_freio", schema)).toBe(
      "Lona de freio: Lona gasta até o rebite\nRoda traseira esquerda esquentando",
    );

    expect(buildNcOriginSummary({ item_code: "freio_estacionamento", status: "in_progress", note: "Em avaliação" }, items)).toEqual({
      driverReport: "Cabo frouxo na descida",
      resolutionNote: undefined,
    });
    expect(buildNcOriginSummary({ item_code: "freio_estacionamento", status: "resolved", note: "  Cabo regulado na oficina  " }, items)).toEqual({
      driverReport: "Cabo frouxo na descida",
      resolutionNote: "Cabo regulado na oficina",
    });
    expect(buildNcOriginSummary({ item_code: "farol_dianteiro", status: "open", note: null }, items)).toEqual({
      driverReport: undefined,
      resolutionNote: undefined,
    });
    expect(NC_EMPTY_DRIVER_REPORT).toBe("O motorista não descreveu o problema.");
    expect(NC_EMPTY_DRIVER_REPORT).not.toContain("nota");
  });
});
