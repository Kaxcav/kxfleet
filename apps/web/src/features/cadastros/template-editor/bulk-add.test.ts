import { describe, expect, it } from "vitest";
import { addBulkItems, buildBulkItems, DEFAULT_BULK_MODEL, MAX_BULK_LINES, parseBulkText, stripListMarker, type BulkModel } from "./bulk-add";
import { flatItems, fromSchema, validationMessage } from "./schema";
import type { EditableSchema } from "./types";

describe("stripListMarker", () => {
  it.each([
    ["1. Freio", "Freio"],
    ["12) Freio", "Freio"],
    ["- Freio", "Freio"],
    ["– Freio", "Freio"],
    ["• Freio", "Freio"],
    ["•Freio", "Freio"],
    ["* Freio", "Freio"],
    ["a) Freio", "Freio"],
    ["B) Freio", "Freio"],
    ["- 1. Freio", "Freio"],
    ["   Freio   ", "Freio"],
  ])("%s -> %s", (input, expected) => expect(stripListMarker(input)).toBe(expected));

  it("não mexe em texto que só parece marcador", () => {
    expect(stripListMarker("1.2 mm de folga")).toBe("1.2 mm de folga");
    expect(stripListMarker("-5 graus")).toBe("-5 graus");
    expect(stripListMarker("a pressão está ok?")).toBe("a pressão está ok?");
    expect(stripListMarker("Pneus 1) dianteiros")).toBe("Pneus 1) dianteiros");
  });
});

describe("parseBulkText", () => {
  it("ignora linhas vazias, apara espaços e tira marcadores, em qualquer quebra de linha", () => {
    const parsed = parseBulkText("1. Freio de serviço\r\n\r\n  - Luz de freio  \n•\tBuzina \t funcionando\n   \na) Retrovisor\r");
    expect(parsed.error).toBeUndefined();
    expect(parsed.labels).toStrictEqual(["Freio de serviço", "Luz de freio", "Buzina funcionando", "Retrovisor"]);
  });

  it("linha só com marcador some", () => {
    expect(parseBulkText("-\n•\n1.\nFreio").labels).toStrictEqual(["Freio"]);
  });

  it("aceita exatamente 200 linhas e recusa 201 com mensagem clara", () => {
    const lines = (n: number) => Array.from({ length: n }, (_, i) => `Questão ${i + 1}`).join("\n");
    expect(parseBulkText(lines(MAX_BULK_LINES)).labels).toHaveLength(200);
    const over = parseBulkText(lines(MAX_BULK_LINES + 1));
    expect(over.labels).toStrictEqual([]);
    expect(over.error).toContain("201 linhas");
    expect(over.error).toContain("200");
  });

  it("linhas vazias não contam para o limite", () => {
    const text = Array.from({ length: 200 }, (_, i) => `Q${i}\n\n`).join("");
    expect(parseBulkText(text).labels).toHaveLength(200);
  });

  it("recusa linha grande demais", () => {
    expect(parseBulkText(`Ok\n${"x".repeat(501)}`).error).toContain("questão 2");
  });

  it("texto vazio não cria nada", () => {
    expect(parseBulkText("  \n \n")).toStrictEqual({ labels: [] });
  });
});

