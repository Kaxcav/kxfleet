import { describe, expect, it } from "vitest";
import type { ExternalPortalPayload } from "../../lib/ops-api";
import {
  isSupplierQuoteOpen, QUOTE_AVAILABILITY_OPTIONS, resolveExtPortalAvailability, resolvePortalValidityDisplay,
  validateSupplierQuoteForm,
} from "./ext-portal-logic";

const NOW = new Date("2026-11-18T12:00:00Z").getTime();

function quotePortal(data: Record<string, unknown> = {}, expiresAt = ""): ExternalPortalPayload {
  return {
    token: "tok-1",
    scope: "quote_supplier",
    tenant_name: "LogSul",
    title: "Portal de cotação do fornecedor",
    subtitle: "",
    status: "",
    expires_at: expiresAt,
    requires_2fa: false,
    data,
  };
}

describe("formulário de cotação do fornecedor", () => {
  it("exibe as duas opções explícitas de disponibilidade", () => {
    expect(QUOTE_AVAILABILITY_OPTIONS.map((option) => option.label)).toEqual([
      "Tenho em estoque",
      "Sob encomenda — prazo em dias",
    ]);
  });

  it("recusa envio sem escolher a disponibilidade", () => {
    const result = validateSupplierQuoteForm({
      itemId: "item-1",
      unitPrice: "45,00",
      leadDays: "1",
      brand: "Tecfil",
      availability: "",
    });
    expect(result).toEqual({
      ok: false,
      error: "Escolha a disponibilidade do item: tenho em estoque ou sob encomenda.",
    });
  });

  it("grava em estoque com in_stock = true", () => {
    const result = validateSupplierQuoteForm({
      itemId: "item-1",
      unitPrice: "45,90",
      leadDays: "0",
      brand: "Tecfil",
      availability: "in_stock",
    });
    expect(result).toEqual({
      ok: true,
      payload: {
        item_id: "item-1",
        unit_price: 45.9,
        lead_days: 0,
        brand_offered: "Tecfil",
        in_stock: true,
        availability: "in_stock",
      },
    });
  });

  it("sob encomenda exige prazo de pelo menos 1 dia e envia in_stock = false", () => {
    expect(validateSupplierQuoteForm({
      itemId: "item-1",
      unitPrice: "45,00",
      leadDays: "0",
      brand: "Tecfil",
      availability: "on_order",
    }).ok).toBe(false);

    const ok = validateSupplierQuoteForm({
      itemId: "item-1",
      unitPrice: "45,00",
      leadDays: "5",
      brand: "Tecfil",
      availability: "on_order",
    });
    expect(ok).toEqual({
      ok: true,
      payload: {
        item_id: "item-1",
        unit_price: 45,
        lead_days: 5,
        brand_offered: "Tecfil",
        in_stock: false,
        availability: "on_order",
      },
    });
  });
});

describe("validade e encerramento do convite de cotação", () => {
  it("reconhece cotação aberta apenas nas fases 1 e 2 não canceladas", () => {
    expect(isSupplierQuoteOpen({ canceled: false, quote_open: true })).toBe(true);
    expect(isSupplierQuoteOpen({ canceled: false, quote_open: true })).toBe(true);
    expect(isSupplierQuoteOpen({ canceled: false, quote_open: false })).toBe(false);
    expect(isSupplierQuoteOpen({ canceled: true, quote_open: false })).toBe(false);
  });

  it("informa que aceita propostas enquanto a cotação estiver aberta", () => {
    expect(resolvePortalValidityDisplay(quotePortal({ quote_open: true }))).toEqual({
      kind: "text",
      text: "Este link aceita propostas enquanto a cotação estiver aberta",
    });
    expect(resolvePortalValidityDisplay(quotePortal({
      quote_open: true,
      invite_expires_at: "2026-12-18T12:00:00Z",
    }))).toEqual({
      kind: "quote_open_until",
      text: "Este link aceita propostas enquanto a cotação estiver aberta",
      expiresAt: "2026-12-18T12:00:00Z",
    });
  });

  it("mostra 'Esta cotação já foi encerrada' quando a cotação saiu da fase Cotação ou foi cancelada", () => {
    const closed = quotePortal({ canceled: false, quote_open: false });
    expect(resolveExtPortalAvailability(closed, NOW)).toMatchObject({
      unavailable: true,
      label: "Cotação encerrada",
      title: "Esta cotação já foi encerrada",
    });
    expect(resolvePortalValidityDisplay(closed)).toEqual({
      kind: "text",
      text: "Esta cotação já foi encerrada",
    });
  });
});
