import { describe, expect, it } from "vitest";
import { ApiError } from "../../lib/api";
import { normalizeTimeline, portalAvailability, portalLoadMessage, portalSubmitMessage, securityCodeReady, serviceOrderHeader } from "./portal-utils";

const NOW = new Date("2026-06-01T12:00:00Z").getTime();
const FUTURE = "2026-07-01T12:00:00Z";
const PAST = "2026-05-01T12:00:00Z";

describe("disponibilidade do link externo", () => {
  it("link ativo aceita envio", () => {
    expect(portalAvailability("quote_supplier", "active", FUTURE, NOW)).toEqual({ unavailable: false, label: "Link ativo" });
  });
  it("link vencido não aceita envio e explica o motivo", () => {
    expect(portalAvailability("os_external", "active", PAST, NOW)).toMatchObject({ unavailable: true, label: "Link vencido", reason: expect.stringContaining("Peça um novo link") });
    expect(portalAvailability("budget_approval_2fa", "pending_approval", PAST, NOW)).toMatchObject({ unavailable: true, label: "Link vencido" });
    // link sem data de validade (convite de cotação, QR do veículo) não vence
    expect(portalAvailability("quote_supplier", "active", "", NOW).unavailable).toBe(false);
  });
  it("não existe mais a situação 'cancelado' na tela: link cancelado responde 'não encontrado'", () => {
    expect(portalAvailability("os_external", "", FUTURE, NOW)).toEqual({ unavailable: false, label: "Link ativo" });
    expect(portalAvailability("os_external", "revoked", FUTURE, NOW).label).not.toBe("Link cancelado");
  });
  it("orçamento aguardando decisão continua disponível; decidido não", () => {
    expect(portalAvailability("budget_approval_2fa", "pending_approval", FUTURE, NOW).unavailable).toBe(false);
    expect(portalAvailability("budget_approval_2fa", "contested", FUTURE, NOW).unavailable).toBe(false);
    expect(portalAvailability("budget_approval_2fa", "approved", FUTURE, NOW)).toMatchObject({ unavailable: true, label: "Aprovado" });
    expect(portalAvailability("budget_approval_2fa", "rejected", FUTURE, NOW)).toMatchObject({ unavailable: true, label: "Reprovado" });
  });
});

describe("histórico público do ativo", () => {
  it("sem eventos da API não inventa nenhum", () => {
    expect(normalizeTimeline({})).toEqual([]);
    expect(normalizeTimeline({ events: [] })).toEqual([]);
    expect(normalizeTimeline({ events: [null, "x", { label: "sem data" }, { at: "data-ruim", label: "x" }] })).toEqual([]);
  });
  it("traduz os eventos reais e ordena do mais recente para o mais antigo", () => {
    const items = normalizeTimeline({
      events: [
        { at: "2026-05-01T10:00:00Z", kind: "service_order", label: "OS-12", detail: "", outcome: "waiting_parts" },
        { at: "2026-05-03T10:00:00Z", kind: "nonconformity", label: "registrada", detail: "", outcome: "open" },
      ],
    });
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ title: "Não conformidade: Registrada", outcome: "Aberta", description: "Não conformidade registrada neste ativo." });
    expect(items[1]).toMatchObject({ title: "Ordem de Serviço (O.S.) OS-12", outcome: "Aguardando peças", description: "O.S. aberta para este ativo." });
  });
  it("traduz todas as situações da não conformidade em português e não exibe gravidade como situação", () => {
    const items = normalizeTimeline({
      events: [
        { at: "2026-05-01T10:00:00Z", kind: "nonconformity", label: "registrada", detail: "", outcome: "open" },
        { at: "2026-05-02T10:00:00Z", kind: "nonconformity", label: "registrada", detail: "", outcome: "in_progress" },
        { at: "2026-05-03T10:00:00Z", kind: "nonconformity", label: "registrada", detail: "", outcome: "resolved" },
        { at: "2026-05-04T10:00:00Z", kind: "nonconformity", label: "registrada", detail: "", outcome: "dismissed" },
        { at: "2026-05-05T10:00:00Z", kind: "nonconformity", label: "registrada", detail: "", outcome: "critical" },
      ],
    });
    expect(items.map((item) => item.outcome)).toEqual(["", "Descartada", "Resolvida", "Em andamento", "Aberta"]);
    expect(items.every((item) => item.title === "Não conformidade: Registrada")).toBe(true);
  });
});

describe("mensagens em português", () => {
  it("link que não existe diz o que fazer", () => {
    expect(portalLoadMessage(new ApiError(404, { type: "x", title: "Not found", status: 404 }))).toContain("Peça um novo link");
  });
  it("traduz os erros do código de segurança sem mostrar o texto do servidor", () => {
    const invalid = new ApiError(422, { type: "x", title: "t", status: 422, detail: "código 2FA inválido" });
    expect(portalSubmitMessage(invalid)).toBe("O código de segurança não confere. Confira o código no aplicativo e tente de novo.");
    const used = new ApiError(422, { type: "x", title: "t", status: 422, detail: "código 2FA já utilizado" });
    expect(portalSubmitMessage(used)).toContain("já foi usado");
    expect(portalSubmitMessage(new Error("boom"))).toBe("Não foi possível concluir o envio. Tente de novo.");
  });
  it("exige o código de 6 dígitos só quando o orçamento pede", () => {
    expect(securityCodeReady(false, "")).toBe(true);
    expect(securityCodeReady(true, "")).toBe(false);
    expect(securityCodeReady(true, "12345")).toBe(false);
    expect(securityCodeReady(true, "123456")).toBe(true);
    expect(securityCodeReady(true, "12345a")).toBe(false);
  });
});

// Documento fictício: o cabeçalho só repassa o que a empresa cadastrou.
const companyDoc = "DOC-FICTICIO-EMPRESA";

describe("cabeçalho da O.S. para a oficina", () => {
  it("mostra empresa, CNPJ, placa, modelo e número da O.S.", () => {
    expect(serviceOrderHeader("Transportes Norte", { tenant_cnpj: companyDoc, vehicle_plate: "ABC1D23", vehicle_model: "FH 460", work_order_code: "OS-2026-0007" })).toEqual({
      company: "Transportes Norte", cnpj: companyDoc, plate: "ABC1D23", model: "FH 460", orderNumber: "OS-2026-0007",
    });
  });
  it("o que o servidor não mandou aparece como 'Não informado', sem inventar dado", () => {
    expect(serviceOrderHeader("", { vehicle_plate: "  " })).toEqual({
      company: "Não informado", cnpj: "Não informado", plate: "Não informado", model: "Não informado", orderNumber: "Não informado",
    });
  });
});
