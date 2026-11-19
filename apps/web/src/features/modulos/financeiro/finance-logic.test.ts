import { describe, expect, it } from "vitest";
import type { PendingOrder } from "../../../lib/ops/finance-api";
import {
  BILL_FILTERS,
  billActions,
  conciliarButtonBlock,
  divergenceTone,
  eligibleInvoiceOrders,
  fileProblem,
  formatBrlCents,
  formatContestedStatus,
  invoiceAmountIssue,
  isManualInvoiceDecided,
  lotBlock,
  lotSummary,
  nfAmountDivergences,
  nfAmountFieldError,
  nfDownloadFilename,
  nfRequirements,
  parseMoney,
  parsePositiveMoney,
  sha256Hex,
  workshopOfLot,
} from "./finance-logic";

const row = (over: Partial<PendingOrder>): PendingOrder => ({
  service_order_id: "o", code: "OS-1", title: "t", plate: "AAA1A11", model: "m", opened_at: "", workshop_id: "w1", workshop_name: "Alfa",
  approved_total: 0, parts_total: 0, services_total: 0, workshop_total: 0, nf_status: "pending", nf_status_label: "NF pendente", conciliate_later: false, ...over,
});
const none = { parts: 0, services: 0 };

describe("filtros das faturas", () => {
  it("usa os nomes literais", () => {
    expect(BILL_FILTERS.map((f) => f.label)).toEqual(["Todos", "Pagas", "Canceladas"]);
  });
});

describe("prévia do lote", () => {
  it("soma sem erro de centavos", () => {
    const s = lotSummary([row({ approved_total: 0.1, parts_total: 0.1 }), row({ approved_total: 0.2, services_total: 0.2 })]);
    expect(s).toEqual({ orders: 2, expected: 0.3, parts: 0.1, services: 0.2, total: 0.3 });
  });
  it("lote vazio soma zero", () => {
    expect(lotSummary([]).total).toBe(0);
  });
  it("reconhece oficinas misturadas", () => {
    expect(workshopOfLot([])).toBeUndefined();
    expect(workshopOfLot([row({}), row({})])).toEqual({ id: "w1", name: "Alfa" });
    expect(workshopOfLot([row({}), row({ workshop_id: "w2" })])).toBe("mixed");
  });
  it("desliga botão Conciliar quando não há O.S. marcada", () => {
    expect(conciliarButtonBlock(0)).toBe("Marque ao menos uma O.S. para conciliar.");
    expect(conciliarButtonBlock(1)).toBeNull();
    expect(conciliarButtonBlock(3)).toBeNull();
  });
});

describe("NF do lote", () => {
  it("peças exigem NF de peças e serviços, NF de serviços", () => {
    const needs = nfRequirements([row({ parts_total: 10 })], none);
    expect(needs.parts).toEqual({ required: true, satisfied: false });
    expect(needs.services).toEqual({ required: false, satisfied: true });
    expect(nfRequirements([row({ services_total: 5 })], none).services.satisfied).toBe(false);
  });
  it("NF anexada ao lote ou já anexada pela oficina em cada O.S. satisfaz", () => {
    expect(nfRequirements([row({ parts_total: 10 })], { parts: 1, services: 0 }).parts.satisfied).toBe(true);
    expect(nfRequirements([row({ parts_total: 10, nf_status: "attached" })], none).parts.satisfied).toBe(true);
    expect(nfRequirements([row({ parts_total: 10, nf_status: "attached" }), row({ parts_total: 5 })], none).parts.satisfied).toBe(false);
  });
  it("diz por que o botão está bloqueado", () => {
    expect(lotBlock([], none, false)).toBe("empty");
    expect(lotBlock([row({}), row({ workshop_id: "w2" })], none, false)).toBe("mixed");
    expect(lotBlock([row({ parts_total: 1 })], none, true)).toBe("uploading");
    expect(lotBlock([row({ parts_total: 1 })], none, false)).toBe("nf_parts");
    expect(lotBlock([row({ parts_total: 1, services_total: 1 })], { parts: 1, services: 0 }, false)).toBe("nf_services");
    expect(lotBlock([row({ parts_total: 1 })], { parts: 1, services: 0 }, false)).toBeUndefined();
  });
});

describe("diferença entre valor da nota e valor aprovado na conciliação", () => {
  it("avisa quando a nota é menor ou maior que o aprovado", () => {
    const lot = [{ ...row({ parts_total: 2923.15, services_total: 76 }), approved_parts: 2923.15, approved_services: 76 }];
    expect(nfAmountDivergences(lot, { parts: 2923.15, services: 76 })).toEqual([]);
    expect(nfAmountDivergences(lot, { parts: undefined, services: undefined })).toEqual([]);

    const lower = nfAmountDivergences(lot, { parts: 100, services: undefined });
    expect(lower).toHaveLength(1);
    expect(lower[0]?.message).toBe("A nota é R$ 2.823,15 menor que o aprovado");
    expect(lower[0]?.difference).toBe(-2823.15);

    const higher = nfAmountDivergences(lot, { parts: undefined, services: 100 });
    expect(higher).toHaveLength(1);
    expect(higher[0]?.message).toBe("A nota é R$ 24,00 maior que o aprovado");
    expect(higher[0]?.difference).toBe(24);
  });
  it("formata valores em reais sem espaço inquebrável", () => {
    expect(formatBrlCents(282315)).toBe("R$ 2.823,15");
    expect(formatBrlCents(-500)).toBe("-R$ 5,00");
  });
});

