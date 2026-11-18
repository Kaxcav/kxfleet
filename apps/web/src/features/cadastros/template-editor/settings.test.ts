import { describe, expect, it } from "vitest";
import { fromSchema, itemsBefore, mediaMinProblem, rewriteCodeReferences, sanitizeJumps, toSchema, validationMessage } from "./schema";
import { addAssetKind, clearSourceSettings, newHeaderField, patchHeaderField, patchSettings, readSettings, toggleDay, validateSettings, validateTimeRestriction, type SettingsDef } from "./settings";
import { copyName, latestVersion } from "./copy-template";
import type { EditableSchema } from "./types";

const base = (): EditableSchema => ({
  sections: [{ code: "s", label: "S", items: [{ code: "a", label: "A", type: "ok_nok" }] }],
  settings: { description: "Gov", usage: "external", asset_kinds: ["truck"], source_system: "rabbot", source_form_id: "f-1", source_version: 3 },
} as unknown as EditableSchema);

describe("settings no round-trip", () => {
  it("editar settings preserva origem e o round-trip fica profundamente igual", () => {
    const original = base();
    const doc = fromSchema(original);
    expect(toSchema(doc)).toStrictEqual(original);
    const extras = patchSettings(doc.extras, { only_online: true, split_by_plates: true, description: "Nova" });
    const out = toSchema({ ...doc, extras });
    expect(out.settings).toStrictEqual({ description: "Nova", usage: "external", asset_kinds: ["truck"], only_online: true, split_by_plates: true, source_system: "rabbot", source_form_id: "f-1", source_version: 3 });
    // desfazer a edição volta ao original, sem chaves vazias
    const back = patchSettings(extras, { only_online: false, split_by_plates: false, description: "Gov" });
    expect(toSchema({ ...doc, extras: back })).toStrictEqual(original);
  });

  it("template antigo sem settings não ganha a chave nem ao editar e desfazer", () => {
    const old: EditableSchema = { sections: [{ code: "s", label: "S", items: [{ code: "a", label: "A", type: "ok_nok" }] }] };
    const doc = fromSchema(old);
    expect("settings" in toSchema(doc)).toBe(false);
    const edited = patchSettings(doc.extras, { only_online: true });
    expect(readSettings(edited).only_online).toBe(true);
    const undone = patchSettings(edited, { only_online: false, asset_kinds: [] });
    expect(toSchema({ ...doc, extras: undone })).toStrictEqual(old);
    expect("settings" in undone).toBe(false);
  });

  it("uso interno não emite a chave", () => {
    expect(readSettings(patchSettings({ settings: { usage: "popup" } }, { usage: undefined })).usage).toBeUndefined();
  });

  it("tipos de veículo: sem vazio nem repetido", () => {
    expect(addAssetKind(["truck"], " van ")).toStrictEqual(["truck", "van"]);
    expect(addAssetKind(["truck"], "truck")).toStrictEqual(["truck"]);
    expect(addAssetKind(undefined, "  ")).toStrictEqual([]);
  });
});

describe("apresentação e assinatura final", () => {
  it("round-trip sem perda com os campos novos", () => {
    const original = { ...base(), settings: { presentation: "one_per_screen", require_final_signature: false, source_system: "rabbot" } } as unknown as EditableSchema;
    expect(toSchema(fromSchema(original))).toStrictEqual(original);
  });

  it("desligar grava false; ligar de novo remove a chave que não existia", () => {
    const doc = fromSchema({ sections: base().sections });
    const off = patchSettings(doc.extras, { require_final_signature: false });
    expect(readSettings(off).require_final_signature).toBe(false);
    const on = patchSettings(off, { require_final_signature: true });
    expect("settings" in on).toBe(false);
    expect(toSchema({ ...doc, extras: on })).toStrictEqual({ sections: base().sections });
  });

  it("ligar sem a chave não grava nada", () => {
    const doc = fromSchema(base());
    const same = patchSettings(doc.extras, { require_final_signature: true });
    expect("require_final_signature" in readSettings(same)).toBe(false);
  });

  it("apresentação: uma por tela grava; por seções (padrão) remove a chave", () => {
    const doc = fromSchema({ sections: base().sections });
    const one = patchSettings(doc.extras, { presentation: "one_per_screen" });
    expect(readSettings(one).presentation).toBe("one_per_screen");
    expect("settings" in patchSettings(one, { presentation: undefined })).toBe(false);
  });
});

describe("quantidade mínima de mídia", () => {
  it("aceita vazio, igual ao limite e menor que o limite", () => {
    expect(mediaMinProblem(undefined, 3)).toBeUndefined();
    expect(mediaMinProblem(3, 3)).toBeUndefined();
    expect(mediaMinProblem(2, 3)).toBeUndefined();
    expect(mediaMinProblem(2, undefined)).toBeUndefined();
  });
  it("recusa maior que o limite, zero e não inteiro", () => {
    expect(mediaMinProblem(4, 3)).toContain("maior que o limite");
    expect(mediaMinProblem(0, 3)).toContain("a partir de 1");
    expect(mediaMinProblem(1.5, 3)).toContain("inteiro");
  });
  it("validationMessage aponta o item e preserva media_min no round-trip", () => {
    const schema = (config: object) => ({ sections: [{ code: "s", label: "S", items: [{ code: "f", label: "F", type: "photo", config }] }] }) as unknown as EditableSchema;
    expect(validationMessage(fromSchema(schema({ media_limit: 2, media_min: 3 })).sections)).toContain("quantidade mínima");
    const ok = schema({ media_limit: 3, media_min: 3 });
    expect(validationMessage(fromSchema(ok).sections)).toBeUndefined();
    expect(toSchema(fromSchema(ok))).toStrictEqual(ok);
  });
});

