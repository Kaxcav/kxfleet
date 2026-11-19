import { describe, expect, it } from "vitest";
import { OpsHttpError } from "../../../lib/ops-api";
import type { PartCatalogItem, PartRequestRow } from "../../../lib/ops/parts-api";
import {
  addListLine, allowedRequestActions, buildListBody, buildPartBody, buildRejectBody, canOfferPartDelete, canSaveColumns,
  columnsStorageKey, DEFAULT_COLUMNS, describeUsage, emptyListForm, emptyPartForm, filterByTitle, filterParts,
  filterRequests, formatPartCost, loadColumns, normalizeColumns, parsePartCost, parsePartRequestQuantity, partErrorText,
  partToForm, removeListLine, requestHistory, saveColumns, selectAllColumns, setListLineQuantity, toggleColumn,
  validateListForm, validatePartForm, validatePartRequestQuantity, validateRejectReason, validateTitle,
  type KeyValueStorage,
} from "./pecas-logic";

const part = (over: Partial<PartCatalogItem>): PartCatalogItem => ({
  id: "1", sku: "FL-001", name: "Pastilha de freio", category: "Freios", brand: "Fras-le", unit_cost: 10, sla_hours: 0,
  supplier_name: "", abc_curve: "C", nc_category_code: "", ...over,
});
const request = (over: Partial<PartRequestRow>): PartRequestRow => ({
  id: "r", code: "PP-1", part_id: "1", part_name: "x", part_sku: "s", vehicle_id: "v", vehicle_plate: "AAA0A00", unit_id: "", unit_name: "",
  quantity: 1, unit_cost: 1, total_cost: 1, status: "pending", created_at: "2026-01-01T00:00:00Z",
  approved_by_name: "", approved_at: "", rejected_by_name: "", rejected_at: "", rejection_reason: "", received_by_name: "", received_at: "", ...over,
});
function memory(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); } };
}

describe("busca de peças", () => {
  const parts = [part({}), part({ id: "2", sku: "OL-9", name: "Óleo", category: "Lubrificantes", brand: "Mobil" })];
  it("acha por nome, SKU, marca e categoria, sem acento nem caixa", () => {
    expect(filterParts(parts, "oleo").map((p) => p.id)).toEqual(["2"]);
    expect(filterParts(parts, "fl-0").map((p) => p.id)).toEqual(["1"]);
    expect(filterParts(parts, "MOBIL").map((p) => p.id)).toEqual(["2"]);
    expect(filterParts(parts, "freios").map((p) => p.id)).toEqual(["1"]);
  });
  it("busca vazia devolve tudo e sem acerto devolve nada", () => {
    expect(filterParts(parts, "  ")).toHaveLength(2);
    expect(filterParts(parts, "zzz")).toHaveLength(0);
  });
  it("filtra listas pelo título", () => {
    expect(filterByTitle([{ title: "Cavalo Geral" }, { title: "Carreta" }], "cavalo")).toHaveLength(1);
  });
});

