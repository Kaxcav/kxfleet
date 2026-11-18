/**
 * Operações puras sobre a estrutura do formulário (seções e questões): duplicar, inserir acima/abaixo
 * e decidir quando remover pede confirmação. Nada aqui toca em React nem em rede.
 */
import { slugifyCode } from "./codes";
import { editorId, flatItems, newItem, sanitizeJumps } from "./schema";
import { END_JUMP } from "./types";
import type { EditorItem, EditorSection, ItemDef } from "./types";

/** Sufixo do nome de uma cópia: "<nome> Cópia". */
export const COPY_SUFFIX = "Cópia";

export function copyLabel(label: string): string {
  const trimmed = label.trim();
  return trimmed ? `${trimmed} ${COPY_SUFFIX}` : COPY_SUFFIX;
}

/** Introdução e Conclusão só podem existir uma vez no formulário: não são copiadas. */
export const isUniqueKindItem = (def: ItemDef): boolean => def.type === "intro" || def.type === "conclusion";

const allItemCodes = (sections: EditorSection[]): string[] => flatItems(sections).map((item) => item.def.code);

/** Cópia profunda do item sem a identificação de origem (`source_key`), que não vale para a cópia. */
function cloneDef(def: ItemDef): ItemDef {
  const copy = structuredClone(def);
  delete copy.source_key;
  if (copy.options) copy.options = copy.options.map(({ source_key: _key, ...option }) => { void _key; return option; });
  if (copy.config?.appointments) copy.config = { ...copy.config, appointments: copy.config.appointments.map(({ source_key: _key, ...appointment }) => { void _key; return appointment; }) };
  return copy;
}

export interface InsertResult {
  sections: EditorSection[];
  /** Id (do editor) da questão criada. */
  newItemId: string;
  /** Frases dos saltos que a limpeza removeu. */
  cleared: string[];
}

function locate(sections: EditorSection[], itemId: string): { sectionIndex: number; itemIndex: number } | undefined {
  for (let sectionIndex = 0; sectionIndex < sections.length; sectionIndex += 1) {
    const itemIndex = sections[sectionIndex]?.items.findIndex((item) => item.id === itemId) ?? -1;
    if (itemIndex >= 0) return { sectionIndex, itemIndex };
  }
  return undefined;
}

function insertItem(sections: EditorSection[], sectionIndex: number, at: number, item: EditorItem): EditorSection[] {
  return sections.map((section, index) => (index === sectionIndex ? { ...section, items: [...section.items.slice(0, at), item, ...section.items.slice(at)] } : section));
}

/** Questão nova e vazia logo acima ou logo abaixo da questão indicada. */
export function addItemNextTo(sections: EditorSection[], itemId: string, where: "above" | "below"): InsertResult | undefined {
  const spot = locate(sections, itemId);
  if (!spot) return undefined;
  const created = newItem();
  const next = insertItem(sections, spot.sectionIndex, where === "above" ? spot.itemIndex : spot.itemIndex + 1, created);
  return { sections: next, newItemId: created.id, cleared: [] };
}

/**
 * Duplica a questão logo abaixo da original: copia tudo, nome "<nome> Cópia" e código novo e único.
 * `undefined` quando a questão não existe ou é de tipo único (Introdução/Conclusão).
 */
export function duplicateItem(sections: EditorSection[], itemId: string): InsertResult | undefined {
  const spot = locate(sections, itemId);
  const original = spot ? sections[spot.sectionIndex]?.items[spot.itemIndex] : undefined;
  if (!spot || !original || isUniqueKindItem(original.def)) return undefined;
  const def = cloneDef(original.def);
  def.label = copyLabel(original.def.label);
  if (original.def.code.trim() !== "") {
    const taken = allItemCodes(sections);
    def.code = slugifyCode(def.label, taken) || slugifyCode(`${original.def.code} copia`, taken);
  } else def.code = "";
  const created: EditorItem = { id: editorId("item"), def };
  const { sections: clean, cleared } = sanitizeJumps(insertItem(sections, spot.sectionIndex, spot.itemIndex + 1, created));
  return { sections: clean, newItemId: created.id, cleared };
}

