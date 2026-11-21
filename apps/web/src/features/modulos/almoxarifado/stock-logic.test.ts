import { describe, expect, it } from "vitest";
import type { StockItemDetail, StockRequest, StockRequestItem } from "../../../lib/ops/stock-api";
import {
  assetInfoText, availableSteps, buildStockMovementPresignRequest, BULK_NO_SELECTION_REASON, canBulkActOnInventory,
  clampQuantity, filterInventory, formatStockFileSize, groupKanban, inventorySummary, itemStatusTone, KANBAN_COLUMNS,
  movementLabel, parseQuantity, parseWholeNonNegative, reconcileDefaults, reconcileSummary, replenishmentPayload,
  selectedInventoryItems, stockLevel, stockMovementFileProblem, streetOptions, validateEditStockItemNumbers,
  validateNewStockItemNumbers, validateStockWholeField,
} from "./stock-logic";

const item = (over: Partial<StockItemDetail>): StockItemDetail => ({
  id: "i", part_id: "p", sku: "SKU", name: "Peça", unit_id: "u1", unit_name: "U1", aisle: "", shelf: "", bin: "", abc_curve: "C",
  balance: 0, reserved: 0, minimum: 0, reorder_point: 0, unit_cost: 0, qr_code: "KX", client_code: "", kind: "new", application: "both",
  brand: "", category: "", available: 0, total_value: 0, deletable: true, ...over,
});
const reqItem = (status: StockRequestItem["status"], over: Partial<StockRequestItem> = {}): StockRequestItem => ({
  id: status, part_id: "p", sku: "S", name: "N", quantity: 2, qty_reserved: 0, qty_delivered: 0, qty_returned: 0, qty_received: 0,
  status, status_label: status, ...over,
});
const request = (kind: StockRequest["kind"], stage: StockRequest["stage"], items: StockRequestItem[]): StockRequest => ({
  id: "r", code: "SOL-1", kind, stage, unit_id: "u", unit_name: "U", notes: "", created_by_name: "", created_at: "", items, badges: [],
});

describe("informações do ativo na solicitação", () => {
  it("lista vazia ou ausente não mostra nada", () => {
    expect(assetInfoText({})).toBe("");
    expect(assetInfoText({ asset_info: [] })).toBe("");
  });
  it("junta no máximo duas informações e pula as sem valor", () => {
    const info = [{ key: "brand", label: "Marca", value: "Volvo" }, { key: "model", label: "Modelo", value: " " }, { key: "year", label: "Ano", value: "2020" }, { key: "color", label: "Cor", value: "Azul" }];
    expect(assetInfoText({ asset_info: info })).toBe("Marca: Volvo · Ano: 2020");
  });
});

describe("quadro de movimentações", () => {
  it("usa os nomes literais das três colunas", () => {
    expect(KANBAN_COLUMNS.map((c) => c.title)).toEqual(["SOLICITAÇÕES", "AG. OPERAÇÃO", "AG. CONCILIAÇÃO"]);
  });
  it("agrupa só as abertas por coluna", () => {
    const groups = groupKanban([request("service_order", "pending", []), request("transfer", "conciliation", []), request("service_order", "done", []), request("service_order", "cancelled", [])]);
    expect(groups.pending).toHaveLength(1);
    expect(groups.separation).toHaveLength(0);
    expect(groups.conciliation).toHaveLength(1);
  });
  it("libera cada passo conforme a situação dos itens", () => {
    const so = availableSteps(request("service_order", "separation", [reqItem("separating"), reqItem("unavailable")]));
    expect(so).toMatchObject({ triage: true, separate: true, deliver: false, send: false, reconcile: false, cancel: true });
    const delivered = availableSteps(request("service_order", "conciliation", [reqItem("delivered")]));
    expect(delivered).toMatchObject({ reconcile: true, cancel: false, triage: false });
    const transfer = availableSteps(request("transfer", "separation", [reqItem("separating")]));
    expect(transfer).toMatchObject({ send: true, separate: false, deliver: false });
    const inTransit = availableSteps(request("transfer", "conciliation", [reqItem("dispatched")]));
    expect(inTransit).toMatchObject({ receive: true, cancel: false });
  });
  it("tom do selo de situação", () => {
    expect(itemStatusTone("unavailable")).toBe("destructive");
    expect(itemStatusTone("received")).toBe("default");
  });
});

