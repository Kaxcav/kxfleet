import { describe, expect, it } from "vitest";
import { ITEM_TYPE_GROUPS } from "./item-type-meta";
import { changeItemType, draftSaveMessage, fromSchema, listProblems, patchConfig, patchItem, sanitizeJumps, toSchema, validationMessage } from "./schema";
import type { ItemDef, ItemType, EditableSchema } from "./types";

const allTypes = ITEM_TYPE_GROUPS.flatMap((group) => group.types.map((t) => t.value));

function defFor(type: ItemType, index: number): ItemDef {
  const base: ItemDef = { code: `i_${type}`, label: `Item ${type}`, type, required: index % 2 === 0, source_key: `src-${index}` };
  switch (type) {
    case "ok_nok":
    case "ok_nok_na":
      return { ...base, severity: "high", nc_category_code: "freio", photo_required_on_nok: true, blocks_vehicle_on_nok: true, help_text: "Ajuda" };
    case "single_choice":
      return { ...base, options: [{ code: "sim", label: "Sim", source_key: "s1" }, { code: "nao", label: "Não", attention: true, next_item_code: "$end" }], update_custom_field_code: "odometer_km" };
    case "dropdown":
      return { ...base, options: [{ code: "a", label: "A" }], config: { link_label: "Manual", link_url: "https://x.test" } };
    case "multiple_choice":
      return { ...base, options: [{ code: "a", label: "A", attention: true }, { code: "b", label: "B" }] };
    case "text":
      return { ...base, confidential: true, classification: "PII_ART5", config: { min_length: 2, max_length: 20 } };
    case "date_only":
      return { ...base, config: { block_past_date: true, limit_days: 30 } };
    case "photo":
      return { ...base, config: { media_limit: 3, photo_guide: "light_front", guide_image_url: "https://x.test/g.png" } };
    case "rating":
      return { ...base, config: { rating_format: "emoji", rating_left_label: "Ruim", rating_right_label: "Ótimo" } };
    case "os_category":
      return { ...base, config: { use_as_block: true, fixed_category_code: "freio", resolution: true, asset_ref_item_code: "i_text" } };
    case "os_appointment":
      return { ...base, config: { appointments: [{ code: "ap1", label: "Óleo", critical: true, source_key: "x" }], allow_dynamic_appointments: true, note_required_on_nok: true, description_enabled: true } };
    case "part_items":
      return { ...base, config: { part_list_code: "pecas", part_search: true } };
    default:
      return base;
  }
}

function fullSchema(): EditableSchema {
  const half = Math.ceil(allTypes.length / 2);
  return {
    sections: [
      { code: "s1", label: "Primeira", items: allTypes.slice(0, half).map((t, i) => defFor(t, i)) },
      { code: "s2", label: "Segunda", items: allTypes.slice(half).map((t, i) => defFor(t, i + half)) },
    ],
    settings: { description: "Gov", usage: "internal", asset_kinds: ["truck"], only_online: true, time_periods: [{ week_day: "monday", hours: [{ from: "08:00", to: "18:00" }] }], source_system: "rabbot", source_version: 3 },
  } as unknown as EditableSchema;
}

describe("round-trip fromSchema -> toSchema", () => {
  it("cobre todos os tipos do contrato", () => {
    const covered = new Set(fullSchema().sections.flatMap((s) => s.items.map((i) => i.type)));
    expect(covered.size).toBe(allTypes.length);
    expect(allTypes).toHaveLength(30);
  });

  it("devolve o schema profundamente igual, sem perder settings nem campos que a tela não edita", () => {
    const original = fullSchema();
    const copy = structuredClone(original);
    const result = toSchema(fromSchema(original));
    expect(result).toStrictEqual(copy);
    expect(original).toStrictEqual(copy);
  });

  it("preserva campos desconhecidos de seção, item e raiz", () => {
    const original = { future: 1, sections: [{ code: "s", label: "S", color: "red", items: [{ code: "a", label: "A", type: "ok_nok", novo: { x: 1 } }] }] } as unknown as EditableSchema;
    expect(toSchema(fromSchema(original))).toStrictEqual(structuredClone(original));
  });

  it("template antigo só com os 6 tipos originais não ganha chaves novas", () => {
    const old: EditableSchema = { sections: [{ code: "s", label: "S", items: (["ok_nok", "ok_nok_na", "number", "text", "photo", "signature"] as const).map((type) => ({ code: type, label: type, type, required: true })) }] };
    const out = toSchema(fromSchema(old));
    expect(out).toStrictEqual(old);
    expect(JSON.stringify(out)).not.toContain("undefined");
  });
});

