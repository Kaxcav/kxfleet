import { describe, expect, it } from "vitest";
import { flatItems, fromSchema, validationMessage } from "./schema";
import {
  addItemNextTo, canMoveItem, canMoveSection, copyLabel, duplicateItem, duplicateSection,
  duplicateSectionNotice, filledItemCount, isBlankItem, moveItem, moveSection, sectionNeedsRemoveConfirmation,
} from "./structure";
import type { EditableSchema } from "./types";

const build = () => fromSchema({
  sections: [
    { code: "cabine", label: "Cabine", items: [
      { code: "freio", label: "Freio", type: "single_choice", next_item_code: "luz", options: [{ code: "sim", label: "Sim", next_item_code: "buzina" }, { code: "nao", label: "Não", attention: true, next_item_code: "farol", source_key: "o1" }], source_key: "k1" },
      { code: "luz", label: "Luz", type: "ok_nok", next_item_code: "farol" },
      { code: "buzina", label: "Buzina", type: "ok_nok", config: { asset_ref_item_code: "freio" } },
    ] },
    { code: "externo", label: "Externo", items: [
      { code: "farol", label: "Farol", type: "ok_nok" },
      { code: "intro", label: "Introdução", type: "intro" },
    ] },
  ],
} as unknown as EditableSchema);

const codes = (sections: ReturnType<typeof build>["sections"]) => flatItems(sections).map((item) => item.def.code);

describe("copyLabel", () => {
  it("acrescenta Cópia ao nome", () => {
    expect(copyLabel("Freio")).toBe("Freio Cópia");
    expect(copyLabel("  Freio ")).toBe("Freio Cópia");
    expect(copyLabel("")).toBe("Cópia");
  });
});

describe("duplicar questão", () => {
  it("copia tudo, nome com Cópia, código novo e único, logo abaixo da original", () => {
    const { sections } = build();
    const original = sections[0]?.items[0];
    if (!original) throw new Error("fixture");
    const result = duplicateItem(sections, original.id);
    if (!result) throw new Error("sem resultado");
    const items = result.sections[0]?.items ?? [];
    expect(items.map((item) => item.def.label)).toStrictEqual(["Freio", "Freio Cópia", "Luz", "Buzina"]);
    const copy = items[1];
    expect(copy?.id).toBe(result.newItemId);
    expect(copy?.id).not.toBe(original.id);
    expect(copy?.def.code).toBe("freio_copia");
    expect(new Set(codes(result.sections)).size).toBe(codes(result.sections).length);
    expect(copy?.def.type).toBe("single_choice");
    expect(copy?.def.options?.map((option) => option.code)).toStrictEqual(["sim", "nao"]);
    expect(copy?.def.options?.[1]?.attention).toBe(true);
    expect(copy?.def.source_key).toBeUndefined();
    expect(copy?.def.options?.[1]?.source_key).toBeUndefined();
    expect(original.def.source_key).toBe("k1");
  });

  it("os saltos da cópia continuam apontando para itens posteriores", () => {
    const { sections } = build();
    const original = sections[0]?.items[0];
    if (!original) throw new Error("fixture");
    const result = duplicateItem(sections, original.id);
    const copy = result?.sections[0]?.items[1]?.def;
    expect(copy?.next_item_code).toBe("luz");
    expect(copy?.options?.[0]?.next_item_code).toBe("buzina");
    expect(result?.cleared).toStrictEqual([]);
  });

  it("gera códigos distintos ao duplicar a mesma questão várias vezes", () => {
    const { sections } = build();
    const original = sections[0]?.items[1];
    if (!original) throw new Error("fixture");
    const first = duplicateItem(sections, original.id);
    const second = first ? duplicateItem(first.sections, original.id) : undefined;
    expect(codes(second?.sections ?? [])).toContain("luz_copia");
    expect(codes(second?.sections ?? [])).toContain("luz_copia_2");
  });

  it("não duplica Introdução nem Conclusão", () => {
    const { sections } = build();
    const intro = sections[1]?.items[1];
    if (!intro) throw new Error("fixture");
    expect(duplicateItem(sections, intro.id)).toBeUndefined();
    expect(duplicateItem(sections, "nao-existe")).toBeUndefined();
  });
});

