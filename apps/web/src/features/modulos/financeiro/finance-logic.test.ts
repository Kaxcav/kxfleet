import { describe, expect, it } from "vitest";
import type { PendingOrder } from "../../../lib/ops/finance-api";
import {
  BILL_FILTERS, billActions, divergenceTone, fileProblem, lotBlock, lotSummary, nfRequirements, parseMoney, sha256Hex, workshopOfLot,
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

describe("valor da nota", () => {
  it("aceita vírgula, ponto de milhar e vazio", () => {
    expect(parseMoney("1.234,56")).toBe(1234.56);
    expect(parseMoney("R$ 90,5")).toBe(90.5);
    expect(parseMoney("180")).toBe(180);
    expect(parseMoney("  ")).toBeUndefined();
    expect(parseMoney("abc")).toBeNaN();
    expect(parseMoney("1,234")).toBeNaN();
  });
});

describe("arquivo da nota", () => {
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
