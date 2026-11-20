import { describe, expect, it } from "vitest";
import { boardQueryString } from "../../../lib/ops/acquisition-api";
import {
  actionRules, approvalLine, approverText, budgetApprovalLink, cancelBanner, clampReceivedQty, digitsOnly, EMPTY_FILTERS,
  filtersToQuery, hasActiveFilters, isValidNfKey, nfKeyCounterText, originLabel, parseDecimal, paymentTermText, phaseLabel,
  isLinkExpired, phaseStripState, priorityLabel, receiptLabel, resolveBudgetLinkDisplay, resolveInviteLinkDisplay, supplierQuoteLink,
} from "./acquisition-logic";

const base = { phase: "3_technical_approval" as const, canceled: false, owner_id: "", origin: "os" as const, items: [{ id: "i" }], map: [] };
const detail = (patch: Record<string, unknown> = {}) => ({ ...base, ...patch }) as unknown as Parameters<typeof actionRules>[0];

describe("rótulos", () => {
  it("usa o rótulo do servidor e cai no mapa de reserva", () => {
    expect(phaseLabel("2_quoting", [{ key: "2_quoting", label: "Cotando" }])).toBe("Cotando");
    expect(phaseLabel("4_commercial_approval", [])).toBe("Aprovação Compras");
    expect(phaseLabel("xyz")).toBe("xyz");
  });
  it("origem e criticidade", () => {
    expect(originLabel("os")).toBe("O.S");
    expect(originLabel("replenishment")).toBe("Reposição");
    expect(originLabel("later")).toBe("—");
    expect(priorityLabel("critical_aog")).toBe("Crítica · ativo parado");
  });
  it("recebimento", () => {
    expect(receiptLabel("pending")).toBe("Pendente");
    expect(receiptLabel("not_received")).toBe("Não recebido");
  });
});

describe("link do convite de cotação", () => {
  const now = new Date("2026-11-20T12:00:00Z");
  const origin = "https://app.exemplo.com";
  const common = { revoked: false, linkLoading: false, linkError: false, canOperate: true, origin, now };
  it("link vencido pelo servidor ou pela data nunca mostra o link inteiro", () => {
    expect(resolveInviteLinkDisplay({ ...common, sessionToken: "tok", link: { status: "expired", token_last4: "abcd", expires_at: "2026-11-01T00:00:00Z" } }))
      .toEqual({ mode: "expired", label: "Link vencido", last4: "abcd", expiresAt: "2026-11-01T00:00:00Z", canReissue: true });
    expect(resolveInviteLinkDisplay({ ...common, link: { status: "active", token_last4: "abcd", expires_at: "2026-11-19T00:00:00Z" } }).mode).toBe("expired");
  });
  it("com o link inteiro em mãos e dentro da validade, mostra o link e a validade", () => {
    expect(resolveInviteLinkDisplay({ ...common, sessionToken: "tok", link: { status: "active", token_last4: "abcd", expires_at: "2026-12-19T00:00:00Z" } }))
      .toEqual({ mode: "full_link", url: "https://app.exemplo.com/cotacao-externa/tok", expiresAt: "2026-12-19T00:00:00Z" });
  });
  it("sem o link inteiro, mostra só a situação e deixa gerar outro", () => {
    expect(resolveInviteLinkDisplay({ ...common, link: { status: "active", token_last4: "abcd", expires_at: "2026-12-19T00:00:00Z" } }))
      .toEqual({ mode: "status", label: "Link ativo", last4: "abcd", expiresAt: "2026-12-19T00:00:00Z", canReissue: true });
    expect(resolveInviteLinkDisplay({ ...common, canOperate: false, link: { status: "active", token_last4: "abcd" } })).toMatchObject({ mode: "status", canReissue: false });
  });
  it("cancelado, carregando e erro", () => {
    expect(resolveInviteLinkDisplay({ ...common, revoked: true, sessionToken: "tok" })).toEqual({ mode: "revoked" });
    expect(resolveInviteLinkDisplay({ ...common, linkLoading: true })).toEqual({ mode: "loading" });
    expect(resolveInviteLinkDisplay({ ...common, linkError: true })).toEqual({ mode: "error", canReissue: true });
  });
  it("isLinkExpired: ativo sem data não vence", () => {
    expect(isLinkExpired({ status: "active", token_last4: "x" }, now)).toBe(false);
    expect(isLinkExpired(undefined, now)).toBe(false);
  });
});

