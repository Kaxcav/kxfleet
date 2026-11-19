import { describe, expect, it } from "vitest";
import {
  applyExecuted, approvedGroups, bannerTitle, buildComplementaryBody, buildDiagnosticBody, buildFinalizeBody, chooseOutcome, clampDiscount,
  complementaryTotal, discountIssue, draftFromBody, draftTotals, emptyComplementary, executionProgress, markCompliant, needsIncompleteConfirm,
  newRow, notExecutedReasonIssue, patchAppointment, paymentTermIssue, screenForPhase, storedFilesFromBody, submitSummary, validateComplementary, validateDiagnostic,
  validateFinalize, EMPTY_DIAGNOSTIC, type DiagnosticDraft,
} from "./logic";
import type { Limits, PublicAppointment, PublicItem, PublicState } from "./types";

const LIMITS: Limits = {
  appointments: 50, items_per_kind: 30, evidence_per_appointment: 10, files: 120, files_per_presign: 10, chat_text: 2000,
  description: 200, brand: 80, name: 120, max_unit_price_cents: 100000000, max_quantity: 9999,
};

const appt = (id: string, name = `Problema ${id}`): PublicAppointment => ({
  id, name, description: "", category: "Freios", critical: false, complementary: false, status: "unresolved", outcome: null, evidence: [], items: [],
});

const row = (over: Partial<ReturnType<typeof newRow>>) => ({ ...newRow(), ...over });

describe("fase -> tela", () => {
  it("cada fase do servidor tem a sua tela", () => {
    expect(screenForPhase("diagnostic")).toBe("diagnostic");
    expect(screenForPhase("regulation")).toBe("waiting");
    expect(screenForPhase("execution")).toBe("execution");
    expect(screenForPhase("completed")).toBe("done");
  });
  it("aviso usa o título do servidor ou o texto padrão da situação", () => {
    expect(bannerTitle({ kind: "requote_all", title: "" })).toBe("O cliente pediu para refazer o orçamento");
    expect(bannerTitle({ kind: "requote_items", title: "O cliente pediu ajustes em alguns itens" })).toBe("O cliente pediu ajustes em alguns itens");
    expect(bannerTitle({ kind: "complementary_pending", title: "" })).toBe("Orçamento complementar enviado — aguardando aprovação do cliente.");
  });
});

describe("totais (prévia)", () => {
  const draft: DiagnosticDraft = {
    discount: "10", paymentTerm: "30",
    appointments: {
      a: { outcome: "non_compliant", parts: [row({ quantity: "2", unitPrice: "100,00" })], services: [row({ unitPrice: "50,00" })] },
      b: { outcome: "compliant", parts: [row({ quantity: "9", unitPrice: "999,00" })], services: [] },
      c: { outcome: "non_compliant", parts: [row({ noCharge: true, quantity: "3" })], services: [] },
    },
  };
  it("soma só apontamentos não conformes, com desconto por item e Sem custo valendo zero", () => {
    const totals = draftTotals(draft, ["a", "b", "c"]);
    expect(totals.gross).toBe(25000);
    expect(totals.net).toBe(22500);
    expect(totals.parts).toBe(18000);
    expect(totals.services).toBe(4500);
    expect(totals.items).toBe(3);
  });
  it("serviço conta sempre uma unidade", () => {
    const only: DiagnosticDraft = { ...EMPTY_DIAGNOSTIC, appointments: { a: { outcome: "non_compliant", parts: [], services: [row({ quantity: "5", unitPrice: "10,00" })] } } };
    expect(draftTotals(only, ["a"]).gross).toBe(1000);
  });
  it("resumo antes de confirmar traz contagens e o total", () => {
    const summary = submitSummary(draft, ["a", "b", "c"]);
    expect(summary).toMatchObject({ compliant: 1, nonCompliant: 2, notPerformed: 0, parts: 2, services: 1 });
    expect(summary.total.replace(/\s/g, " ")).toBe("R$ 225,00");
  });
  it("desconto acima de 100% ou negativo nunca gera total negativo", () => {
    const over = draftTotals({ ...draft, discount: "150" }, ["a", "b", "c"]);
    expect(over.gross).toBe(25000);
    expect(over.net).toBe(0);
    expect(over.parts).toBe(0);
    expect(over.services).toBe(0);
    expect(submitSummary({ ...draft, discount: "150" }, ["a"]).total.replace(/\s/g, " ")).toBe("R$ 0,00");
    const neg = draftTotals({ ...draft, discount: "-15" }, ["a"]);
    expect(neg.net).toBe(25000);
    expect(clampDiscount("150")).toBe(100);
    expect(clampDiscount("-10")).toBe(0);
    expect(clampDiscount("7,5")).toBe(7.5);
  });
});

