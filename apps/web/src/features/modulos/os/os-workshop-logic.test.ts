import { describe, expect, it } from "vitest";
import type { WorkshopAppointment, WorkshopItem, WorkshopView } from "../../../lib/ops/workshop-api";
import type { SetupCategory } from "../../../lib/ops/setup-api";
import { historyKindLabel } from "./os-logic";
import {
  acceptAllAvailable, canAdvanceManually, canCancelLink, canConfirmRegulation, canRate, canRegulate, canRequote, canSendToWorkshop,
  chatAudienceNotice, chatProblem,
  configuredCategoryOptions, contactsChanged, emailsProblem, executionLabel, executionProgress, formatFileSize, issueLinkProblem, levelDisplay,
  linkAction, normalizeEmails, outcomeLabel, pendingDecisionsLabel, previousVersions, ratingProblem, requoteProblem, sumByDecision,
  workshopHistoryValue, workshopPhaseLabel, workshopRatingLabel,
} from "./os-workshop-logic";

function item(overrides: Partial<WorkshopItem>): WorkshopItem {
  return {
    id: "i1", appointment_id: "a1", version: 1, kind: "part", description: "Pastilha", quantity: 2, unit_price: 100, no_charge: false,
    total: 200, net_total: 180, decision: "pending", complementary: false, flagged: false, executed: false, ...overrides,
  };
}

function appointment(items: WorkshopItem[], overrides: Partial<WorkshopAppointment> = {}): WorkshopAppointment {
  return { id: "a1", name: "Freio", description: "", category: "Freios", critical: false, complementary: false, status: "in_resolution", outcome: "non_compliant", evidence: [], items, ...overrides };
}

function view(overrides: Partial<WorkshopView>): WorkshopView {
  return {
    service_order_id: "o1", code: "OS-1", step: "waiting_approval", workshop_id: "w1", workshop_name: "Oficina", has_flow: true, phase: "regulation",
    phase_label: "Ag. Regulação", awaiting_conciliation: false, regulation_is_complementary: false, quote_request: null,
    link: { service_order_id: "o1", workshop_id: "w1", workshop_name: "Oficina", phase: "regulation", phase_label: "", headline: "", subline: "", current: null, rows: [] },
    appointments: [appointment([item({})])], versions: [], totals: { proposed: 0, accepted: 0, refused: 0, pending: 0 }, pending_decisions: 1,
    files: [], finalization: null, chat: [], feedback: null, ...overrides,
  };
}

describe("fase e botão Avançar", () => {
  it("usa os rótulos literais das quatro fases", () => {
    expect(["diagnostic", "regulation", "execution", "completed"].map(workshopPhaseLabel)).toEqual(["Diagnóstico em andamento", "Ag. Regulação", "Em execução", "Finalizada"]);
    expect(workshopPhaseLabel("")).toBe("");
  });
  it("esconde Avançar para… quando a O.S. está no fluxo da oficina", () => {
    expect(canAdvanceManually(true)).toBe(false);
    expect(canAdvanceManually(false)).toBe(true);
  });
});

describe("e-mails de contato", () => {
  it("tira vazios e repetidos", () => {
    expect(normalizeEmails([" a@b.com ", "", "A@B.com", "c@d.com"])).toEqual(["a@b.com", "c@d.com"]);
  });
  it("recusa e-mail torto e mais de cinco", () => {
    expect(emailsProblem(["a@b.com"])).toBeUndefined();
    expect(emailsProblem(["abc"])).toContain("abc");
    expect(emailsProblem(["1@a.com", "2@a.com", "3@a.com", "4@a.com", "5@a.com", "6@a.com"])).toContain("no máximo 5");
  });
  it("sabe se os contatos mudaram", () => {
    const saved = { contact_emails: ["a@b.com"], whatsapp: "123" };
    expect(contactsChanged(saved, { emails: ["A@B.com"], whatsapp: " 123 " })).toBe(false);
    expect(contactsChanged(saved, { emails: ["a@b.com", "x@y.com"], whatsapp: "123" })).toBe(true);
    expect(contactsChanged(saved, { emails: ["a@b.com"], whatsapp: "" })).toBe(true);
  });
});