describe("buildBulkItems", () => {
  const model = (patch: Partial<BulkModel>): BulkModel => ({ ...DEFAULT_BULK_MODEL, ...patch });

  it("Sim – Não por padrão: opções Sim e Não, obrigatória, sem atenção", () => {
    const [item] = buildBulkItems(["Freio de serviço"], DEFAULT_BULK_MODEL, []);
    expect(item?.def).toMatchObject({ code: "freio_de_servico", label: "Freio de serviço", type: "single_choice", required: true });
    expect(item?.def.options).toStrictEqual([{ code: "sim", label: "Sim" }, { code: "nao", label: "Não" }]);
    expect(item?.def.photo_required_on_nok).toBe(false);
  });

  it("opção de atenção Não ou Sim, com foto se reprovado", () => {
    const no = buildBulkItems(["A"], model({ attention: "no", photoOnFail: true }), [])[0]?.def;
    expect(no?.options).toStrictEqual([{ code: "sim", label: "Sim" }, { code: "nao", label: "Não", attention: true }]);
    expect(no?.photo_required_on_nok).toBe(true);
    const yes = buildBulkItems(["A"], model({ attention: "yes", photoOnFail: true }), [])[0]?.def;
    expect(yes?.options).toStrictEqual([{ code: "sim", label: "Sim", attention: true }, { code: "nao", label: "Não" }]);
  });

  it("sem opção de atenção não exige foto (não há o que reprovar)", () => {
    expect(buildBulkItems(["A"], model({ attention: "none", photoOnFail: true }), [])[0]?.def.photo_required_on_nok).toBe(false);
  });

  it("OK / Não OK respeita a foto se reprovado; opcional respeita obrigatória", () => {
    const def = buildBulkItems(["A"], model({ type: "ok_nok", photoOnFail: true, required: false }), [])[0]?.def;
    expect(def).toMatchObject({ type: "ok_nok", required: false, photo_required_on_nok: true });
    expect(def?.options).toBeUndefined();
  });

  it("tipos sem resultado Não OK não carregam campos de reprovação nem opções", () => {
    const def = buildBulkItems(["Observações"], model({ type: "text", photoOnFail: true }), [])[0]?.def;
    expect(def).toMatchObject({ type: "text", code: "observacoes" });
    expect(def?.options).toBeUndefined();
    expect(def?.severity).toBeUndefined();
    expect(def?.photo_required_on_nok).toBeUndefined();
  });

  it("códigos únicos: entre si e contra os que já existem", () => {
    const items = buildBulkItems(["Freio", "Freio", "Luz", "???"], DEFAULT_BULK_MODEL, ["luz"]);
    expect(items.map((item) => item.def.code)).toStrictEqual(["freio", "freio_2", "luz_2", ""]);
    expect(new Set(items.map((item) => item.id)).size).toBe(4);
  });
});

describe("addBulkItems", () => {
  const form = () => fromSchema({
    sections: [
      { code: "a", label: "A", items: [{ code: "freio", label: "Freio", type: "ok_nok" }] },
      { code: "b", label: "B", items: [{ code: "", label: "", type: "ok_nok_na", required: true }] },
    ],
  } as unknown as EditableSchema).sections;

  it("coloca as questões ao fim da seção escolhida", () => {
    const sections = form();
    const result = addBulkItems(sections, sections[0]?.id ?? "", ["Freio", "Luz"], DEFAULT_BULK_MODEL);
    expect(result?.created).toBe(2);
    expect(result?.sections[0]?.items.map((item) => item.def.code)).toStrictEqual(["freio", "freio_2", "luz"]);
    expect(result?.firstItemId).toBe(result?.sections[0]?.items[1]?.id);
    expect(result?.sections[1]).toBe(sections[1]);
  });

  it("a questão vazia que nasce com a seção sai; questão preenchida fica", () => {
    const sections = form();
    const result = addBulkItems(sections, sections[1]?.id ?? "", ["Luz"], DEFAULT_BULK_MODEL);
    expect(result?.sections[1]?.items).toHaveLength(1);
    expect(result?.sections[1]?.items[0]?.def.label).toBe("Luz");
  });

  it("o resultado é um formulário sem pendências", () => {
    const sections = form();
    const result = addBulkItems(sections, sections[0]?.id ?? "", ["Luz", "Buzina"], { ...DEFAULT_BULK_MODEL, attention: "no", photoOnFail: true });
    expect(validationMessage((result?.sections ?? []).slice(0, 1))).toBeUndefined();
    expect(flatItems(result?.sections ?? [])).toHaveLength(4); // 1 da seção A + 2 novas + a vazia da seção B
  });

  it("não faz nada sem nomes ou com seção inexistente", () => {
    const sections = form();
    expect(addBulkItems(sections, sections[0]?.id ?? "", [], DEFAULT_BULK_MODEL)).toBeUndefined();
    expect(addBulkItems(sections, "nao-existe", ["A"], DEFAULT_BULK_MODEL)).toBeUndefined();
  });
});
