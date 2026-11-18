import { describe, expect, it } from "vitest";
import type { Schema } from "../shared/api";
import type { ItemDef } from "../cadastros/template-editor/types";
import { describeChangeOperation, describeItemValue, partItemRows } from "./item-value";

type Item = Schema["ChecklistItem"];
type Def = ItemDef;

const base = (patch: Partial<Item>): Item => ({ section_code: "s", item_code: "i", answer: "ok", ...patch });
const clean = (text: string | undefined) => text?.replace(/ /g, " ");

describe("describeItemValue", () => {
  it("traduz códigos de opção em rótulos e cai para o código sem schema", () => {
    const def: Def = { code: "i", label: "I", type: "multiple_choice", options: [{ code: "a", label: "Alfa" }, { code: "b", label: "Beta" }] };
    expect(describeItemValue(base({ value_options: ["a", "b"] }), def)).toBe("Alfa, Beta");
    expect(describeItemValue(base({ value_options: ["a", "zz"] }), def)).toBe("Alfa, zz");
    expect(describeItemValue(base({ value_options: ["a"] }))).toBe("a");
  });

  it("lista apontamentos com rótulo, OK / Não OK e nota", () => {
    const def: Def = { code: "i", label: "I", type: "os_appointment", config: { appointments: [{ code: "oleo", label: "Óleo" }, { code: "freio", label: "Freio" }] } };
    const item = base({ answer: "nok", value_json: { appointments: [{ code: "oleo", ok: true }, { code: "freio", ok: false, note: "pastilha gasta" }, { code: "extra", label: "Livre", ok: false }], description: "Geral" } });
    expect(describeItemValue(item, def)).toBe("Óleo: OK; Freio: Não OK (pastilha gasta); Livre: Não OK; Descrição: Geral");
    expect(describeItemValue(base({ value_json: { appointments: [{ code: "oleo", ok: true }] } }))).toBe("oleo: OK");
  });

  it("formata números por tipo", () => {
    const of = (type: Def["type"]): Def => ({ code: "i", label: "I", type });
    expect(clean(describeItemValue(base({ value_number: 1234.5 }), of("currency")))).toBe("R$ 1.234,50");
    expect(describeItemValue(base({ value_number: 1234.567 }), of("decimal"))).toBe("1.234,567");
    expect(describeItemValue(base({ value_number: 80.5 }), of("hour_meter"))).toBe("80,5 h");
    expect(describeItemValue(base({ value_number: 120500 }), of("number"))).toBe("120.500");
    expect(describeItemValue(base({ value_number: 120500 }))).toBe("120.500");
  });

  it("formata datas em pt-BR", () => {
    const of = (type: Def["type"]): Def => ({ code: "i", label: "I", type });
    expect(describeItemValue(base({ value_text: "2026-03-09" }), of("date_only"))).toBe("09/03/2026");
    expect(describeItemValue(base({ value_text: "2026-03-09T15:30:00Z" }), of("date_time"))).toBe("09/03/2026 12:30");
    expect(describeItemValue(base({ value_text: "14:05" }), of("time_only"))).toBe("14:05");
  });

  it("usa value_text e value_number como antes e devolve undefined sem valor", () => {
    expect(describeItemValue(base({ value_text: "Tudo certo" }))).toBe("Tudo certo");
    expect(describeItemValue(base({ value_number: 0 }))).toBe("0");
    expect(describeItemValue(base({}))).toBeUndefined();
    expect(describeItemValue(base({ value_text: null, value_number: null }))).toBeUndefined();
  });

  it("não expõe valor de item mascarado e serializa objeto livre", () => {
    expect(describeItemValue(base({ masked: true, confidential: true, value_text: "segredo" }))).toBeUndefined();
    expect(describeItemValue(base({ value_json: { foo: 1 } }))).toBe('{"foo":1}');
  });

  it("part_items: resumo textual e linhas com vírgula decimal", () => {
    const json = { items: [{ description: "Filtro de óleo", quantity: 2 }, { description: " Óleo 15W40 ", quantity: 1.5, code: "OL-1" }, { description: "  ", quantity: 3 }] };
    expect(partItemRows(json)).toStrictEqual([{ description: "Filtro de óleo", quantity: "2" }, { description: "Óleo 15W40", quantity: "1,5", code: "OL-1" }]);
    expect(describeItemValue(base({ value_json: json }))).toBe("Filtro de óleo × 2; Óleo 15W40 × 1,5");
    expect(partItemRows({ items: [{ description: "X", quantity: 0.125 }] })?.[0]?.quantity).toBe("0,125");
    expect(partItemRows({ text: "a" })).toBeUndefined();
    expect(partItemRows(null)).toBeUndefined();
    expect(describeItemValue(base({ value_json: { items: [] } }))).toBeUndefined();
  });

  it("change_operation: Operação · Checklist", () => {
    expect(describeItemValue(base({ value_json: { operation: "Cavalo", checklist: "Pré-viagem" } }))).toBe("Operação: Cavalo · Checklist: Pré-viagem");
    expect(describeChangeOperation({ operation: "Cavalo", checklist: "" })).toBe("Operação: Cavalo");
    expect(describeChangeOperation({ foo: 1 })).toBeUndefined();
  });

  it("formato antigo {text} continua como texto", () => {
    expect(describeItemValue(base({ value_json: { text: "peça trocada" } }))).toBe("peça trocada");
  });
});