describe("restrição de horário", () => {
  const settings = (patch: Partial<SettingsDef>): SettingsDef => patch;
  it("aceita faixas válidas e exige ao menos um dia quando ligada", () => {
    expect(validateTimeRestriction(settings({ time_restriction_enabled: true }))).toContain("pelo menos um dia");
    expect(validateTimeRestriction(settings({ time_restriction_enabled: true, time_periods: [{ week_day: "monday", hours: [{ from: "08:00", to: "12:00" }, { from: "13:00", to: "18:00" }] }] }))).toBeUndefined();
    expect(validateTimeRestriction({})).toBeUndefined();
  });

  it("recusa from >= to, formato inválido, dia inválido, dia repetido e sobreposição", () => {
    const one = (hours: { from: string; to: string }[], week_day = "monday") => settings({ time_periods: [{ week_day, hours }] });
    expect(validateTimeRestriction(one([{ from: "18:00", to: "08:00" }]))).toContain("menor que o fim");
    expect(validateTimeRestriction(one([{ from: "08:00", to: "08:00" }]))).toContain("menor que o fim");
    expect(validateTimeRestriction(one([{ from: "8:00", to: "10:00" }]))).toContain("HH:MM");
    expect(validateTimeRestriction(one([{ from: "08:00", to: "29:00" }]))).toContain("HH:MM");
    expect(validateTimeRestriction(one([{ from: "08:00", to: "10:00" }], "segunda"))).toContain("não é válido");
    expect(validateTimeRestriction(one([]))).toContain("sem faixa");
    expect(validateTimeRestriction(one([{ from: "08:00", to: "12:00" }, { from: "11:00", to: "14:00" }]))).toContain("sobrepõem");
    expect(validateTimeRestriction({ time_periods: [{ week_day: "friday", hours: [{ from: "08:00", to: "09:00" }] }, { week_day: "friday", hours: [{ from: "10:00", to: "11:00" }] }] })).toContain("mais de uma vez");
  });

  it("toggleDay liga com faixa padrão, mantém a ordem da semana e desliga", () => {
    const on = toggleDay(toggleDay(undefined, "friday", true), "monday", true);
    expect(on.map((period) => period.week_day)).toStrictEqual(["monday", "friday"]);
    expect(on[0]?.hours).toStrictEqual([{ from: "08:00", to: "18:00" }]);
    expect(toggleDay(on, "monday", false).map((period) => period.week_day)).toStrictEqual(["friday"]);
  });
});

describe("campos de cabeçalho", () => {
  it("valida rótulo, código, repetição e opções da lista", () => {
    const withFields = (header_fields: NonNullable<SettingsDef["header_fields"]>): SettingsDef => ({ header_fields });
    expect(validateSettings(withFields([{ code: "", label: "Motorista" }]))).toContain("nome interno");
    expect(validateSettings(withFields([{ code: "m", label: "" }]))).toContain("nome na tela");
    expect(validateSettings(withFields([{ code: "m", label: "A" }, { code: "m", label: "B" }]))).toContain("repetido");
    expect(validateSettings(withFields([{ code: "m", label: "A", choice_list: true }]))).toContain("opções");
    expect(validateSettings(withFields([{ code: "m", label: "A", choice_list: true, options: ["x", " "] }]))).toContain("opções");
    expect(validateSettings(withFields([{ code: "m", label: "A", choice_list: true, options: ["x", "x"] }]))).toContain("repetidas");
    expect(validateSettings(withFields([{ code: "m", label: "A", choice_list: true, options: ["x", "y"] }, { code: "n", label: "B", required: false }]))).toBeUndefined();
  });

  it("patchHeaderField não emite chaves vazias e mantém code/label", () => {
    expect(patchHeaderField({ code: "a", label: "A", choice_list: true, options: ["x"] }, { choice_list: undefined, options: undefined })).toStrictEqual({ code: "a", label: "A" });
    expect(patchHeaderField(newHeaderField(), { label: "", code: "" })).toStrictEqual({ code: "", label: "" });
    expect(patchHeaderField({ code: "a", label: "A" }, { required: false })).toStrictEqual({ code: "a", label: "A", required: false });
  });
});