describe("filtros", () => {
  it("sem filtro não manda nada", () => {
    expect(boardQueryString(filtersToQuery(EMPTY_FILTERS))).toBe("");
    expect(hasActiveFilters(EMPTY_FILTERS)).toBe(false);
  });
  it("monta a consulta do servidor", () => {
    const query = filtersToQuery({ ...EMPTY_FILTERS, q: " ABC ", owner: "me", origin: "os", priority: "urgent", unit: "u1", phase: "2_quoting", oldestFirst: true });
    expect(boardQueryString(query)).toBe("?q=ABC&owner=me&origin=os&priority=urgent&unit_id=u1&phase=2_quoting&order=old");
  });
  it("canceladas", () => {
    expect(boardQueryString(filtersToQuery({ ...EMPTY_FILTERS, showCanceled: true }))).toBe("?show_canceled=1");
    expect(boardQueryString(filtersToQuery({ ...EMPTY_FILTERS, phase: "canceled" }))).toBe("?phase=canceled&show_canceled=1");
  });
});

describe("link do fornecedor e de aprovação de orçamento", () => {
  it("junta origem e token", () => {
    expect(supplierQuoteLink("https://app.exemplo.com", "tok")).toBe("https://app.exemplo.com/cotacao-externa/tok");
    expect(supplierQuoteLink("https://app.exemplo.com/", "tok")).toBe("https://app.exemplo.com/cotacao-externa/tok");
    expect(budgetApprovalLink("https://app.exemplo.com/", "tok")).toBe("https://app.exemplo.com/orcamento-aprovacao/tok");
  });
  it("mostra o link completo criado na sessão enquanto não for cancelado", () => {
    expect(resolveBudgetLinkDisplay({
      budgetStatus: "pending_approval", sessionToken: "tok123", linkLoading: true, linkError: false, canOperate: true, origin: "https://app.exemplo.com",
    })).toEqual({ mode: "full_link", url: "https://app.exemplo.com/orcamento-aprovacao/tok123", canCancel: true });
  });
  it("sem token em mãos, usa a situação de GET /budgets/{id}/link e só mostra cancelado quando revogado", () => {
    expect(resolveBudgetLinkDisplay({
      budgetStatus: "pending_approval", link: { status: "active", token_last4: "9xQz" }, linkLoading: false, linkError: false, canOperate: true, origin: "https://app.exemplo.com",
    })).toEqual({ mode: "status", status: "active", label: "Link ativo", last4: "9xQz", canReissue: true, canCancel: true });

    expect(resolveBudgetLinkDisplay({
      budgetStatus: "pending_approval", link: { status: "expired", token_last4: "9xQz" }, linkLoading: false, linkError: false, canOperate: true, origin: "https://app.exemplo.com",
    })).toEqual({ mode: "status", status: "expired", label: "Link vencido", last4: "9xQz", canReissue: true, canCancel: false });

    expect(resolveBudgetLinkDisplay({
      budgetStatus: "pending_approval", link: { status: "revoked", token_last4: "9xQz" }, linkLoading: false, linkError: false, canOperate: true, origin: "https://app.exemplo.com",
    })).toEqual({ mode: "status", status: "revoked", label: "Link cancelado", last4: "9xQz", canReissue: true, canCancel: false });

    expect(resolveBudgetLinkDisplay({
      budgetStatus: "approved", link: { status: "active", token_last4: "9xQz" }, linkLoading: false, linkError: false, canOperate: true, origin: "https://app.exemplo.com",
    })).toEqual({ mode: "none" });

    expect(resolveBudgetLinkDisplay({
      budgetStatus: "approved", link: { status: "revoked", token_last4: "9xQz" }, linkLoading: false, linkError: false, canOperate: true, origin: "https://app.exemplo.com",
    })).toEqual({ mode: "status", status: "revoked", label: "Link cancelado", last4: "9xQz", canReissue: false, canCancel: false });
  });
});