describe("adicionar questão acima e abaixo", () => {
  it("insere uma questão vazia na posição pedida, dentro da mesma seção", () => {
    const { sections } = build();
    const target = sections[0]?.items[1];
    if (!target) throw new Error("fixture");
    const above = addItemNextTo(sections, target.id, "above");
    expect(above?.sections[0]?.items.map((item) => item.def.label)).toStrictEqual(["Freio", "", "Luz", "Buzina"]);
    expect(above?.sections[0]?.items[1]?.id).toBe(above?.newItemId);
    const below = addItemNextTo(sections, target.id, "below");
    expect(below?.sections[0]?.items.map((item) => item.def.label)).toStrictEqual(["Freio", "Luz", "", "Buzina"]);
    expect(addItemNextTo(sections, "nao-existe", "below")).toBeUndefined();
  });

  it("acima da primeira questão da seção vira a primeira da seção", () => {
    const { sections } = build();
    const first = sections[1]?.items[0];
    if (!first) throw new Error("fixture");
    const result = addItemNextTo(sections, first.id, "above");
    expect(result?.sections[1]?.items[0]?.id).toBe(result?.newItemId);
    expect(result?.sections[0]?.items).toHaveLength(3);
  });
});

describe("duplicar seção", () => {
  it("copia a seção logo abaixo, com nome Cópia, códigos novos e únicos e saltos remapeados", () => {
    const { sections } = build();
    const section = sections[0];
    if (!section) throw new Error("fixture");
    const result = duplicateSection(sections, section.id);
    if (!result) throw new Error("sem resultado");
    expect(result.sections.map((entry) => entry.label)).toStrictEqual(["Cabine", "Cabine Cópia", "Externo"]);
    const copy = result.sections[1];
    expect(copy?.id).toBe(result.newSectionId);
    expect(copy?.code).toBe("cabine_2");
    expect(copy?.items.map((item) => item.def.code)).toStrictEqual(["freio_2", "luz_2", "buzina_2"]);
    expect(new Set(codes(result.sections)).size).toBe(codes(result.sections).length);
    const [freio, luz, buzina] = copy?.items.map((item) => item.def) ?? [];
    expect(freio?.next_item_code).toBe("luz_2");
    expect(freio?.options?.[0]?.next_item_code).toBe("buzina_2");
    expect(luz?.next_item_code).toBeUndefined();
    expect(buzina?.config?.asset_ref_item_code).toBe("freio_2");
    expect(freio?.source_key).toBeUndefined();
    expect(result.firstItemId).toBe(copy?.items[0]?.id);
  });

  it("limpa os saltos que apontavam para fora da seção, conta quantos e mantém $end", () => {
    const { sections } = build();
    const section = sections[0];
    if (!section) throw new Error("fixture");
    const withEnd = sections.map((entry, index) => (index === 0 ? { ...entry, items: entry.items.map((item) => (item.def.code === "buzina" ? { ...item, def: { ...item.def, next_item_code: "$end" } } : item)) } : entry));
    const result = duplicateSection(withEnd, section.id);
    const [freio, luz, buzina] = result?.sections[1]?.items.map((item) => item.def) ?? [];
    expect(luz?.next_item_code).toBeUndefined();
    expect(freio?.options?.[1]?.next_item_code).toBeUndefined();
    expect(buzina?.next_item_code).toBe("$end");
    expect(result?.clearedOutside).toBe(2);
    expect(result?.sections[0]?.items[0]?.def.options?.[1]?.next_item_code).toBe("farol");
  });

  it("não copia Introdução/Conclusão e avisa quantas ficaram de fora", () => {
    const { sections } = build();
    const section = sections[1];
    if (!section) throw new Error("fixture");
    const result = duplicateSection(sections, section.id);
    if (!result) throw new Error("sem resultado");
    expect(result.skippedUnique).toBe(1);
    expect(result.skippedUniqueTypes).toStrictEqual(["intro"]);
    expect(result.sections[2]?.items.map((item) => item.def.code)).toStrictEqual(["farol_2"]);
    expect(duplicateSectionNotice(result)).toContain("A Introdução não foi copiada");
  });

  it("gera o aviso completo em uma única mensagem quando Introdução e Conclusão ficam de fora junto com saltos externos", () => {
    const { sections } = fromSchema({
      sections: [
        { code: "s1", label: "Seção 1", items: [
          { code: "i1", label: "Intro", type: "intro" },
          { code: "q1", label: "Pergunta", type: "ok_nok", next_item_code: "c1" },
          { code: "c1", label: "Fim", type: "conclusion" },
        ] },
      ],
    } as unknown as EditableSchema);
    const first = sections[0];
    if (!first) throw new Error("fixture");
    const result = duplicateSection(sections, first.id);
    if (!result) throw new Error("sem resultado");
    expect(result.skippedUnique).toBe(2);
    const notice = duplicateSectionNotice(result);
    expect(notice).toContain("A Introdução e a Conclusão não foram copiadas: o formulário só pode ter uma de cada.");
    expect(notice).toContain("1 salto da cópia apontava para questões fora da seção e foi removido.");
  });

  it("o resultado continua válido quando o original era válido", () => {
    const { sections } = build();
    const section = sections[0];
    if (!section) throw new Error("fixture");
    const result = duplicateSection(sections, section.id);
    expect(validationMessage(result?.sections ?? [])).toBeUndefined();
  });

  it("seção inexistente não faz nada", () => {
    expect(duplicateSection(build().sections, "nao-existe")).toBeUndefined();
  });
});