describe("conciliação", () => {
  const r = request("service_order", "conciliation", [reqItem("delivered", { id: "a", qty_delivered: 4 }), reqItem("delivered", { id: "b", qty_delivered: 2 }), reqItem("unavailable", { id: "c" })]);
  it("começa com tudo consumido", () => {
    expect(reconcileDefaults(r)).toEqual({ a: 0, b: 0 });
  });
  it("soma o que volta ao saldo e o que é baixa definitiva", () => {
    expect(reconcileSummary(r, { a: 1, b: 2 })).toEqual({ back: 3, used: 3 });
    expect(reconcileSummary(r, { a: 99 })).toEqual({ back: 4, used: 2 });
  });
  it("limita a quantidade devolvida", () => {
    expect(clampQuantity(9, 4)).toBe(4);
    expect(clampQuantity(-1, 4)).toBe(0);
    expect(clampQuantity(Number.NaN, 4)).toBe(0);
    expect(clampQuantity(2.9, 4)).toBe(2);
  });
});

describe("inventário", () => {
  const items = [
    item({ id: "1", sku: "A-1", name: "Pastilha", aisle: "Rua 1", shelf: "P1", balance: 10, total_value: 100, label_printed_at: "2026-01-01T00:00:00Z", kind: "new", application: "fleet", client_code: "CLI-77" }),
    item({ id: "2", sku: "B-1", name: "Filtro de óleo", balance: 2, total_value: 40, kind: "scrap", application: "operational", unit_id: "u2" }),
    item({ id: "3", sku: "C-1", name: "Correia", aisle: "Rua 2", balance: 0, total_value: 0, brand: "Gates" }),
  ];
  it("calcula os indicadores do recorte", () => {
    expect(inventorySummary(items)).toEqual({ total: 3, value: 140, withoutLocation: 1, withoutLabel: 2 });
    expect(inventorySummary([])).toEqual({ total: 0, value: 0, withoutLocation: 0, withoutLabel: 0 });
  });
  it("filtra por tipo, aplicação, rua, unidade e etiqueta", () => {
    expect(filterInventory(items, { kind: "scrap" }).map((i) => i.id)).toEqual(["2"]);
    expect(filterInventory(items, { application: "fleet" }).map((i) => i.id)).toEqual(["1"]);
    expect(filterInventory(items, { street: "Rua 2" }).map((i) => i.id)).toEqual(["3"]);
    expect(filterInventory(items, { unitId: "u2" }).map((i) => i.id)).toEqual(["2"]);
    expect(filterInventory(items, { label: "printed" }).map((i) => i.id)).toEqual(["1"]);
    expect(filterInventory(items, { label: "never" }).map((i) => i.id)).toEqual(["2", "3"]);
  });
  it("busca sem acento e por código do cliente", () => {
    expect(filterInventory(items, { search: "oleo" }).map((i) => i.id)).toEqual(["2"]);
    expect(filterInventory(items, { search: "cli-77" }).map((i) => i.id)).toEqual(["1"]);
    expect(filterInventory(items, { search: "gates" }).map((i) => i.id)).toEqual(["3"]);
  });
  it("lista as ruas existentes", () => {
    expect(streetOptions(items)).toEqual(["Rua 1", "Rua 2"]);
  });
  it("situação do saldo", () => {
    expect(stockLevel({ balance: 2, minimum: 5, reorder_point: 8 })).toBe("below");
    expect(stockLevel({ balance: 7, minimum: 5, reorder_point: 8 })).toBe("reorder");
    expect(stockLevel({ balance: 9, minimum: 5, reorder_point: 8 })).toBe("safe");
    expect(stockLevel({ balance: 0, minimum: 0, reorder_point: 0 })).toBe("safe");
  });
  it("recusa saldo inicial, estoque mínimo e ponto de reposição negativos com aviso", () => {
    expect(validateStockWholeField("-4", "O saldo inicial")).toBe("O saldo inicial não pode ser negativo.");
    expect(validateStockWholeField("0", "O saldo inicial")).toBeUndefined();
    expect(validateStockWholeField("1,5", "O saldo inicial")).toMatch(/inteiro/);
    expect(validateNewStockItemNumbers({ minimum: "0", reorder: "0", initial: "-4" })).toEqual(["O saldo inicial não pode ser negativo."]);
    expect(validateEditStockItemNumbers({ minimum: "-1", reorder: "0" })).toEqual(["O estoque mínimo não pode ser negativo."]);
    expect(parseWholeNonNegative("-4")).toBeNaN();
    expect(parseWholeNonNegative("10")).toBe(10);
  });
  it("só habilita ações em lote quando há item visível marcado e informa o motivo", () => {
    expect(BULK_NO_SELECTION_REASON).toBe("Marque pelo menos um item");
    expect(canBulkActOnInventory(0)).toBe(false);
    expect(canBulkActOnInventory(1)).toBe(true);
    expect(selectedInventoryItems(items, ["fantasma"])).toEqual([]);
    expect(selectedInventoryItems(items, ["2"]).map((i) => i.id)).toEqual(["2"]);
  });
});