describe("link da oficina", () => {
  const active = { current: { status: "active" } } as Parameters<typeof linkAction>[0];
  const none = { current: null };
  it("reenvia quando há link ativo e gera quando não há", () => {
    expect(linkAction(active, false, true)).toBe("resend");
    expect(linkAction(none, false, true)).toBe("issue");
    expect(linkAction({ current: { status: "cancelled" } } as Parameters<typeof linkAction>[0], false, true)).toBe("issue");
  });
  it("não oferece nada a quem só consulta nem em O.S. encerrada", () => {
    expect(linkAction(none, false, false)).toBe("none");
    expect(linkAction(none, true, true)).toBe("none");
    expect(linkAction(undefined, false, true)).toBe("none");
  });
  it("só cancela link ativo e só com permissão", () => {
    expect(canCancelLink(active, true)).toBe(true);
    expect(canCancelLink(active, false)).toBe(false);
    expect(canCancelLink(none, true)).toBe(false);
  });
  it("valida a oficina e os e-mails antes de gerar", () => {
    expect(issueLinkProblem({ hasWorkshop: false, chosenId: "", emails: [], sendEmail: false })).toContain("Escolha a oficina");
    expect(issueLinkProblem({ hasWorkshop: true, chosenId: "w1", emails: [], sendEmail: true })).toContain("ao menos um e-mail");
    expect(issueLinkProblem({ hasWorkshop: true, chosenId: "w1", emails: [], sendEmail: false })).toBeUndefined();
    expect(issueLinkProblem({ hasWorkshop: true, chosenId: "w1", emails: ["a@b.com"], sendEmail: true })).toBeUndefined();
  });
});

describe("regulação", () => {
  it("só decide na fase de regulação e com permissão", () => {
    expect(canRegulate({ phase: "regulation" }, true)).toBe(true);
    expect(canRegulate({ phase: "regulation" }, false)).toBe(false);
    expect(canRegulate({ phase: "execution" }, true)).toBe(false);
  });
  it("só confirma com todos os itens decididos", () => {
    expect(canConfirmRegulation(view({ pending_decisions: 1 }))).toBe(false);
    expect(canConfirmRegulation(view({ pending_decisions: 0 }))).toBe(true);
    expect(canConfirmRegulation(view({ pending_decisions: 0, phase: "execution" }))).toBe(false);
    expect(canConfirmRegulation(view({ pending_decisions: 0, appointments: [appointment([], { outcome: "compliant" })] }))).toBe(false);
  });
  it("oferece Aceitar todos só havendo item sem decisão", () => {
    expect(acceptAllAvailable({ phase: "regulation", pending_decisions: 2 })).toBe(true);
    expect(acceptAllAvailable({ phase: "regulation", pending_decisions: 0 })).toBe(false);
  });
  it("descreve itens sem decisão", () => {
    expect(pendingDecisionsLabel(0)).toBe("Todos os itens têm decisão.");
    expect(pendingDecisionsLabel(1)).toBe("1 item ainda sem decisão.");
    expect(pendingDecisionsLabel(3)).toBe("3 itens ainda sem decisão.");
  });
  it("soma por decisão em centavos e trata Sem custo como zero", () => {
    const list = [appointment([item({ id: "1", decision: "accepted", net_total: 10.1 }), item({ id: "2", decision: "accepted", net_total: 0.2 }), item({ id: "3", decision: "accepted", no_charge: true, net_total: 50 }), item({ id: "4", decision: "requote", net_total: 5 })])];
    expect(sumByDecision(list, "accepted")).toBe(10.3);
    expect(sumByDecision(list, "pending")).toBe(5);
    expect(sumByDecision(list, "refused")).toBe(0);
  });
  it("rótulos de resultado", () => {
    expect(outcomeLabel("compliant")).toBe("Conforme");
    expect(outcomeLabel("non_compliant")).toBe("Não conforme");
    expect(outcomeLabel("not_performed")).toBe("Não realizo");
    expect(outcomeLabel(null)).toBe("Sem resposta");
  });
});