describe("colunas escolhidas", () => {
  it("normaliza: só conhecidas, sem repetir, na ordem do cadastro; vazio volta ao padrão", () => {
    expect(normalizeColumns(["brand", "sku", "sku", "x"])).toEqual(["sku", "brand"]);
    expect(normalizeColumns([])).toEqual([...DEFAULT_COLUMNS]);
    expect(normalizeColumns("lixo")).toEqual([...DEFAULT_COLUMNS]);
  });
  it("alterna, seleciona tudo e exige ao menos uma", () => {
    expect(toggleColumn(["sku", "name"], "name")).toEqual(["sku"]);
    expect(toggleColumn(["sku"], "brand")).toEqual(["sku", "brand"]);
    expect(selectAllColumns()).toHaveLength(9);
    expect(canSaveColumns([])).toBe(false);
    expect(canSaveColumns(["sku"])).toBe(true);
  });
  it("guarda e lê por empresa e usuário", () => {
    const storage = memory();
    const key = columnsStorageKey("t1", "u1");
    expect(saveColumns(storage, key, ["sku", "brand"])).toBe(true);
    expect(loadColumns(storage, key)).toEqual(["sku", "brand"]);
    expect(loadColumns(storage, columnsStorageKey("t1", "u2"))).toEqual([...DEFAULT_COLUMNS]);
  });
  it("não guarda lista vazia e tolera valor quebrado", () => {
    const storage = memory();
    const key = columnsStorageKey("t", "u");
    expect(saveColumns(storage, key, [])).toBe(false);
    expect(storage.data.size).toBe(0);
    storage.setItem(key, "{quebrado");
    expect(loadColumns(storage, key)).toEqual([...DEFAULT_COLUMNS]);
    expect(loadColumns(undefined, key)).toEqual([...DEFAULT_COLUMNS]);
  });
});

describe("formulário de peça", () => {
  it("valida obrigatórios e números", () => {
    expect(validatePartForm(emptyPartForm())).toMatch(/SKU/);
    expect(validatePartForm({ ...emptyPartForm(), sku: "A" })).toMatch(/nome/);
    expect(validatePartForm({ ...emptyPartForm(), sku: "A", name: "B", unit_cost: "-1" })).toMatch(/custo/);
    expect(validatePartForm({ ...emptyPartForm(), sku: "A", name: "B", sla_hours: "1,5" })).toMatch(/prazo/);
    expect(validatePartForm({ ...emptyPartForm(), sku: "A", name: "B", unit_cost: "12,50" })).toBeUndefined();
  });
  it("monta o corpo com texto aparado, vírgula decimal e categoria padrão", () => {
    expect(buildPartBody({ ...emptyPartForm(), sku: " A ", name: " B ", unit_cost: "12,5", sla_hours: "24", abc_curve: "A" })).toEqual({
      sku: "A", name: "B", category: "Geral", brand: "", unit_cost: 12.5, sla_hours: 24, supplier_name: "", abc_curve: "A", nc_category_code: "",
    });
    expect(buildPartBody({ ...emptyPartForm(), sku: "A", name: "B", unit_cost: "1.234,56" }).unit_cost).toBe(1234.56);
  });
  it("abre custo unitário com duas casas e vírgula (ex.: 45.9 -> 45,90) e aceita vírgula na gravação", () => {
    expect(formatPartCost(45.9)).toBe("45,90");
    expect(formatPartCost(0)).toBe("0,00");
    expect(partToForm(part({ unit_cost: 45.9 })).unit_cost).toBe("45,90");
    expect(parsePartCost("45,90")).toBe(45.9);
    expect(parsePartCost("1.234,50")).toBe(1234.5);
    expect(Number.isNaN(parsePartCost("45,9,1"))).toBe(true);
  });
  it("preserva a mensagem de SKU duplicado vinda do servidor sem vazar erro SQL", () => {
    expect(partErrorText(new OpsHttpError("Já existe uma peça com o SKU FLT_001.", 409), "Não foi possível salvar a peça."))
      .toBe("Já existe uma peça com o SKU FLT_001.");
    expect(partErrorText(new OpsHttpError("pq: duplicate key value violates unique constraint", 500), "Não foi possível salvar a peça."))
      .not.toMatch(/pq:|unique constraint/);
  });
});

describe("uso da peça", () => {
  const free = { requests: 0, stock_items: 0, acquisition_items: 0, part_lists: 0, plan_items: 0, in_use: false };
  it("descreve o que usa e só oferece excluir quando livre", () => {
    expect(describeUsage({ ...free, requests: 1, part_lists: 2, in_use: true })).toEqual(["1 pedido de peça", "2 listas de peças"]);
    expect(describeUsage(free)).toEqual([]);
    expect(canOfferPartDelete(free)).toBe(true);
    expect(canOfferPartDelete({ ...free, in_use: true })).toBe(false);
    expect(canOfferPartDelete(undefined)).toBe(false);
  });
});

