import { describe, expect, it } from "vitest";
import { computeBestMix, type AcquisitionOrder } from "../../lib/ops-api";

function acquisition(referencePrice: number, prices: number[]): AcquisitionOrder {
  return {
    id: "a1", code: "AQ-1", title: "Teste", unit_id: "", unit_name: "", phase: "2_quoting", priority: "normal", created_at: "2026-01-01T00:00:00Z",
    items: [{ id: "i1", part_id: "", sku: "S", name: "Peça", quantity: 2, reference_price: referencePrice }],
    quotes: prices.map((price, index) => ({ supplier_id: `s${index}`, supplier_name: `Distribuidor ${index}`, item_id: "i1", unit_price: price, lead_days: index + 1, brand_offered: "X", in_stock: true })),
    chats: [], external_supplier_token: "",
  } as unknown as AcquisitionOrder;
}

describe("melhor combinação de compra", () => {
  it("sem preço de referência não mostra economia", () => {
    const mix = computeBestMix(acquisition(0, [80, 90]));
    expect(mix.savings_item_count).toBe(0);
    expect(mix.lowest_price_mix.savings).toBe(0);
    expect(mix.lowest_price_mix.savings_pct).toBe(0);
    expect(mix.fastest_delivery_mix.savings).toBe(0);
    expect(mix.lowest_price_mix.total).toBe(160);
  });

  it("com preço de referência calcula a economia sobre os itens que o têm", () => {
    const mix = computeBestMix(acquisition(100, [80, 90]));
    expect(mix.savings_item_count).toBe(1);
    expect(mix.lowest_price_mix.savings).toBe(40);
    expect(mix.lowest_price_mix.savings_pct).toBe(20);
    expect(mix.fastest_delivery_mix.savings).toBe(40);
  });

  it("não mistura item sem referência com item que tem", () => {
    const base = acquisition(100, [80]);
    base.items.push({ id: "i2", part_id: "", sku: "T", name: "Outra", quantity: 1, reference_price: 0 });
    base.quotes.push({ supplier_id: "s0", supplier_name: "Distribuidor 0", item_id: "i2", unit_price: 500, lead_days: 1, brand_offered: "X", in_stock: true });
    const mix = computeBestMix(base);
    expect(mix.lowest_price_mix.savings).toBe(40);
    expect(mix.lowest_price_mix.total).toBe(660);
  });
});
