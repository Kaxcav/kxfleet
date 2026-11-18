import { describe, expect, it } from "vitest";

import { ALL_ON } from "../src/features/access/appAccess";
import { dismissIntro, introCards, introKey, reopenIntro, shouldShowIntro, type KeyValueStore } from "../src/features/primeiroUso/comoFunciona";

function memoryStore(): KeyValueStore & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    get: async (key) => values.get(key),
    set: async (key, value) => { values.set(key, value); },
  };
}

describe("primeiro uso: Como funciona", () => {
  it("são três cartões, na ordem pedida", () => {
    const cards = introCards(ALL_ON);
    expect(cards.map((card) => card.title)).toEqual(["Novo checklist", "Funciona sem internet", "Onde ver os enviados"]);
    expect(cards[2]?.text).toContain("Checklists realizados");
  });

  it("com a aba Checklists realizados desligada pela empresa, o terceiro cartão não aponta para ela", () => {
    const cards = introCards({ ...ALL_ON, checklistsRealizados: false });
    expect(cards[2]?.text).not.toContain("Checklists realizados");
    expect(cards[2]?.text).toContain("Início");
  });

  it("aparece na primeira vez, some depois de dispensado e volta ao reabrir", async () => {
    const store = memoryStore();
    expect(await shouldShowIntro(store, "ana")).toBe(true);
    await dismissIntro(store, "ana");
    expect(await shouldShowIntro(store, "ana")).toBe(false);
    await reopenIntro(store, "ana");
    expect(await shouldShowIntro(store, "ana")).toBe(true);
    await dismissIntro(store, "ana");
    expect(await shouldShowIntro(store, "ana")).toBe(false);
  });

  it("é guardado por usuário: dispensar para um não dispensa para o outro", async () => {
    const store = memoryStore();
    await dismissIntro(store, "ana");
    expect(await shouldShowIntro(store, "ana")).toBe(false);
    expect(await shouldShowIntro(store, "bia")).toBe(true);
    expect(introKey("ana")).not.toBe(introKey("bia"));
  });
});