describe("renomear código reescreve saltos e referências", () => {
  const build = () => fromSchema({
    sections: [{ code: "s", label: "S", items: [
      { code: "p", label: "P", type: "text" },
      { code: "a", label: "A", type: "single_choice", next_item_code: "c", options: [{ code: "x", label: "X", next_item_code: "c" }, { code: "y", label: "Y", next_item_code: "$end" }] },
      { code: "b", label: "B", type: "os_category", options: [{ code: "o1", label: "O1" }], config: { asset_ref_item_code: "p" } },
      { code: "c", label: "C", type: "ok_nok" },
    ] }],
  }).sections;

  it("reescreve salto do item, de opção e asset_ref_item_code", () => {
    const sections = build();
    const renamed = sections.map((section) => ({ ...section, items: section.items.map((item) => (item.def.code === "c" ? { ...item, def: { ...item.def, code: "c2" } } : item.def.code === "p" ? { ...item, def: { ...item.def, code: "p2" } } : item)) }));
    const afterC = rewriteCodeReferences(renamed, "c", "c2");
    const a = afterC[0]?.items[1]?.def;
    expect(a?.next_item_code).toBe("c2");
    expect(a?.options?.[0]?.next_item_code).toBe("c2");
    expect(a?.options?.[1]?.next_item_code).toBe("$end");
    const afterP = rewriteCodeReferences(afterC, "p", "p2");
    expect(afterP[0]?.items[2]?.def.config?.asset_ref_item_code).toBe("p2");
    expect(validationMessage(afterP)).toBeUndefined();
  });

  it("não mexe quando nada aponta, quando o código novo é vazio ou colide com outro item", () => {
    const sections = build();
    expect(rewriteCodeReferences(sections, "zzz", "novo")).toBe(sections);
    expect(rewriteCodeReferences(sections, "c", "")).toBe(sections);
    const collided = sections.map((section) => ({ ...section, items: section.items.map((item) => (item.def.code === "c" ? { ...item, def: { ...item.def, code: "b" } } : item)) }));
    expect(rewriteCodeReferences(collided, "c", "b")).toBe(collided);
  });
});

describe("asset_ref_item_code e imagem de referência", () => {
  const sections = () => fromSchema({ sections: [{ code: "s", label: "S", items: [
    { code: "p", label: "Placa", type: "text" },
    { code: "o", label: "Cat", type: "os_category", options: [{ code: "o1", label: "O1" }], config: { asset_ref_item_code: "p" } },
    { code: "q", label: "Q", type: "text" },
  ] }] }).sections;

  it("itemsBefore lista só os anteriores", () => {
    const list = sections();
    const id = list[0]?.items[1]?.id ?? "";
    expect(itemsBefore(list, id)).toStrictEqual([{ code: "p", label: "Placa" }]);
  });

  it("valida item anterior existente e limpa ao reordenar", () => {
    const list = sections();
    expect(validationMessage(list)).toBeUndefined();
    const first = list[0];
    if (!first) throw new Error("fixture");
    const [p, o, q] = first.items;
    if (!p || !o || !q) throw new Error("fixture");
    const bad = [{ ...first, items: [o, p, q] }];
    expect(validationMessage(bad)).toContain("precisa vir antes");
    const { sections: clean, cleared } = sanitizeJumps(bad);
    expect(cleared).toHaveLength(1);
    expect(clean[0]?.items[0]?.def.config).toBeUndefined();
    const missing = fromSchema({ sections: [{ code: "s", label: "S", items: [{ code: "o", label: "O", type: "os_category", options: [{ code: "o1", label: "O1" }], config: { asset_ref_item_code: "nope" } }] }] }).sections;
    expect(validationMessage(missing)).toContain("não existe");
  });

  it("recusa imagem de referência que não é URL http(s)", () => {
    const photo = (url: string) => fromSchema({ sections: [{ code: "s", label: "S", items: [{ code: "f", label: "F", type: "photo", config: { guide_image_url: url } }] }] }).sections;
    expect(validationMessage(photo("javascript:alert(1)"))).toContain("http://");
    expect(validationMessage(photo("https://x.test/g.png"))).toBeUndefined();
  });
});

describe("cópia de template", () => {
  it("limpa a origem do formulário importado sem tocar no resto e sem mutar o original", () => {
    const original = base();
    const snapshot = structuredClone(original);
    const copy = clearSourceSettings(original);
    expect(copy.settings).toStrictEqual({ description: "Gov", usage: "external", asset_kinds: ["truck"] });
    expect(original).toStrictEqual(snapshot);
  });

  it("remove settings quando só havia origem", () => {
    const only = { sections: base().sections, settings: { source_system: "rabbot", source_form_id: "f", source_version: 1 } } as unknown as EditableSchema;
    expect("settings" in clearSourceSettings(only)).toBe(false);
    const none: EditableSchema = { sections: base().sections };
    expect(clearSourceSettings(none)).toStrictEqual(none);
  });

  it("nome da cópia e última versão", () => {
    expect(copyName("Cavalo")).toBe("Cavalo (cópia)");
    const version = (n: number) => ({ id: String(n), template_id: "t", version: n, status: "published", schema: base(), created_at: "" }) as unknown as Parameters<typeof latestVersion>[0][number];
    expect(latestVersion([version(1), version(3), version(2)])?.version).toBe(3);
    expect(latestVersion([])).toBeUndefined();
  });
});