describe("botões por fase, papel e cancelamento", () => {
  it("quem só consulta não vê ação", () => {
    const rules = actionRules(detail(), false);
    expect(rules.canAssume || rules.canCancel || rules.canSelect || rules.canDecide || rules.canReceive).toBe(false);
    expect(rules.readOnly).toBe(true);
  });
  it("seleção só na aprovação técnica", () => {
    expect(actionRules(detail(), true).canSelect).toBe(true);
    expect(actionRules(detail({ phase: "4_commercial_approval" }), true).canSelect).toBe(false);
    expect(actionRules(detail({ phase: "4_commercial_approval" }), true).canDecide).toBe(true);
  });
  it("cotação cancelada esconde tudo", () => {
    const rules = actionRules(detail({ canceled: true }), true);
    expect(Object.entries(rules).filter(([key, value]) => key !== "readOnly" && key !== "showMap" && value === true)).toEqual([]);
    expect(rules.readOnly).toBe(true);
  });
  it("concluída é consulta", () => {
    const rules = actionRules(detail({ phase: "6_completed" }), true);
    expect(rules.canCancel).toBe(false);
    expect(rules.readOnly).toBe(true);
    expect(rules.showMap).toBe(true);
  });
  it("responsável e vínculo", () => {
    expect(actionRules(detail(), true).canAssume).toBe(true);
    expect(actionRules(detail({ owner_id: "u" }), true).canAssume).toBe(false);
    expect(actionRules(detail({ owner_id: "u" }), true).canRemoveOwner).toBe(true);
    expect(actionRules(detail({ origin: "replenishment" }), true).canLinkOrder).toBe(false);
  });
  it("fases 1 e 2", () => {
    const one = actionRules(detail({ phase: "1_regulation" }), true);
    expect(one.canSendToQuoting).toBe(true);
    expect(one.canEditPreparation).toBe(true);
    expect(one.showMap).toBe(false);
    expect(actionRules(detail({ phase: "1_regulation", items: [] }), true).canSendToQuoting).toBe(false);
    expect(actionRules(detail({ phase: "2_quoting" }), true).canSendToApproval).toBe(true);
  });
  it("recebimento só em Pedidos", () => {
    expect(actionRules(detail({ phase: "5_purchase_orders" }), true).canReceive).toBe(true);
    expect(actionRules(detail({ phase: "5_purchase_orders" }), false).canReceive).toBe(false);
  });
});

describe("recebimento e nota fiscal", () => {
  it("quantidade nunca passa da pedida", () => {
    expect(clampReceivedQty(15, 10)).toBe(10);
    expect(clampReceivedQty(-1, 10)).toBe(0);
    expect(clampReceivedQty(Number.NaN, 10)).toBe(0);
    expect(clampReceivedQty(4, 10)).toBe(4);
  });
  it("chave com 44 dígitos ou vazia, e contador igual ao Financeiro", () => {
    expect(isValidNfKey("")).toBe(true);
    expect(isValidNfKey("1".repeat(44))).toBe(true);
    expect(isValidNfKey("1".repeat(43))).toBe(false);
    expect(isValidNfKey("a".repeat(44))).toBe(false);
    expect(digitsOnly("12 ab-34", 44)).toBe("1234");
    expect(digitsOnly("1".repeat(50))).toHaveLength(44);
    expect(nfKeyCounterText("")).toBe("44 dígitos (só números)");
    expect(nfKeyCounterText("123")).toBe("3 de 44 dígitos.");
    expect(nfKeyCounterText("1".repeat(43))).toBe("43 de 44 dígitos.");
    expect(nfKeyCounterText("1".repeat(44))).toBe("44 de 44 dígitos.");
  });
  it("prazo de pagamento", () => {
    expect(paymentTermText("30/60 dias", 45)).toBe("30/60 dias");
    expect(paymentTermText("", 28)).toBe("28 dias");
    expect(paymentTermText("", 0)).toBe("—");
  });
});

describe("textos", () => {
  it("decimal brasileiro", () => {
    expect(parseDecimal("1.234,56")).toBe(1234.56);
    expect(parseDecimal("12,5")).toBe(12.5);
    expect(parseDecimal("7.5")).toBe(7.5);
    expect(parseDecimal("")).toBe(0);
    expect(parseDecimal("abc")).toBe(0);
  });
  it("aprovadores", () => {
    expect(approverText({ mode: "single", level: 0, approvers: [] })).toBe("Aprovação única por gestor ou administrador");
    expect(approverText({ mode: "levels", level: 2, approvers: [{ name: "Ana" }, { name: "Bia" }] })).toBe("Nível 2: Ana, Bia");
  });
  it("histórico e cancelamento", () => {
    expect(approvalLine({ decision: "approved", user_name: "Ana", phase_label: "Aprovação Técnica", reason: "" }, "01/01/2026")).toBe("Aprovado nesta etapa por Ana em 01/01/2026 — Aprovação Técnica");
    expect(approvalLine({ decision: "refused", user_name: "Ana", phase_label: "Aprovação Técnica", reason: "caro" }, "01/01/2026")).toContain("Motivo: caro");
    expect(cancelBanner({ by: "Ana", reason: "duplicada" })).toBe("Cancelada por Ana. Motivo: duplicada");
  });
  it("faixa de fases", () => {
    expect(phaseStripState(0, 2)).toBe("done");
    expect(phaseStripState(2, 2)).toBe("current");
    expect(phaseStripState(3, 2)).toBe("next");
  });
});

import {
  acqActiveTab, acqIdFromRawLocationSearch, acqIdFromSearch, acqTabValue, buildRequestInput,
  receivedQuotesFromDetail, validatePartQuantity, type RequestDraft,
} from "./acquisition-logic";