describe("validação do diagnóstico", () => {
  const list = [appt("a", "Freio"), appt("b", "Luz")];
  it("aviso imediato de desconto e prazo", () => {
    expect(discountIssue("")).toBeNull();
    expect(discountIssue("0")).toBeNull();
    expect(discountIssue("7,5")).toBeNull();
    expect(discountIssue("100")).toBeNull();
    expect(discountIssue("150")).toBe("Informe um desconto de 0 a 100%.");
    expect(discountIssue("100,01")).toBe("Informe um desconto de 0 a 100%.");
    expect(discountIssue("-5")).toBe("Informe um desconto de 0 a 100%.");
    expect(discountIssue("abc")).toBe("Informe um desconto de 0 a 100%.");
    expect(paymentTermIssue("")).toBeNull();
    expect(paymentTermIssue("30")).toBeNull();
    expect(paymentTermIssue("365")).toBeNull();
    expect(paymentTermIssue("366")).toBe("Informe um prazo de 0 a 365 dias.");
    expect(paymentTermIssue("-1")).toBe("Informe um prazo de 0 a 365 dias.");
  });
  it("pede resultado em todo problema", () => {
    const issues = validateDiagnostic(EMPTY_DIAGNOSTIC, list, LIMITS, false);
    expect(issues.map((issue) => issue.appointmentId)).toEqual(["a", "b"]);
    expect(issues[0]?.message).toContain("Freio");
  });
  it("não conforme exige peça ou serviço", () => {
    const draft = chooseOutcome(chooseOutcome(EMPTY_DIAGNOSTIC, "a", "non_compliant"), "b", "compliant");
    const cleaned = patchAppointment(draft, "a", { parts: [] });
    expect(validateDiagnostic(cleaned, list, LIMITS, false)[0]?.message).toContain("ao menos uma peça ou um serviço");
  });
  it("escolher não conforme já abre uma linha de peça", () => {
    expect(chooseOutcome(EMPTY_DIAGNOSTIC, "a", "non_compliant").appointments.a?.parts).toHaveLength(1);
  });
  it("exige descrição, quantidade e valor (ou Sem custo)", () => {
    let draft = markCompliant(EMPTY_DIAGNOSTIC, ["b"]);
    draft = patchAppointment(draft, "a", { outcome: "non_compliant", parts: [row({ quantity: "0" })], services: [row({})] });
    const text = validateDiagnostic(draft, list, LIMITS, false).map((issue) => issue.message).join(" | ");
    expect(text).toContain("descreva a peça");
    expect(text).toContain("quantidade");
    expect(text).toContain("informe o valor");
    expect(text).toContain("descreva o serviço");
    const ok = patchAppointment(draft, "a", { parts: [row({ description: "Pastilha", quantity: "2", unitPrice: "10,50" })], services: [row({ description: "Troca", noCharge: true })] });
    expect(validateDiagnostic(ok, list, LIMITS, false)).toEqual([]);
  });
  it("recusa valor acima do limite, desconto fora de 0 a 100 e prazo acima de 365", () => {
    let draft = markCompliant(EMPTY_DIAGNOSTIC, ["b"]);
    draft = patchAppointment(draft, "a", { outcome: "non_compliant", parts: [row({ description: "x", unitPrice: "2.000.000,00" })] });
    draft = { ...draft, discount: "101", paymentTerm: "400" };
    const text = validateDiagnostic(draft, list, LIMITS, false).map((issue) => issue.message).join(" | ");
    expect(text).toContain("alto demais");
    expect(text).toContain("Desconto (%)");
    expect(text).toContain("Prazo de pagamento em dias");
  });
  it("bloqueia enquanto há arquivo em envio", () => {
    const draft = markCompliant(EMPTY_DIAGNOSTIC, ["a", "b"]);
    expect(validateDiagnostic(draft, list, LIMITS, true)).toEqual([{ message: "Espere os arquivos terminarem de enviar." }]);
    expect(validateDiagnostic(draft, list, LIMITS, false)).toEqual([]);
  });
});