describe("edição sem emitir chaves vazias", () => {
  it("patchItem remove undefined, string vazia e array vazio, mantendo code/label e false", () => {
    const def = patchItem({ code: "a", label: "A", type: "ok_nok", help_text: "x", options: [{ code: "o", label: "O" }] }, { help_text: "", options: [], label: "", required: false });
    expect(def).toStrictEqual({ code: "a", label: "", type: "ok_nok", required: false });
  });

  it("patchConfig remove o config quando fica vazio", () => {
    const def = patchConfig({ code: "a", label: "A", type: "text", config: { min_length: 1 } }, { min_length: undefined });
    expect("config" in def).toBe(false);
  });
});

describe("troca de tipo", () => {
  it("limpa opções, config, saltos de opção e campos de NC que não pertencem ao tipo novo", () => {
    const def: ItemDef = { code: "a", label: "A", type: "single_choice", severity: "high", nc_category_code: "x", options: [{ code: "o", label: "O", attention: true, next_item_code: "$end" }], config: { link_label: "l" }, update_custom_field_code: "odometer_km", confidential: true, classification: "PII_ART5" };
    const toMulti = changeItemType(def, "multiple_choice");
    expect(toMulti.options).toStrictEqual([{ code: "o", label: "O", attention: true }]);
    expect(toMulti.config).toBeUndefined();
    expect(toMulti.update_custom_field_code).toBeUndefined();
    expect(toMulti.confidential).toBeUndefined();
    const toNumber = changeItemType(def, "number");
    expect(toNumber.options).toBeUndefined();
    expect(toNumber.severity).toBeUndefined();
    expect(toNumber.nc_category_code).toBeUndefined();
    expect(toNumber.update_custom_field_code).toBe("odometer_km");
    expect(toNumber.confidential).toBe(true);
  });

  it("ao virar Sim – Não sem opções, cria “Sim” e “Não” com atenção desligada e códigos distintos", () => {
    const def = changeItemType({ code: "a", label: "A", type: "ok_nok" }, "single_choice");
    expect(def.options).toStrictEqual([{ code: "sim", label: "Sim" }, { code: "nao", label: "Não" }]);
    expect(def.options?.some((option) => option.attention === true)).toBe(false);
  });

  it("não sobrescreve opções que já existem nem cria opções em outros tipos", () => {
    const withOptions: ItemDef = { code: "a", label: "A", type: "dropdown", options: [{ code: "x", label: "X" }] };
    expect(changeItemType(withOptions, "single_choice").options).toStrictEqual([{ code: "x", label: "X" }]);
    expect(changeItemType({ code: "a", label: "A", type: "ok_nok" }, "dropdown").options).toBeUndefined();
    expect(changeItemType({ code: "a", label: "A", type: "ok_nok" }, "multiple_choice").options).toBeUndefined();
  });
});

