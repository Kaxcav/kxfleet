import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Integration, IntegrationEventDef, IntegrationPolicy } from "../../../lib/ops/integrations-api";
import {
  deliveryStatusLabel, draftFromIntegration, EMPTY_DRAFT, eventsSummary, httpLabel, inputFromDraft, limitsText, prettyBody, retryPolicyText,
  SIGNATURE_EXAMPLE, SIGNATURE_STEPS, toggleEvent, validateDraft, waitLabel,
} from "./integracoes-logic";

const events: IntegrationEventDef[] = [
  { key: "work_order.created", label: "Abertura de O.S", source: "x", fields: [] },
  { key: "work_order.done", label: "Fechamento de O.S", source: "x", fields: [] },
];
const policy: IntegrationPolicy = {
  max_attempts: 6, backoff: ["30s", "2m0s", "10m0s", "1h0m0s", "6h0m0s"], timeout_seconds: 10, retention_days: 30, rate_per_minute: 60, max_integrations: 10, max_response_bytes: 65536,
};
const integration: Integration = {
  id: "1", name: "ERP", url: "https://erp.exemplo.com.br/hook", events: ["work_order.created"], header_names: ["Authorization"], enabled: true,
  secret_rotated_at: "", created_at: "", updated_at: "",
};
const valid = { ...EMPTY_DRAFT, name: "ERP", url: "https://erp.exemplo.com.br/hook", events: ["work_order.created"] };

describe("situação da entrega", () => {
  it("usa os três rótulos e distingue a fila de uma nova tentativa", () => {
    expect(deliveryStatusLabel({ status: "sent", attempts: 1 })).toBe("Enviado");
    expect(deliveryStatusLabel({ status: "failed", attempts: 6 })).toBe("Falhou");
    expect(deliveryStatusLabel({ status: "pending", attempts: 2 })).toBe("Aguardando nova tentativa");
    expect(deliveryStatusLabel({ status: "pending", attempts: 0 })).toBe("Na fila de envio");
  });
  it("código HTTP ausente não vira 0", () => {
    expect(httpLabel(503)).toBe("503");
    expect(httpLabel(null)).toBe("Sem resposta");
  });
});

describe("textos da política", () => {
  it("traduz a espera para português", () => {
    expect(waitLabel("30s")).toBe("30 segundos");
    expect(waitLabel("2m0s")).toBe("2 minutos");
    expect(waitLabel("1h0m0s")).toBe("1 hora");
    expect(waitLabel("6h0m0s")).toBe("6 horas");
  });
  it("mostra os números que o servidor aplica", () => {
    expect(retryPolicyText(policy)).toContain("até 6 tentativas");
    expect(retryPolicyText(policy)).toContain("30 segundos, 2 minutos, 10 minutos, 1 hora, 6 horas");
    expect(limitsText(policy)).toContain("30 dias");
    expect(limitsText(policy)).toContain("10 segundos");
  });
  it("resume eventos pelo rótulo", () => {
    expect(eventsSummary(["work_order.created", "work_order.done", "desconhecido"], events)).toBe("Abertura de O.S, Fechamento de O.S, desconhecido");
  });
});

describe("formulário", () => {
  it("pede nome, https e evento, nessa ordem", () => {
    expect(validateDraft(EMPTY_DRAFT)).toBe("Informe o nome da integração.");
    expect(validateDraft({ ...valid, url: "" })).toBe("Informe o endereço (URL) da integração.");
    expect(validateDraft({ ...valid, url: "http://erp.exemplo.com.br" })).toBe("Só são aceitos endereços que começam com https://.");
    expect(validateDraft({ ...valid, events: [] })).toBe("Escolha pelo menos um evento.");
    expect(validateDraft(valid)).toBeNull();
  });
  it("confere os cabeçalhos extras", () => {
    expect(validateDraft({ ...valid, headers: [{ name: "X-A", value: "" }] })).toContain("nome e o valor");
    expect(validateDraft({ ...valid, headers: [{ name: "X-A", value: "1" }, { name: "x-a", value: "2" }] })).toContain("duas vezes");
    expect(validateDraft({ ...valid, headers: [{ name: "", value: "" }] })).toBeNull();
  });
  it("marcar e desmarcar evento", () => {
    expect(toggleEvent([], "a")).toEqual(["a"]);
    expect(toggleEvent(["a", "b"], "a")).toEqual(["b"]);
  });
  it("na edição os cabeçalhos guardados só mudam se a pessoa pedir", () => {
    const draft = draftFromIntegration(integration);
    expect(draft.replaceHeaders).toBe(false);
    expect(inputFromDraft(draft).headers).toBeUndefined();
    const trocar = inputFromDraft({ ...draft, replaceHeaders: true, headers: [{ name: " X-A ", value: "1" }, { name: "", value: "" }] });
    expect(trocar.headers).toEqual([{ name: "X-A", value: "1" }]);
    expect(inputFromDraft({ ...draft, replaceHeaders: true, headers: [] }).headers).toEqual([]);
  });
  it("na criação, envia os cabeçalhos", () => {
    expect(inputFromDraft(valid).headers).toEqual([]);
    expect(inputFromDraft({ ...valid, name: " ERP " }).name).toBe("ERP");
  });
});

describe("como conferir a assinatura", () => {
  it("o exemplo mostrado na tela gera a mesma assinatura do servidor (vetor fixo, também no teste em Go)", () => {
    const body = '{"a":1}';
    const confere = new Function("require", "Date", `${SIGNATURE_EXAMPLE}\nreturn confere;`)((name: string) => (name === "crypto" ? { createHmac, timingSafeEqual: (a: Buffer, b: Buffer) => a.equals(b) } : null), { now: () => 1700000000 * 1000 }) as
      (corpo: string, cab: Record<string, string>, segredo: string) => boolean;
    const sig = "sha256=5323d55c2564daef9e3c0d8275cb5dec83d60d95c95e9aa9742f83ce146c1609";
    expect(confere(body, { "x-hyperfleet-timestamp": "1700000000", "x-hyperfleet-signature": sig }, "whsec_exemplo")).toBe(true);
    expect(confere(body, { "x-hyperfleet-timestamp": "1700000000", "x-hyperfleet-signature": sig }, "outro")).toBe(false);
    expect(confere(body + " ", { "x-hyperfleet-timestamp": "1700000000", "x-hyperfleet-signature": sig }, "whsec_exemplo")).toBe(false);
    expect(confere(body, { "x-hyperfleet-timestamp": "1699990000", "x-hyperfleet-signature": sig }, "whsec_exemplo")).toBe(false);
  });
  it("explica os passos e cita os cabeçalhos certos", () => {
    const text = SIGNATURE_STEPS.join(" ");
    expect(text).toContain("X-Hyperfleet-Signature");
    expect(text).toContain("X-Hyperfleet-Timestamp");
    expect(text).toContain("X-Hyperfleet-Delivery");
  });
  it("mostra o corpo com recuo quando é JSON", () => {
    expect(prettyBody('{"a":1}')).toBe('{\n  "a": 1\n}');
    expect(prettyBody("texto")).toBe("texto");
    expect(prettyBody(undefined)).toBe("");
  });
});