describe("nova cotação", () => {
  it("exige mensagem e, nos itens específicos, ao menos um item", () => {
    expect(requoteProblem({ scope: "all", itemIds: [], message: "  " })).toContain("Escreva");
    expect(requoteProblem({ scope: "items", itemIds: [], message: "ajuste" })).toContain("Marque");
    expect(requoteProblem({ scope: "items", itemIds: ["i1"], message: "ajuste" })).toBeUndefined();
    expect(requoteProblem({ scope: "all", itemIds: [], message: "ajuste" })).toBeUndefined();
    expect(requoteProblem({ scope: "all", itemIds: [], message: "x".repeat(1001) })).toContain("1000");
  });
  it("não há recotação no orçamento complementar", () => {
    expect(canRequote({ phase: "regulation", regulation_is_complementary: false }, true)).toBe(true);
    expect(canRequote({ phase: "regulation", regulation_is_complementary: true }, true)).toBe(false);
    expect(canRequote({ phase: "regulation", regulation_is_complementary: false }, false)).toBe(false);
  });
  it("versões anteriores: tudo menos a mais nova, da mais nova para a mais antiga", () => {
    expect(previousVersions([{ version: 1 }, { version: 3 }, { version: 2 }]).map((v) => v.version)).toEqual([2, 1]);
    expect(previousVersions([{ version: 1 }])).toEqual([]);
    expect(previousVersions([])).toEqual([]);
  });
});

describe("execução", () => {
  it("conta só itens aprovados", () => {
    const v = view({ appointments: [appointment([item({ id: "1", decision: "accepted", executed: true }), item({ id: "2", decision: "accepted" }), item({ id: "3", decision: "refused", executed: true })])] });
    const progress = executionProgress(v);
    expect(progress).toEqual({ approved: 2, executed: 1 });
    expect(executionLabel(progress)).toBe("1 de 2 itens executados");
    expect(executionLabel({ approved: 1, executed: 1 })).toBe("1 de 1 item executado");
    expect(executionLabel({ approved: 0, executed: 0 })).toBe("Nenhum item aprovado para executar.");
  });
  it("formata tamanho de arquivo", () => {
    expect(formatFileSize(500)).toBe("500 B");
    expect(formatFileSize(2048)).toBe("2 KB");
    expect(formatFileSize(5 * 1024 * 1024)).toBe("5,0 MB");
  });
});

describe("conversa", () => {
  it("avisa quem vai ler e explica quando falta o link da oficina", () => {
    expect(chatAudienceNotice(false)).toContain("interna");
    expect(chatAudienceNotice(true)).toContain("A oficina vai ler");
    expect(chatAudienceNotice(false, { hasWorkshopLink: false })).toContain("gere o link da oficina no detalhe da O.S.");
    expect(chatAudienceNotice(false, { cancelled: true })).toContain("cancelada");
  });
  it("só libera enviar para a oficina com link gerado e O.S. ativa", () => {
    expect(canSendToWorkshop({ hasWorkshopLink: true, cancelled: false })).toBe(true);
    expect(canSendToWorkshop({ hasWorkshopLink: false, cancelled: false })).toBe(false);
    expect(canSendToWorkshop({ hasWorkshopLink: true, cancelled: true })).toBe(false);
  });
  it("valida o texto", () => {
    expect(chatProblem(" ")).toBeDefined();
    expect(chatProblem("oi")).toBeUndefined();
    expect(chatProblem("x".repeat(2001))).toContain("2000");
  });
});