describe("saltos ao reordenar/remover", () => {
  const build = (): ReturnType<typeof fromSchema>["sections"] => fromSchema({
    sections: [{ code: "s", label: "S", items: [
      { code: "a", label: "A", type: "single_choice", next_item_code: "c", options: [{ code: "x", label: "X", next_item_code: "b" }, { code: "y", label: "Y", next_item_code: "$end" }] },
      { code: "b", label: "B", type: "ok_nok" },
      { code: "c", label: "C", type: "ok_nok" },
    ] }],
  }).sections;

  it("mantém saltos válidos", () => {
    const sections = build();
    expect(sanitizeJumps(sections)).toStrictEqual({ sections, cleared: [] });
    expect(validationMessage(sections)).toBeUndefined();
  });

  it("limpa e sinaliza saltos que passam a apontar para trás", () => {
    const sections = build();
    const section = sections[0];
    const items = section?.items ?? [];
    const [a, b, c] = items;
    if (!section || !a || !b || !c) throw new Error("fixture");
    // move "a" para o fim: b e c passam a vir antes dele
    const reordered = [{ ...section, items: [b, c, a] }];
    const { sections: clean, cleared } = sanitizeJumps(reordered);
    expect(cleared).toHaveLength(2);
    expect(cleared[0]).toContain("“A”");
    const cleanA = clean[0]?.items[2]?.def;
    expect(cleanA?.next_item_code).toBeUndefined();
    expect(cleanA?.options).toStrictEqual([{ code: "x", label: "X" }, { code: "y", label: "Y", next_item_code: "$end" }]);
    expect(validationMessage(clean)).toBeUndefined();
  });

  it("limpa saltos para item removido", () => {
    const sections = build();
    const section = sections[0];
    if (!section) throw new Error("fixture");
    const withoutC = [{ ...section, items: section.items.filter((i) => i.def.code !== "c") }];
    const { sections: clean, cleared } = sanitizeJumps(withoutC);
    expect(cleared).toHaveLength(1);
    expect(clean[0]?.items[0]?.def.next_item_code).toBeUndefined();
  });
});

describe("validationMessage", () => {
  const one = (items: ItemDef[]) => fromSchema({ sections: [{ code: "s", label: "S", items }] }).sections;

  it("exige opções e códigos únicos citando o item", () => {
    expect(validationMessage(one([{ code: "a", label: "Cor", type: "single_choice" }]))).toBe("Item “Cor”: adicione pelo menos uma opção.");
    expect(validationMessage(one([{ code: "a", label: "Cor", type: "dropdown", options: [{ code: "x", label: "X" }, { code: "x", label: "Y" }] }]))).toContain("repetido");
  });

  it("recusa salto para trás, para inexistente e por opção em múltipla escolha", () => {
    const back = one([{ code: "a", label: "A", type: "ok_nok" }, { code: "b", label: "B", type: "ok_nok", next_item_code: "a" }]);
    expect(validationMessage(back)).toContain("não vem depois");
    const missing = one([{ code: "a", label: "A", type: "ok_nok", next_item_code: "zzz" }]);
    expect(validationMessage(missing)).toContain("não existe");
    const multi = one([{ code: "a", label: "A", type: "multiple_choice", options: [{ code: "x", label: "X", next_item_code: "$end" }] }]);
    expect(validationMessage(multi)).toContain("múltipla escolha");
  });

  it("exige apontamentos, min <= max e no máximo um intro e um conclusion", () => {
    expect(validationMessage(one([{ code: "a", label: "A", type: "os_appointment" }]))).toContain("apontamento");
    expect(validationMessage(one([{ code: "a", label: "A", type: "os_appointment", config: { allow_dynamic_appointments: true } }]))).toBeUndefined();
    expect(validationMessage(one([{ code: "a", label: "A", type: "text", config: { min_length: 9, max_length: 3 } }]))).toContain("mínimo");
    expect(validationMessage(one([{ code: "a", label: "A", type: "intro" }, { code: "b", label: "B", type: "intro" }]))).toContain("Introdução");
    expect(validationMessage(one([{ code: "a", label: "A", type: "conclusion" }, { code: "b", label: "B", type: "conclusion" }]))).toContain("Conclusão");
  });

  it("os_category como bloco exige categoria existente e proíbe opções", () => {
    expect(validationMessage(one([{ code: "a", label: "A", type: "os_category", config: { use_as_block: true } }]))).toContain("categoria fixa");
    expect(validationMessage(one([{ code: "a", label: "A", type: "os_category", config: { use_as_block: true, fixed_category_code: "x" } }]), ["freio"])).toContain("não existe");
    expect(validationMessage(one([{ code: "a", label: "A", type: "os_category", config: { use_as_block: true, fixed_category_code: "freio" } }]), ["freio"])).toBeUndefined();
  });

  it("o schema completo de teste é válido", () => {
    expect(validationMessage(fromSchema(fullSchema()).sections, ["freio"])).toBeUndefined();
  });
});