describe("confirmação ao remover", () => {
  it("questão sem nada preenchido é vazia; com nome, ajuda, opções ou configuração não é", () => {
    expect(isBlankItem({ code: "", label: "", type: "ok_nok_na" })).toBe(true);
    expect(isBlankItem({ code: "", label: "  ", type: "text" })).toBe(true);
    expect(isBlankItem({ code: "a", label: "A", type: "text" })).toBe(false);
    expect(isBlankItem({ code: "", label: "", type: "single_choice", options: [{ code: "sim", label: "Sim" }] })).toBe(false);
    expect(isBlankItem({ code: "", label: "", type: "photo", config: { media_limit: 2 } })).toBe(false);
  });

  it("seção só pede confirmação quando tem questão preenchida", () => {
    const { sections } = build();
    const filled = sections[0];
    if (!filled) throw new Error("fixture");
    expect(sectionNeedsRemoveConfirmation(filled)).toBe(true);
    expect(filledItemCount(filled)).toBe(3);
    const fresh = { ...filled, items: [{ id: "i", def: { code: "", label: "", type: "ok_nok_na" as const } }] };
    expect(sectionNeedsRemoveConfirmation(fresh)).toBe(false);
    expect(sectionNeedsRemoveConfirmation({ ...filled, items: [] })).toBe(false);
  });
});

describe("mover para cima e para baixo", () => {
  it("move questões dentro da seção, desabilita no topo e no fim e limpa saltos inválidos", () => {
    const { sections } = build();
    const first = sections[0]?.items[0];
    const middle = sections[0]?.items[1];
    const last = sections[0]?.items[2];
    if (!first || !middle || !last) throw new Error("fixture");

    expect(canMoveItem(sections, first.id, "up")).toBe(false);
    expect(canMoveItem(sections, first.id, "down")).toBe(true);
    expect(canMoveItem(sections, middle.id, "up")).toBe(true);
    expect(canMoveItem(sections, middle.id, "down")).toBe(true);
    expect(canMoveItem(sections, last.id, "up")).toBe(true);
    expect(canMoveItem(sections, last.id, "down")).toBe(false);
    expect(moveItem(sections, first.id, "up")).toBeUndefined();
    expect(moveItem(sections, last.id, "down")).toBeUndefined();

    // Mover "Freio" (que salta para "luz") para baixo de "Luz" invalida esse salto e o limpa
    const down = moveItem(sections, first.id, "down");
    expect(down?.sections[0]?.items.map((item) => item.def.code)).toStrictEqual(["luz", "freio", "buzina"]);
    expect(down?.sections[0]?.items[1]?.def.next_item_code).toBeUndefined();
    expect(down?.cleared.length).toBeGreaterThan(0);

    // Mover "Buzina" para cima troca com "Luz"
    const up = moveItem(sections, last.id, "up");
    expect(up?.sections[0]?.items.map((item) => item.def.code)).toStrictEqual(["freio", "buzina", "luz"]);
  });

  it("move seções para cima e para baixo, desabilita na primeira e na última e limpa saltos que virarem para trás", () => {
    const { sections } = build();
    const first = sections[0];
    const second = sections[1];
    if (!first || !second) throw new Error("fixture");

    expect(canMoveSection(sections, first.id, "up")).toBe(false);
    expect(canMoveSection(sections, first.id, "down")).toBe(true);
    expect(canMoveSection(sections, second.id, "up")).toBe(true);
    expect(canMoveSection(sections, second.id, "down")).toBe(false);
    expect(moveSection(sections, first.id, "up")).toBeUndefined();
    expect(moveSection(sections, second.id, "down")).toBeUndefined();

    const moved = moveSection(sections, second.id, "up");
    expect(moved?.sections.map((section) => section.code)).toStrictEqual(["externo", "cabine"]);
    // Os saltos de Cabine que apontavam para "farol" (em Externo) deixaram de ir para frente e foram limpos
    expect(moved?.cleared.length).toBeGreaterThan(0);
    expect(validationMessage(moved?.sections ?? [])).toBeUndefined();
  });
});