describe("listas de peças", () => {
  it("valida título, peça repetida e quantidade", () => {
    expect(validateTitle(" ")).toBeDefined();
    expect(validateListForm(emptyListForm())).toMatch(/título/);
    const base = { ...emptyListForm(), title: "L" };
    expect(validateListForm(base)).toBeUndefined();
    expect(validateListForm({ ...base, lines: [{ part_id: "1", quantity: "0" }] })).toMatch(/quantidade/);
    expect(validateListForm({ ...base, lines: [{ part_id: "1", quantity: "1.5" }] })).toMatch(/quantidade/);
    expect(validateListForm({ ...base, lines: [{ part_id: "1", quantity: "1" }, { part_id: "1", quantity: "2" }] })).toMatch(/mais de uma vez/);
  });
  it("edita as linhas sem repetir peça", () => {
    let lines = addListLine([], "1");
    lines = addListLine(lines, "1");
    lines = addListLine(lines, "2");
    expect(lines).toHaveLength(2);
    lines = setListLineQuantity(lines, "2", "5");
    expect(lines[1]).toEqual({ part_id: "2", quantity: "5" });
    expect(removeListLine(lines, "1")).toEqual([{ part_id: "2", quantity: "5" }]);
  });
  it("monta o corpo com quantidades numéricas", () => {
    expect(buildListBody({ title: " Cavalo ", kind: "carreta", lines: [{ part_id: "1", quantity: "3" }] })).toEqual({
      title: "Cavalo", kind: "carreta", items: [{ part_id: "1", quantity: 3 }],
    });
  });
});

describe("pedidos de peça", () => {
  it("transições permitidas por situação", () => {
    expect(allowedRequestActions("pending")).toEqual(["approve", "reject"]);
    expect(allowedRequestActions("approved")).toEqual(["receive"]);
    expect(allowedRequestActions("rejected")).toEqual([]);
    expect(allowedRequestActions("received")).toEqual([]);
  });
  it("filtra por situação", () => {
    const list = [request({ id: "a" }), request({ id: "b", status: "approved" })];
    expect(filterRequests(list, "approved").map((r) => r.id)).toEqual(["b"]);
    expect(filterRequests(list, undefined)).toHaveLength(2);
  });
  it("exige motivo na rejeição e monta o corpo", () => {
    expect(validateRejectReason("  ")).toBeDefined();
    expect(validateRejectReason("Sem verba")).toBeUndefined();
    expect(buildRejectBody(" Sem verba ")).toEqual({ reason: "Sem verba" });
  });
  it("histórico em ordem, só do que houve", () => {
    expect(requestHistory(request({}))).toEqual([]);
    const done = request({ status: "received", approved_at: "a", approved_by_name: "Ana", received_at: "b", received_by_name: "Beto" });
    expect(requestHistory(done).map((row) => row.verb)).toEqual(["Aprovada", "Recebida"]);
    expect(requestHistory(request({ status: "rejected", rejected_at: "c", rejected_by_name: "Cris" }))[0]?.by).toBe("Cris");
  });
  it("recusa quantidade 0, negativa ou vazia no pedido de peça com aviso claro", () => {
    expect(validatePartRequestQuantity("0")).toBe("A quantidade mínima é 1.");
    expect(validatePartRequestQuantity("-3")).toBe("A quantidade mínima é 1.");
    expect(validatePartRequestQuantity("")).toMatch(/mínimo 1/);
    expect(validatePartRequestQuantity("2,5")).toMatch(/inteiro/);
    expect(validatePartRequestQuantity("1")).toBeUndefined();
    expect(parsePartRequestQuantity("0")).toBeNaN();
    expect(parsePartRequestQuantity("3")).toBe(3);
  });
});