export interface DuplicateSectionResult {
  sections: EditorSection[];
  newSectionId: string;
  /** Primeira questão da cópia (para dar foco), se houver. */
  firstItemId: string | undefined;
  /** Saltos e referências que apontavam para fora da seção e foram limpos na cópia. */
  clearedOutside: number;
  /** Introdução/Conclusão não são copiadas (só pode haver uma de cada). */
  skippedUnique: number;
  cleared: string[];
}

/**
 * Duplica a seção logo abaixo da original, com todas as questões e códigos novos. Saltos, "Ir para" de
 * opção e referências de ativo que apontavam para questões da própria seção passam a apontar para as
 * cópias; os que apontavam para fora da seção são limpos ("$end" é mantido, vale em qualquer lugar).
 */
export function duplicateSection(sections: EditorSection[], sectionId: string): DuplicateSectionResult | undefined {
  const index = sections.findIndex((section) => section.id === sectionId);
  const original = sections[index];
  if (!original) return undefined;
  const taken = new Set(allItemCodes(sections).map((code) => code.trim()));
  const mapping = new Map<string, string>();
  let skippedUnique = 0;
  const copies: EditorItem[] = [];
  for (const item of original.items) {
    if (isUniqueKindItem(item.def)) { skippedUnique += 1; continue; }
    const def = cloneDef(item.def);
    const oldCode = item.def.code.trim();
    if (oldCode) {
      const code = slugifyCode(oldCode, [...taken]) || slugifyCode(`${oldCode} copia`, [...taken]);
      taken.add(code);
      mapping.set(oldCode, code);
      def.code = code;
    } else def.code = "";
    copies.push({ id: editorId("item"), def });
  }
  let clearedOutside = 0;
  const remap = (target: string | undefined): string | undefined => {
    if (!target || target === END_JUMP) return target;
    const mapped = mapping.get(target);
    if (mapped === undefined) clearedOutside += 1;
    return mapped;
  };
  const remapped = copies.map(({ id, def }): EditorItem => {
    const next: ItemDef = { ...def };
    const jump = remap(def.next_item_code);
    if (jump === undefined) delete next.next_item_code; else next.next_item_code = jump;
    if (def.options) {
      next.options = def.options.map((option) => {
        const { next_item_code: optionJump, ...rest } = option;
        const target = remap(optionJump);
        return target === undefined ? rest : { ...rest, next_item_code: target };
      });
    }
    if (def.config?.asset_ref_item_code !== undefined) {
      const { asset_ref_item_code: assetRef, ...restConfig } = def.config;
      const target = remap(assetRef);
      const config = target === undefined ? restConfig : { ...restConfig, asset_ref_item_code: target };
      if (Object.keys(config).length > 0) next.config = config; else delete next.config;
    }
    return { id, def: next };
  });
  const label = copyLabel(original.label);
  const sectionCodes = sections.map((section) => section.code);
  const code = original.code.trim() ? slugifyCode(original.code, sectionCodes) || slugifyCode(`${original.code} copia`, sectionCodes) : "";
  const { source_key: _sourceKey, ...extras } = structuredClone(original.extras);
  void _sourceKey;
  const copy: EditorSection = { id: editorId("section"), code, label, extras, items: remapped };
  const { sections: clean, cleared } = sanitizeJumps([...sections.slice(0, index + 1), copy, ...sections.slice(index + 1)]);
  return { sections: clean, newSectionId: copy.id, firstItemId: remapped[0]?.id, clearedOutside, skippedUnique, cleared };
}

/** Questão ainda sem nada preenchido (recém-criada): remover não perde trabalho. */
export function isBlankItem(def: ItemDef): boolean {
  return def.label.trim() === "" && !def.help_text && (def.options?.length ?? 0) === 0 && !def.config && !def.next_item_code;
}

/** Remover a seção pede confirmação quando ela tem alguma questão já preenchida. */
export const sectionNeedsRemoveConfirmation = (section: EditorSection): boolean => section.items.some((item) => !isBlankItem(item.def));

/** Quantidade de questões preenchidas da seção (para o texto da confirmação). */
export const filledItemCount = (section: EditorSection): number => section.items.filter((item) => !isBlankItem(item.def)).length;