const draft = (patch: Partial<RequestDraft> = {}): RequestDraft => ({
  origin: "later", title: "", serviceOrderId: "", serviceOrderVehicleId: "", vehicleId: "", unitId: "", priority: "normal",
  items: [{ key: "k", part_id: "p1", sku: "S1", name: "Filtro", quantity: 2, reference_price: 0 }], ...patch,
});

describe("pedido de orçamento", () => {
  it("exige o que a origem pede", () => {
    expect(buildRequestInput(draft({ origin: "" })).ok).toBe(false);
    expect(buildRequestInput(draft({ origin: "os" })).ok).toBe(false);
    expect(buildRequestInput(draft({ origin: "replenishment" })).ok).toBe(false);
    expect(buildRequestInput(draft({ items: [] })).ok).toBe(false);
  });
  it("vincular depois não exige nada além da peça", () => {
    const result = buildRequestInput(draft());
    expect(result.ok && result.input.origin).toBe("later");
    expect(result.ok && result.input.items[0]?.reference_price).toBeUndefined();
  });
  it("O.S. leva o ativo da O.S. quando nenhum foi escolhido", () => {
    const result = buildRequestInput(draft({ origin: "os", serviceOrderId: "o1", serviceOrderVehicleId: "v9" }));
    expect(result.ok && result.input.vehicle_id).toBe("v9");
    expect(result.ok && result.input.service_order_id).toBe("o1");
  });
  it("reposição leva a filial e nenhum ativo", () => {
    const result = buildRequestInput(draft({ origin: "replenishment", unitId: "u1", vehicleId: "v1" }));
    expect(result.ok && result.input.unit_id).toBe("u1");
    expect(result.ok && result.input.vehicle_id).toBeUndefined();
  });
  it("valida quantidade mínima de 1 ao adicionar peça", () => {
    expect(validatePartQuantity("-2")).toEqual({ ok: false, error: "A quantidade deve ser pelo menos 1." });
    expect(validatePartQuantity("0")).toEqual({ ok: false, error: "A quantidade deve ser pelo menos 1." });
    expect(validatePartQuantity("")).toEqual({ ok: false, error: "A quantidade deve ser pelo menos 1." });
    expect(validatePartQuantity("2,5")).toEqual({ ok: false, error: "A quantidade deve ser um número inteiro." });
    expect(validatePartQuantity("abc").ok).toBe(false);
    expect(validatePartQuantity("20")).toEqual({ ok: true, quantity: 20 });
  });
});

describe("propostas recebidas na fase Cotação e endereço da cotação aberta", () => {
  it("extrai apenas as propostas já enviadas com fornecedor, peça, preço, prazo e marca", () => {
    const entries = receivedQuotesFromDetail({
      items: [{ id: "i1", part_id: "p1", sku: "FLT-01", name: "Filtro de óleo", quantity: 20, reference_price: 45 }],
      map: [{
        item_id: "i1",
        quantity: 20,
        reference_price: 45,
        selected_supplier: "",
        selected_brand: "",
        cells: [
          {
            supplier_name: "Distribuidora A",
            quoted: true,
            available: true,
            unavailable: false,
            in_stock: false,
            unit_price: 41,
            line_total: 820,
            lead_days: 5,
            brand: "Tecfil",
            best_price: false,
            fastest: false,
            selected: false,
          },
          {
            supplier_name: "Distribuidora B",
            quoted: false,
            available: false,
            unavailable: false,
            unit_price: 0,
            line_total: 0,
            lead_days: 0,
            brand: "",
            best_price: false,
            fastest: false,
            selected: false,
          },
        ],
      }],
    });
    expect(entries).toEqual([{
      key: "i1:Distribuidora A",
      supplierName: "Distribuidora A",
      itemId: "i1",
      itemName: "Filtro de óleo",
      sku: "FLT-01",
      quantity: 20,
      unitPrice: 41,
      lineTotal: 820,
      leadDays: 5,
      brand: "Tecfil",
      inStock: false,
      unavailable: false,
    }]);
  });

  it("guarda e recupera a cotação aberta no endereço", () => {
    expect(acqTabValue("acq-123")).toBe("cotacao:acq-123");
    expect(acqIdFromSearch({ tab: "cotacao:acq-123" })).toBe("acq-123");
    expect(acqIdFromSearch({ cotacao: "acq-456" })).toBe("acq-456");
    expect(acqIdFromSearch({ tab: "workshop" })).toBe("");
    expect(acqIdFromRawLocationSearch("?tenant=logsul&cotacao=acq-789")).toBe("acq-789");
    expect(acqActiveTab("workshop")).toBe("workshop");
    expect(acqActiveTab("cotacao:acq-123")).toBe("quotes");
    expect(acqActiveTab(undefined)).toBe("quotes");
  });
});