describe("corpo do diagnóstico", () => {
  const list = [appt("a"), appt("b")];
  const files = { quote: "q1", evidence: (id: string) => (id === "a" ? ["u1", "u2"] : []) };
  const draft: DiagnosticDraft = {
    discount: "7,5", paymentTerm: "30",
    appointments: {
      a: { outcome: "non_compliant", parts: [row({ description: " Pastilha ", brand: "Bosch", quantity: "2", unitPrice: "100,50" })], services: [row({ description: "Troca", noCharge: true })] },
      b: { outcome: "compliant", parts: [row({ description: "sobra", unitPrice: "5,00" })], services: [] },
    },
  };
  it("envio leva client_id, valores em reais e só itens de apontamento não conforme", () => {
    const body = buildDiagnosticBody(draft, list, files, "client-1");
    expect(body.client_id).toBe("client-1");
    expect(body.discount_percent).toBe(7.5);
    expect(body.payment_term_days).toBe(30);
    expect(body.external_quote_upload_id).toBe("q1");
    expect(body.appointments[0]).toEqual({
      appointment_id: "a", outcome: "non_compliant", evidence_upload_ids: ["u1", "u2"],
      parts: [{ description: "Pastilha", brand: "Bosch", quantity: 2, unit_price: 100.5, no_charge: false }],
      services: [{ description: "Troca", unit_price: 0, no_charge: true }],
    });
    expect(body.appointments[1]).toMatchObject({ outcome: "compliant", parts: [], services: [] });
  });
  it("rascunho não leva client_id e dispensa linhas em branco", () => {
    const partial: DiagnosticDraft = { ...draft, appointments: { a: { outcome: "non_compliant", parts: [row({}), row({ description: "x" })], services: [] } } };
    const body = buildDiagnosticBody(partial, list, files);
    expect("client_id" in body).toBe(false);
    expect(body.appointments[0]?.parts).toHaveLength(1);
    expect(body.appointments[1]?.outcome).toBe("");
  });
  it("o que o servidor guardou volta ao formulário (inclusive Sem custo e vírgula)", () => {
    const restored = draftFromBody(buildDiagnosticBody(draft, list, files, "c"));
    expect(restored.discount).toBe("7,5");
    expect(restored.paymentTerm).toBe("30");
    expect(restored.appointments.a?.parts[0]).toMatchObject({ description: "Pastilha", brand: "Bosch", quantity: "2", unitPrice: "100,50", noCharge: false });
    expect(restored.appointments.a?.services[0]).toMatchObject({ noCharge: true, unitPrice: "" });
    expect(draftFromBody(null)).toEqual(EMPTY_DIAGNOSTIC);
  });
  it("lista os arquivos já citados pelo rascunho do servidor", () => {
    const stored = storedFilesFromBody(buildDiagnosticBody(draft, list, files, "c"));
    expect(stored.map((file) => [file.scope, file.uploadId])).toEqual([["evidence:a", "u1"], ["evidence:a", "u2"], ["quote", "q1"]]);
    expect(storedFilesFromBody(null)).toEqual([]);
  });
});

describe("complementar", () => {
  it("pede nome e ao menos um item", () => {
    const draft = emptyComplementary();
    const text = validateComplementary(draft, LIMITS, false).map((issue) => issue.message).join(" | ");
    expect(text).toContain("qual é o problema");
    expect(text).toContain("descreva a peça");
    const ok = { ...draft, name: "Rolamento", parts: [row({ description: "Rolamento", unitPrice: "80,00" })] };
    expect(validateComplementary(ok, LIMITS, false)).toEqual([]);
    expect(complementaryTotal({ ...ok, discount: "50" })).toBe(4000);
    expect(complementaryTotal({ ...ok, discount: "150" })).toBe(0);
    expect(complementaryTotal({ ...ok, discount: "-10" })).toBe(8000);
    expect(validateComplementary({ ...ok, discount: "150" }, LIMITS, false).map((issue) => issue.message)).toContain("Desconto (%): informe um número de 0 a 100.");
    expect(validateComplementary({ ...ok, discount: "-10" }, LIMITS, false).map((issue) => issue.message)).toContain("Desconto (%): informe um número de 0 a 100.");
  });
  it("corpo leva client_id, evidências e um apontamento", () => {
    const draft = { ...emptyComplementary(), name: " Rolamento ", parts: [row({ description: "R", unitPrice: "80,00" })] };
    const body = buildComplementaryBody(draft, ["e1"], "", "cid");
    expect(body.client_id).toBe("cid");
    expect(body.appointments).toHaveLength(1);
    expect(body.appointments[0]).toMatchObject({ name: "Rolamento", evidence_upload_ids: ["e1"] });
  });
});