describe("avaliação e nota", () => {
  it("avalia só depois de finalizada e com permissão", () => {
    expect(canRate({ phase: "completed", has_flow: true }, true)).toBe(true);
    expect(canRate({ phase: "execution", has_flow: true }, true)).toBe(false);
    expect(canRate({ phase: "completed", has_flow: true }, false)).toBe(false);
    expect(canRate({ phase: "completed", has_flow: false }, true)).toBe(false);
  });
  it("estrelas de 1 a 5", () => {
    expect(ratingProblem(0)).toBeDefined();
    expect(ratingProblem(6)).toBeDefined();
    expect(ratingProblem(4)).toBeUndefined();
  });
  it("sem avaliação não mostra nota", () => {
    expect(workshopRatingLabel({ rating: 0, rating_count: 0 })).toBeUndefined();
    expect(workshopRatingLabel({ rating: 4.5, rating_count: 0 })).toBeUndefined();
    expect(workshopRatingLabel({ rating: 4.5, rating_count: 2 })).toBe("4,5 (2 avaliações)");
    expect(workshopRatingLabel({ rating: 5, rating_count: 1 })).toBe("5,0 (1 avaliação)");
  });
});

describe("listas configuradas pela empresa", () => {
  const category = (overrides: Partial<SetupCategory>): SetupCategory => ({ id: "c1", name: "Motor", color: "#112233", active: true, position: 1, in_use: 0, rule: null, ...overrides }); // color-literal-ok: cor de dado de teste
  it("usa só categorias ativas; vazio = sem configuração", () => {
    expect(configuredCategoryOptions([category({}), category({ id: "c2", name: "Baú", active: false })])).toEqual([{ id: "c1", label: "Motor", color: "#112233" }]); // color-literal-ok: cor de dado de teste
    expect(configuredCategoryOptions([])).toEqual([]);
    expect(configuredCategoryOptions(undefined)).toEqual([]);
  });
  it("nome e cor de prioridade vêm da empresa; sem configuração cai no padrão", () => {
    const levels = [{ key: "high", name: "Crítica", color: "#ff0000" }, { key: "low", name: " ", color: "vermelho" }]; // color-literal-ok: cor de dado de teste
    expect(levelDisplay(levels, "high", "Alta")).toEqual({ label: "Crítica", color: "#ff0000" }); // color-literal-ok: cor de dado de teste
    expect(levelDisplay(levels, "low", "Baixa")).toEqual({ label: "Baixa", color: undefined });
    expect(levelDisplay(levels, "urgent", "Urgente")).toEqual({ label: "Urgente" });
    expect(levelDisplay(undefined, "high", "Alta")).toEqual({ label: "Alta" });
    expect(levelDisplay(levels, null, "Sem criticidade")).toEqual({ label: "Sem criticidade" });
  });
});

describe("histórico", () => {
  it("tem rótulo para os tipos do fluxo da oficina e da configuração", () => {
    const kinds = ["workshop_link", "workshop_phase", "workshop_diagnostic", "workshop_complementary", "workshop_finalized", "workshop_feedback", "regulation_item", "responsible_assigned", "executor_assigned", "auction_opened", "auction_accepted"];
    for (const kind of kinds) expect(historyKindLabel(kind)).not.toBe(kind.replaceAll("_", " ").replace(/^./, (l) => l.toUpperCase()));
    expect(historyKindLabel("workshop_phase")).toBe("Fase da oficina");
  });
  it("traduz fase e decisão nos valores", () => {
    expect(workshopHistoryValue("workshop_phase", "regulation")).toBe("Ag. Regulação");
    expect(workshopHistoryValue("regulation_item", "refused")).toBe("Recusado");
    expect(workshopHistoryValue("workshop_diagnostic", "2")).toBe("Versão 2");
    expect(workshopHistoryValue("step_changed", "open")).toBeUndefined();
    expect(workshopHistoryValue("executor_assigned", "7a1c0e52-0000-4000-8000-000000000001")).toBe("");
    expect(workshopHistoryValue("auction_accepted", "7a1c0e52-0000-4000-8000-000000000001")).toBe("");
    expect(workshopHistoryValue("workshop_phase", undefined)).toBeUndefined();
  });
});