describe("reposição", () => {
  it("interpreta a quantidade digitada", () => {
    expect(parseQuantity("12")).toBe(12);
    expect(parseQuantity("")).toBe(0);
    expect(parseQuantity("-3")).toBe(0);
    expect(parseQuantity("abc")).toBe(0);
  });
  it("só leva para a compra as linhas com quantidade, juntando a mesma peça", () => {
    expect(replenishmentPayload([{ part_id: "a", quantity: 3 }, { part_id: "b", quantity: 0 }, { part_id: "a", quantity: 2 }])).toEqual([{ part_id: "a", quantity: 5 }]);
  });
});

describe("histórico", () => {
  it("nomeia a movimentação em português", () => {
    expect(movementLabel({ kind: "out", stage: "delivered" })).toBe("Entrega");
    expect(movementLabel({ kind: "adjust", stage: "entry" })).toBe("Ajuste de inventário");
  });
});

describe("anexos das movimentações", () => {
  it("confere tipo, tamanho e limite de 4 arquivos por movimentação", () => {
    expect(stockMovementFileProblem({ type: "image/jpeg", size: 1000 }, 0)).toBeUndefined();
    expect(stockMovementFileProblem({ type: "image/png", size: 2048 }, 2)).toBeUndefined();
    expect(stockMovementFileProblem({ type: "image/webp", size: 4096 }, 3)).toBeUndefined();
    expect(stockMovementFileProblem({ type: "application/pdf", size: 10 * 1024 * 1024 }, 3)).toBeUndefined();
    expect(stockMovementFileProblem({ type: "text/plain", size: 100 }, 0)).toBe("Envie uma imagem (JPG, PNG ou WebP) ou um PDF.");
    expect(stockMovementFileProblem({ type: "application/pdf", size: 0 }, 0)).toBe("O arquivo está vazio.");
    expect(stockMovementFileProblem({ type: "application/pdf", size: 10 * 1024 * 1024 + 1 }, 0)).toBe("O arquivo passa de 10 MB. Envie um menor.");
    expect(stockMovementFileProblem({ type: "image/png", size: 500 }, 4)).toContain("até 4 arquivos");
  });

  it("formata o tamanho do anexo e monta o pedido de URL assinada", () => {
    expect(formatStockFileSize(512)).toBe("1 KB");
    expect(formatStockFileSize(2 * 1024 * 1024)).toBe("2,0 MB");

    const longName = `${"nf".repeat(70)}.pdf`;
    expect(
      buildStockMovementPresignRequest([
        { file: { type: "application/pdf", size: 1200, name: "nota-fiscal.pdf" }, sha256: "ab".repeat(32) },
        { file: { type: "image/jpeg", size: 800, name: longName }, sha256: "cd".repeat(32) },
      ]),
    ).toEqual({
      files: [
        { content_type: "application/pdf", bytes: 1200, sha256: "ab".repeat(32), name: "nota-fiscal.pdf" },
        { content_type: "image/jpeg", bytes: 800, sha256: "cd".repeat(32), name: longName.slice(0, 120) },
      ],
    });
  });
});