describe("valor da nota", () => {
  it("aceita vírgula, ponto de milhar e vazio", () => {
    expect(parseMoney("1.234,56")).toBe(1234.56);
    expect(parseMoney("R$ 90,5")).toBe(90.5);
    expect(parseMoney("180")).toBe(180);
    expect(parseMoney("  ")).toBeUndefined();
    expect(parseMoney("abc")).toBeNaN();
    expect(parseMoney("1,234")).toBeNaN();
  });
  it("explica quando o valor é negativo ou zero no lançamento e na conciliação", () => {
    expect(invoiceAmountIssue("")).toBeNull();
    expect(invoiceAmountIssue("-10")).toBe("Informe um valor maior que zero.");
    expect(invoiceAmountIssue("0")).toBe("Informe um valor maior que zero.");
    expect(invoiceAmountIssue("0,00")).toBe("Informe um valor maior que zero.");
    expect(invoiceAmountIssue("abc")).toBe("Informe um valor numérico válido, por exemplo 1.234,56.");
    expect(invoiceAmountIssue("150,00")).toBeNull();

    expect(parsePositiveMoney("-10")).toBeNull();
    expect(parsePositiveMoney("0")).toBeNull();
    expect(parsePositiveMoney("1.234,56")).toBe(1234.56);

    expect(nfAmountFieldError("")).toBeNull();
    expect(nfAmountFieldError("-10")).toBe("Informe um valor maior que zero.");
    expect(nfAmountFieldError("0")).toBe("Informe um valor maior que zero.");
    expect(nfAmountFieldError("abc")).toBe("Valor da nota inválido. Use números, por exemplo 1.234,56.");
  });
});

describe("arquivo da nota e nome no download", () => {
  it("confere tipo e tamanho", () => {
    expect(fileProblem({ type: "application/pdf", size: 10 })).toBeUndefined();
    expect(fileProblem({ type: "text/html", size: 10 })).toBeDefined();
    expect(fileProblem({ type: "image/png", size: 16 * 1024 * 1024 })).toBeDefined();
    expect(fileProblem({ type: "image/png", size: 0 })).toBeDefined();
  });
  it("calcula o sha256 em hexadecimal", async () => {
    const bytes = new TextEncoder().encode("abc");
    expect(await sha256Hex(bytes.buffer as ArrayBuffer)).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
  it("monta nome legível nf-<número>.<extensão> em vez de hash", () => {
    expect(nfDownloadFilename(1, { purpose: "nf_parts", content_type: "application/pdf" }, 1, 1, 1)).toBe("nf-001.pdf");
    expect(nfDownloadFilename(12, { purpose: "nf_parts", content_type: "application/xml", original_name: "nfe.xml" }, 1, 1, 1)).toBe("nf-012.xml");
    expect(nfDownloadFilename(1, { purpose: "nf_parts", content_type: "application/pdf" }, 1, 1, 2)).toBe("nf-001-pecas.pdf");
    expect(nfDownloadFilename(1, { purpose: "nf_services", content_type: "image/jpeg", original_name: "foto.jpeg" }, 1, 1, 2)).toBe("nf-001-servicos.jpg");
    expect(nfDownloadFilename(1, { purpose: "nf_parts", content_type: "application/pdf", download_name: "nf-001.pdf" }, 1, 2, 3)).toBe("nf-001.pdf");
  });
});

describe("conferência manual de nota fiscal", () => {
  it("exclui O.S. canceladas da lista de vínculo", () => {
    const orders = [
      { id: "1", code: "OS-0111", step: "completed" },
      { id: "2", code: "OS-0112", step: "cancelled" },
      { id: "3", code: "OS-0114", step: "open", cancelled_at: "2026-11-18T20:00:00Z" },
      { id: "4", code: "OS-0116", step: "in_progress" },
    ];
    expect(eligibleInvoiceOrders(orders).map((o) => o.code)).toEqual(["OS-0111", "OS-0116"]);
  });
  it("mostra quem contestou, quando e o motivo, e oculta aprovar/contestar após decisão", () => {
    const text = formatContestedStatus(
      {
        contested_at: "2026-11-18T21:58:00Z",
        contested_by: "Administrador logsul",
        contest_reason: "Nota acima do valor executado na O.S.",
      },
      () => "18/11/2026, 18:58",
    );
    expect(text).toBe("Contestada em 18/11/2026, 18:58 por Administrador logsul: Nota acima do valor executado na O.S.");
    expect(isManualInvoiceDecided({ reconcile_status: "contested", match_status: "divergent" })).toBe(true);
    expect(isManualInvoiceDecided({ reconcile_status: "reconciled", match_status: "reconciled" })).toBe(true);
    expect(isManualInvoiceDecided({ reconcile_status: "pending", match_status: "divergent" })).toBe(false);
  });
});

describe("faturas", () => {
  it("só a fatura aguardando pagamento paga ou cancela", () => {
    expect(billActions("awaiting_payment")).toEqual({ canPay: true, canCancel: true });
    expect(billActions("paid")).toEqual({ canPay: false, canCancel: false });
    expect(billActions("cancelled")).toEqual({ canPay: false, canCancel: false });
  });
  it("cor da conferência", () => {
    expect(divergenceTone(undefined)).toBe("outline");
    expect(divergenceTone({ state: "matches", label: "", difference: 0, lines: [] })).toBe("secondary");
    expect(divergenceTone({ state: "diverges", label: "", difference: 1, lines: [] })).toBe("destructive");
    expect(divergenceTone({ state: "unknown", label: "", difference: 0, lines: [] })).toBe("outline");
  });
});