describe("execução", () => {
  const item = (over: Partial<PublicItem>): PublicItem => ({
    id: "i1", appointment_id: "a", version: 1, kind: "part", description: "P", quantity: 1, unit_price: 10, no_charge: false, total: 10, net_total: 10,
    decision: "accepted", complementary: false, flagged: false, executed: false, ...over,
  });
  it("só os itens aprovados entram na execução", () => {
    const list: PublicAppointment[] = [{ ...appt("a"), items: [item({}), item({ id: "i2", decision: "refused" })] }, { ...appt("b"), items: [item({ id: "i3", appointment_id: "b", decision: "pending" })] }];
    const groups = approvedGroups(list);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.items.map((entry) => entry.id)).toEqual(["i1"]);
  });
  it("progresso, não executado com motivo e bloqueio de finalizar com itens pendentes", () => {
    const zero = { approved_items: 3, executed_items: 0, nf_parts_required: true, nf_services_required: false };
    expect(executionProgress(zero)).toMatchObject({
      done: 0, pending: 3, total: 3, complete: false, canFinalize: false,
      pendingLabel: "Faltam 3 itens: marque cada item como executado ou informe o motivo de não ter executado para finalizar.",
    });
    const partial = { approved_items: 3, executed_items: 1, nf_parts_required: true, nf_services_required: false };
    expect(executionProgress(partial)).toMatchObject({ done: 1, pending: 2, total: 3, complete: false, canFinalize: false, label: "1 de 3 itens executados" });
    expect(needsIncompleteConfirm(partial)).toBe(true);
    const mixed = { approved_items: 3, executed_items: 2, not_executed_items: 1, pending_items: 0, nf_parts_required: true, nf_services_required: false };
    expect(executionProgress(mixed)).toMatchObject({
      done: 2, notExecuted: 1, pending: 0, total: 3, complete: false, canFinalize: true,
      label: "2 de 3 itens executados · 1 não executado", pendingLabel: "",
    });
    expect(needsIncompleteConfirm(mixed)).toBe(false);
    expect(needsIncompleteConfirm({ ...partial, executed_items: 3 })).toBe(false);
    expect(executionProgress({ ...partial, approved_items: 1, executed_items: 1 }).label).toBe("1 de 1 item executado");
    expect(needsIncompleteConfirm(null)).toBe(false);
    expect(notExecutedReasonIssue("  ")).toBe("Informe o motivo de não ter executado (ao menos 3 letras).");
    expect(notExecutedReasonIssue("ab")).toBe("Informe o motivo de não ter executado (ao menos 3 letras).");
    expect(notExecutedReasonIssue("Peça em falta")).toBeNull();
  });
  it("marcar um item atualiza o item e o resumo na tela", () => {
    const state = { appointments: [{ ...appt("a"), items: [item({}), item({ id: "i2" })] }], execution: null } as unknown as PublicState;
    const next = applyExecuted(state, item({ executed: true }), { approved_items: 2, executed_items: 1, nf_parts_required: true, nf_services_required: false });
    expect(next.appointments[0]?.items.map((entry) => entry.executed)).toEqual([true, false]);
    expect(next.execution?.executed_items).toBe(1);
  });
});

describe("finalizar", () => {
  const base = { summary: { approved_items: 1, executed_items: 1, nf_parts_required: true, nf_services_required: true }, signerName: "Maria", signatureId: "s1", nfPartsIds: ["p"], nfServicesIds: ["s"], uploadsBusy: false };
  it("NF de peças e de serviços são obrigatórias só quando o servidor diz", () => {
    expect(validateFinalize(base)).toEqual([]);
    expect(validateFinalize({ ...base, summary: { ...base.summary, approved_items: 3, executed_items: 0 } }).map((issue) => issue.message)).toContain(
      "Faltam 3 itens: marque cada item como executado ou informe o motivo de não ter executado para finalizar.",
    );
    expect(validateFinalize({ ...base, nfPartsIds: [] }).map((issue) => issue.message)).toEqual(["Anexe a NF de Peças da oficina."]);
    expect(validateFinalize({ ...base, nfServicesIds: [] }).map((issue) => issue.message)).toEqual(["Anexe a NF de Serviços."]);
    expect(validateFinalize({ ...base, nfPartsIds: [], nfServicesIds: [], summary: { ...base.summary, nf_parts_required: false, nf_services_required: false } })).toEqual([]);
  });
  it("exige assinatura confirmada e nome, e espera os envios", () => {
    const text = validateFinalize({ ...base, signerName: "  ", signatureId: "", uploadsBusy: true }).map((issue) => issue.message).join(" | ");
    expect(text).toContain("nome de quem assina");
    expect(text).toContain("Confirmar assinatura");
    expect(text).toContain("terminarem de enviar");
  });
  it("corpo leva o que o servidor espera", () => {
    expect(buildFinalizeBody({ ...base, boletoIds: ["b"], conciliateLater: true, confirmIncomplete: false, clientId: "cid" })).toEqual({
      client_id: "cid", signer_name: "Maria", signature_upload_id: "s1", nf_parts_upload_ids: ["p"], nf_services_upload_ids: ["s"],
      boleto_upload_ids: ["b"], conciliate_later: true, confirm_incomplete: false,
    });
  });
});