describe("pendências para publicar x estrutura mínima do rascunho", () => {
  const incomplete = () => fromSchema({
    sections: [
      { code: "", label: "", items: [] },
      { code: "s", label: "S", items: [
        { code: "", label: "", type: "ok_nok_na" },
        { code: "a", label: "A", type: "single_choice" },
        { code: "b", label: "B", type: "text", next_item_code: "a" },
        { code: "c", label: "C", type: "text" },
      ] },
    ],
  } as unknown as EditableSchema).sections;

  it("conta cada seção/questão com pendência uma vez e aponta qual é", () => {
    const sections = incomplete();
    const problems = listProblems(sections);
    expect(problems).toHaveLength(4);
    expect(problems[0]).toMatchObject({ sectionId: sections[0]?.id });
    expect(problems.some((problem) => problem.itemId === sections[1]?.items[0]?.id)).toBe(true);
    expect(problems.find((problem) => problem.itemId === sections[1]?.items[1]?.id)?.message).toContain("pelo menos uma opção");
    expect(problems.find((problem) => problem.itemId === sections[1]?.items[2]?.id)?.message).toContain("não vem depois");
    expect(problems.some((problem) => problem.itemId === sections[1]?.items[3]?.id)).toBe(false);
  });

  it("formulário sem seção tem uma pendência; formulário completo não tem nenhuma", () => {
    expect(listProblems([])).toHaveLength(1);
    expect(listProblems(fromSchema({ sections: [{ code: "s", label: "S", items: [{ code: "a", label: "A", type: "text" }] }] } as unknown as EditableSchema).sections)).toStrictEqual([]);
  });

  it("o rascunho incompleto pode ser salvo; falta só a estrutura mínima", () => {
    expect(draftSaveMessage(incomplete())).toBeUndefined();
    expect(draftSaveMessage([])).toContain("pelo menos uma seção");
  });

  it("códigos preenchidos repetidos impedem salvar; códigos vazios repetidos não", () => {
    const twoEmpty = fromSchema({ sections: [{ code: "", label: "", items: [{ code: "", label: "", type: "text" }, { code: "", label: "", type: "text" }] }] } as unknown as EditableSchema).sections;
    expect(draftSaveMessage(twoEmpty)).toBeUndefined();
    const sameItem = fromSchema({ sections: [{ code: "s", label: "", items: [{ code: "a", label: "", type: "text" }, { code: "a", label: "", type: "text" }] }] } as unknown as EditableSchema).sections;
    expect(draftSaveMessage(sameItem)).toContain("duplicado");
    const sameOption = fromSchema({ sections: [{ code: "s", label: "", items: [{ code: "a", label: "", type: "dropdown", options: [{ code: "x", label: "" }, { code: "x", label: "" }] }] }] } as unknown as EditableSchema).sections;
    expect(draftSaveMessage(sameOption)).toContain("repetido");
  });

  it("respeita os mesmos limites de tamanho do servidor", () => {
    const big = fromSchema({ sections: [{ code: "s", label: "S", items: [{ code: "a", label: "x".repeat(1001), type: "text" }] }] } as unknown as EditableSchema).sections;
    expect(draftSaveMessage(big)).toContain("grande demais");
  });

  it("categoria de NC e campo do ativo que não existem nesta empresa viram pendência", () => {
    const sections = fromSchema({ sections: [{ code: "s", label: "S", items: [
      { code: "a", label: "A", type: "ok_nok", nc_category_code: "freios" },
      { code: "b", label: "B", type: "text", update_custom_field_code: "cor" },
      { code: "c", label: "C", type: "number", update_custom_field_code: "odometer_km" },
    ] }] } as unknown as EditableSchema).sections;
    const problems = listProblems(sections, ["motor"], ["placa_extra"]);
    expect(problems.map((problem) => problem.itemId)).toStrictEqual([sections[0]?.items[0]?.id, sections[0]?.items[1]?.id]);
    expect(problems[0]?.message).toContain("categoria de não conformidade “freios” não existe");
    expect(problems[1]?.message).toContain("campo do ativo “cor” não existe");
    expect(listProblems(sections, ["freios"], ["cor"])).toStrictEqual([]);
    // Sem a lista (não deu para carregar), não acusa o que não dá para conferir.
    expect(listProblems(sections)).toStrictEqual([]);
  });
});
