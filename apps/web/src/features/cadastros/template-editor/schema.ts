import {
  canResultNok, configKeysFor, supportsConfidential, supportsCustomField, supportsOptionJump, usesOptions, isDisplayOnly,
} from "./item-type-meta";
import { slugifyCode } from "./codes";
import { END_JUMP } from "./types";
import type {
  EditableSchema, EditorDoc, EditorItem, EditorSection, ItemConfig, ItemDef, ItemType, JumpTarget, OptionDef, SectionDef, TemplateSchema,
} from "./types";

let editorSequence = 0;
export function editorId(prefix: string): string {
  editorSequence += 1;
  return `${prefix}-${editorSequence}`;
}

export function newItem(): EditorItem {
  return { id: editorId("item"), def: { code: "", label: "", type: "ok_nok_na", required: true, severity: "medium", photo_required_on_nok: false, blocks_vehicle_on_nok: false } };
}
export function newSection(): EditorSection {
  return { id: editorId("section"), code: "", label: "", extras: {}, items: [newItem()] };
}

/**
 * schema -> modelo do editor. Nada é descartado: o item do editor guarda o próprio objeto do
 * contrato e os campos extras de seção/schema (settings etc.) vão para `extras`.
 */
export function fromSchema(schema: EditableSchema): EditorDoc {
  const { sections, ...docExtras } = schema;
  return {
    extras: structuredClone(docExtras) as Record<string, unknown>,
    sections: sections.map((section: SectionDef) => {
      const { code, label, items, ...extras } = section;
      return {
        id: editorId("section"),
        code,
        label,
        extras: structuredClone(extras) as Record<string, unknown>,
        items: items.map((item) => ({ id: editorId("item"), def: structuredClone(item) })),
      };
    }),
  };
}

/** modelo do editor -> schema. Só código e rótulo são aparados; o restante sai como está. */
export function toSchema(doc: EditorDoc): TemplateSchema {
  return {
    ...doc.extras,
    sections: doc.sections.map((section) => ({
      ...section.extras,
      code: section.code.trim(),
      label: section.label.trim(),
      items: section.items.map(({ def }) => ({ ...def, code: def.code.trim(), label: def.label.trim() })),
    })),
  } as TemplateSchema;
}

interface PatchOptions {
  /** Chaves cujo "" é um valor válido (code/label). */
  keepEmpty?: string[];
  /** `false` é tratado como ausente (switches opcionais). */
  dropFalse?: boolean;
}

/** Aplica o patch removendo chaves vazias (undefined, "", [] e, se pedido, false) em vez de emiti-las. */
export function applyPatch<T extends object>(base: T, patch: Partial<T>, options: PatchOptions = {}): T {
  const isEmpty = (key: string, value: unknown): boolean => value === undefined || value === null
    || (typeof value === "string" && value === "" && !options.keepEmpty?.includes(key))
    || (Array.isArray(value) && value.length === 0)
    || (options.dropFalse === true && value === false);
  const dropped = new Set(Object.entries(patch).filter(([key, value]) => isEmpty(key, value)).map(([key]) => key));
  return Object.fromEntries(Object.entries({ ...base, ...patch }).filter(([key]) => !dropped.has(key))) as T;
}

export const patchItem = (def: ItemDef, patch: Partial<ItemDef>): ItemDef => applyPatch(def, patch, { keepEmpty: ["code", "label"] });

export function patchConfig(def: ItemDef, patch: Partial<ItemConfig>): ItemDef {
  const config = applyPatch<ItemConfig>(def.config ?? {}, patch, { dropFalse: true });
  const { config: _previous, ...rest } = def;
  void _previous;
  return Object.keys(config).length > 0 ? { ...rest, config } : rest;
}

/** Troca o tipo limpando tudo o que não pertence ao tipo novo (opções, config, saltos de opção, NC, LGPD). */
export function changeItemType(def: ItemDef, type: ItemType): ItemDef {
  if (def.type === type) return def;
  const out: ItemDef = { ...def, type };
  const allowed = new Set(configKeysFor(type));
  if (def.config) {
    const kept = Object.fromEntries(Object.entries(def.config).filter(([key]) => allowed.has(key)));
    if (Object.keys(kept).length > 0) out.config = kept as ItemConfig;
    else delete out.config;
  }
  if (!usesOptions(type)) delete out.options;
  else if (out.options && !supportsOptionJump(type)) out.options = out.options.map(({ next_item_code: _jump, ...option }) => { void _jump; return option; });
  if (isDisplayOnly(type, out.config) && usesOptions(type)) delete out.options;
  if (!supportsConfidential(type)) { delete out.confidential; delete out.classification; }
  if (!supportsCustomField(type, out.config)) delete out.update_custom_field_code;
  if (!canResultNok(type)) { delete out.severity; delete out.nc_category_code; delete out.photo_required_on_nok; delete out.blocks_vehicle_on_nok; }
  if (type === "single_choice" && (out.options?.length ?? 0) === 0) out.options = yesNoOptions();
  return out;
}

/** Opções "Sim" e "Não" (atenção desligada: o administrador marca qual delas é a de atenção). */
export function yesNoOptions(): OptionDef[] {
  const yes = { code: slugifyCode("Sim", []), label: "Sim" };
  return [yes, { code: slugifyCode("Não", [yes.code]), label: "Não" }];
}

export function flatItems(sections: EditorSection[]): EditorItem[] {
  return sections.flatMap((section) => section.items);
}

/** Destinos válidos de "Ir para": apenas itens POSTERIORES na ordem achatada. */
export function jumpTargetsAfter(sections: EditorSection[], itemId: string): JumpTarget[] {
  const flat = flatItems(sections);
  const index = flat.findIndex((item) => item.id === itemId);
  if (index < 0) return [];
  return flat.slice(index + 1).filter((item) => item.def.code.trim() !== "").map((item) => ({ code: item.def.code.trim(), label: item.def.label.trim() || item.def.code.trim() }));
}

/** Itens ANTERIORES na ordem achatada (para `asset_ref_item_code`). */
export function itemsBefore(sections: EditorSection[], itemId: string): JumpTarget[] {
  const flat = flatItems(sections);
  const index = flat.findIndex((item) => item.id === itemId);
  if (index < 0) return [];
  return flat.slice(0, index).filter((item) => item.def.code.trim() !== "").map((item) => ({ code: item.def.code.trim(), label: item.def.label.trim() || item.def.code.trim() }));
}

/**
 * Renomear o código de um item: reescreve os saltos (do item e de opções) e `asset_ref_item_code`
 * que apontavam para o código antigo. Não reescreve se o código novo for vazio ou já pertencer a
 * outro item (o salto passaria a apontar para o item errado).
 */
export function rewriteCodeReferences(sections: EditorSection[], oldCode: string, newCode: string): EditorSection[] {
  const from = oldCode.trim();
  const to = newCode.trim();
  if (!from || !to || from === to) return sections;
  if (flatItems(sections).filter((item) => item.def.code.trim() === to).length > 1) return sections;
  let changed = false;
  const next = sections.map((section) => ({
    ...section,
    items: section.items.map((item) => {
      let def = item.def;
      if (def.next_item_code === from) def = { ...def, next_item_code: to };
      if (def.options?.some((option) => option.next_item_code === from)) {
        def = { ...def, options: def.options.map((option) => (option.next_item_code === from ? { ...option, next_item_code: to } : option)) };
      }
      if (def.config?.asset_ref_item_code === from) def = { ...def, config: { ...def.config, asset_ref_item_code: to } };
      if (def === item.def) return item;
      changed = true;
      return { ...item, def };
    }),
  }));
  return changed ? next : sections;
}

function displayName(def: ItemDef): string {
  return def.label.trim() || def.code.trim() || "sem nome";
}

/**
 * Limpa saltos que passaram a apontar para trás ou para item inexistente (depois de remover ou
 * reordenar). `cleared` traz uma frase por salto removido, para avisar o usuário.
 */
export function sanitizeJumps(sections: EditorSection[]): { sections: EditorSection[]; cleared: string[] } {
  const flat = flatItems(sections);
  const indexByCode = new Map<string, number>();
  flat.forEach((item, index) => { const code = item.def.code.trim(); if (code && !indexByCode.has(code)) indexByCode.set(code, index); });
  const cleared: string[] = [];
  const valid = (target: string | undefined, from: number): boolean => {
    if (!target || target === END_JUMP) return true;
    const to = indexByCode.get(target);
    return to !== undefined && to > from;
  };
  let position = -1;
  const next = sections.map((section) => ({
    ...section,
    items: section.items.map((item) => {
      position += 1;
      const from = position;
      let def = item.def;
      if (!valid(def.next_item_code, from)) {
        cleared.push(`O salto do item “${displayName(def)}” para “${def.next_item_code}” foi removido: o destino não vem mais depois dele.`);
        def = patchItem(def, { next_item_code: undefined });
      }
      const assetRef = def.config?.asset_ref_item_code;
      if (assetRef) {
        const target = indexByCode.get(assetRef);
        if (target === undefined || target >= from) {
          cleared.push(`A referência do item “${displayName(def)}” ao item “${assetRef}” foi removida: o item referenciado não vem mais antes dele.`);
          def = patchConfig(def, { asset_ref_item_code: undefined });
        }
      }
      if (def.options?.some((option) => !valid(option.next_item_code, from))) {
        const options = def.options.map((option) => {
          if (valid(option.next_item_code, from)) return option;
          cleared.push(`O salto da opção “${option.label || option.code}” do item “${displayName(def)}” para “${option.next_item_code}” foi removido: o destino não vem mais depois do item.`);
          return applyPatch(option, { next_item_code: undefined });
        });
        def = { ...def, options };
      }
      return def === item.def ? item : { ...item, def };
    }),
  }));
  return { sections: cleared.length > 0 ? next : sections, cleared };
}

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function duplicateOf(values: string[]): string | undefined {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) return value;
    seen.add(value);
  }
  return undefined;
}

function validateItem(def: ItemDef, position: number, indexByCode: Map<string, number>, categoryCodes: string[] | undefined, customFieldCodes: string[] | undefined): string | undefined {
  const name = `Item “${displayName(def)}”`;
  const config = def.config;
  const type = def.type;
  const checkJump = (target: string | undefined, where: string): string | undefined => {
    if (!target || target === END_JUMP) return undefined;
    const to = indexByCode.get(target);
    if (to === undefined) return `${name}: ${where} aponta para “${target}”, que não existe.`;
    if (to <= position) return `${name}: ${where} aponta para “${target}”, que não vem depois deste item.`;
    return undefined;
  };
  if ((def.help_text?.length ?? 0) > 250) return `${name}: o texto de ajuda passa de 250 caracteres.`;
  if (def.nc_category_code && categoryCodes && !categoryCodes.includes(def.nc_category_code)) return `${name}: a categoria de não conformidade “${def.nc_category_code}” não existe nesta empresa. Escolha outra ou “Sem categoria”.`;
  if (def.update_custom_field_code && customFieldCodes && def.update_custom_field_code !== "odometer_km" && !customFieldCodes.includes(def.update_custom_field_code)) return `${name}: o campo do ativo “${def.update_custom_field_code}” não existe nesta empresa. Escolha outro ou “Não atualizar”.`;
  const jump = checkJump(def.next_item_code, "o salto “Ir para”");
  if (jump) return jump;
  if (def.confidential && !supportsConfidential(type)) return `${name}: este tipo de pergunta não pode ser um dado protegido.`;
  if (def.update_custom_field_code && !supportsCustomField(type, config)) return `${name}: este tipo de pergunta não pode atualizar campo do ativo.`;

  const asBlock = type === "os_category" && config?.use_as_block === true;
  if (usesOptions(type)) {
    const options = def.options ?? [];
    if (asBlock) {
      if (options.length > 0) return `${name}: categoria fixa da O.S. não tem opções.`;
      if (!config?.fixed_category_code) return `${name}: escolha a categoria fixa da O.S.`;
      if (categoryCodes && !categoryCodes.includes(config.fixed_category_code)) return `${name}: a categoria fixa “${config.fixed_category_code}” não existe.`;
    } else {
      if (options.length === 0) return `${name}: adicione pelo menos uma opção.`;
      for (const option of options) {
        if (!option.code.trim()) return `${name}: há uma opção sem nome interno (abra “Opções avançadas”).`;
        if (!option.label.trim()) return `${name}: a opção “${option.code}” está sem nome na tela.`;
        if (type === "multiple_choice" && option.next_item_code) return `${name}: múltipla escolha não aceita “Ir para” por opção.`;
        const optionJump = checkJump(option.next_item_code, `o “Ir para” da opção “${option.label}”`);
        if (optionJump) return optionJump;
      }
      const repeated = duplicateOf(options.map((option) => option.code.trim()));
      if (repeated) return `${name}: o nome interno da opção “${repeated}” está repetido.`;
    }
  }
  if (type === "os_appointment") {
    const appointments = config?.appointments ?? [];
    if (appointments.length === 0 && !config?.allow_dynamic_appointments) return `${name}: adicione pelo menos um apontamento ou permita apontamentos livres.`;
    for (const appointment of appointments) {
      if (!appointment.code.trim()) return `${name}: há um apontamento sem nome interno (abra “Opções avançadas”).`;
      if (!appointment.label.trim()) return `${name}: o apontamento “${appointment.code}” está sem nome na tela.`;
    }
    const repeated = duplicateOf(appointments.map((appointment) => appointment.code.trim()));
    if (repeated) return `${name}: o nome interno do apontamento “${repeated}” está repetido.`;
  }
  if (config?.guide_image_url && !isHttpUrl(config.guide_image_url)) return `${name}: o endereço da imagem de exemplo precisa começar com http:// ou https://.`;
  if (config?.asset_ref_item_code) {
    const target = indexByCode.get(config.asset_ref_item_code);
    if (target === undefined) return `${name}: o item de referência “${config.asset_ref_item_code}” não existe.`;
    if (target >= position) return `${name}: o item de referência “${config.asset_ref_item_code}” precisa vir antes deste item.`;
  }
  if (config?.min_length !== undefined && config.max_length !== undefined && config.min_length > config.max_length) return `${name}: o mínimo de caracteres é maior que o máximo.`;
  if (config?.media_limit !== undefined && (config.media_limit < 1 || config.media_limit > 5)) return `${name}: o limite de arquivos deve ficar entre 1 e 5.`;
  const mediaProblem = mediaMinProblem(config?.media_min, config?.media_limit);
  if (mediaProblem) return `${name}: ${mediaProblem}`;
  return undefined;
}

/** Valida a quantidade mínima de mídia: inteiro >= 1 e, havendo limite, não maior que ele. */
export function mediaMinProblem(min: number | undefined, limit: number | undefined): string | undefined {
  if (min === undefined) return undefined;
  if (!Number.isInteger(min) || min < 1) return "a quantidade mínima de arquivos deve ser um número inteiro a partir de 1.";
  if (limit !== undefined && min > limit) return `a quantidade mínima (${min}) não pode ser maior que o limite de arquivos (${limit}).`;
  return undefined;
}

/** Uma pendência que impede PUBLICAR: a frase e a seção/questão a que ela se refere (quando houver). */
export interface FormProblem {
  message: string;
  sectionId?: string;
  itemId?: string;
}

/**
 * Espelha a SPEC §4. Devolve TODAS as pendências para publicar (no máximo uma por seção/questão), na
 * mesma ordem em que `validationMessage` as acharia. `categoryCodes` e `customFieldCodes` (opcionais; `undefined` = não deu para carregar) valem para a categoria de NC,
 * a categoria fixa da O.S. e o campo do ativo que a resposta atualiza.
 */
export function listProblems(sections: EditorSection[], categoryCodes?: string[], customFieldCodes?: string[]): FormProblem[] {
  if (sections.length === 0) return [{ message: "Adicione pelo menos uma seção para poder publicar." }];
  const problems: FormProblem[] = [];
  const flagged = new Set<string>();
  const flag = (message: string, target: { sectionId?: string; itemId?: string }) => {
    problems.push({ message, ...target });
    if (target.itemId) flagged.add(target.itemId);
  };
  const sectionCodes = new Set<string>();
  const itemCodes = new Set<string>();
  for (const section of sections) {
    const code = section.code.trim();
    if (!code || !section.label.trim()) flag("Preencha o nome na tela de todas as seções. Se o nome interno estiver vazio, abra “Opções avançadas”.", { sectionId: section.id });
    else if (sectionCodes.has(code)) flag(`O nome interno de seção “${code}” está duplicado (abra “Opções avançadas”).`, { sectionId: section.id });
    if (code) sectionCodes.add(code);
    if (section.items.length === 0 && !problems.some((problem) => problem.sectionId === section.id)) flag(`Adicione pelo menos um item à seção “${section.label || section.code}”.`, { sectionId: section.id });
    for (const { id, def } of section.items) {
      const itemCode = def.code.trim();
      if (!itemCode || !def.label.trim()) flag("Preencha o nome na tela de todos os itens. Se o nome interno estiver vazio, abra “Opções avançadas”.", { itemId: id });
      else if (itemCodes.has(itemCode)) flag(`O nome interno de item “${itemCode}” está duplicado (abra “Opções avançadas”).`, { itemId: id });
      if (itemCode) itemCodes.add(itemCode);
    }
  }
  const flat = flatItems(sections);
  const secondOf = (type: ItemDef["type"]): EditorItem | undefined => flat.filter(({ def }) => def.type === type)[1];
  const secondIntro = secondOf("intro");
  if (secondIntro) flag("O formulário pode ter no máximo um item de Introdução.", { itemId: secondIntro.id });
  const secondConclusion = secondOf("conclusion");
  if (secondConclusion) flag("O formulário pode ter no máximo um item de Conclusão.", { itemId: secondConclusion.id });
  const indexByCode = new Map(flat.map(({ def }, index) => [def.code.trim(), index] as const));
  for (let position = 0; position < flat.length; position += 1) {
    const item = flat[position];
    if (!item || flagged.has(item.id)) continue;
    const problem = validateItem(item.def, position, indexByCode, categoryCodes, customFieldCodes);
    if (problem) flag(problem, { itemId: item.id });
  }
  return problems;
}

/** Primeira pendência para publicar, ou `undefined` quando o formulário está pronto. */
export function validationMessage(sections: EditorSection[], categoryCodes?: string[]): string | undefined {
  return listProblems(sections, categoryCodes)[0]?.message;
}

/** Limites que o servidor aplica a um rascunho (espelham `validateDraftStructure` em templates.go). */
export const DRAFT_LIMITS = { sections: 200, items: 1000, options: 200, appointments: 200, codeLength: 200, labelLength: 1000 } as const;

function repeatedFilled(values: string[]): string | undefined {
  return duplicateOf(values.map((value) => value.trim()).filter((value) => value !== ""));
}

/**
 * Estrutura mínima para SALVAR um rascunho (o servidor recusa o resto): ao menos uma seção, limites de
 * tamanho e códigos não repetidos quando preenchidos. Tudo o mais só é exigido para publicar.
 */
export function draftSaveMessage(sections: EditorSection[]): string | undefined {
  if (sections.length === 0) return "Adicione pelo menos uma seção para poder salvar o rascunho.";
  if (sections.length > DRAFT_LIMITS.sections) return `O formulário pode ter no máximo ${DRAFT_LIMITS.sections} seções.`;
  if (flatItems(sections).length > DRAFT_LIMITS.items) return `O formulário pode ter no máximo ${DRAFT_LIMITS.items} questões.`;
  const tooLong = (code: string, label: string) => code.length > DRAFT_LIMITS.codeLength || label.length > DRAFT_LIMITS.labelLength;
  const sectionRepeat = repeatedFilled(sections.map((section) => section.code));
  if (sectionRepeat) return `O nome interno de seção “${sectionRepeat}” está duplicado (abra “Opções avançadas”).`;
  const itemRepeat = repeatedFilled(flatItems(sections).map((item) => item.def.code));
  if (itemRepeat) return `O nome interno de item “${itemRepeat}” está duplicado (abra “Opções avançadas”).`;
  for (const section of sections) {
    if (tooLong(section.code, section.label)) return `O nome da seção “${section.label.slice(0, 40)}” é grande demais.`;
    for (const { def } of section.items) {
      const name = displayName(def).slice(0, 40);
      if (tooLong(def.code, def.label)) return `O nome do item “${name}” é grande demais.`;
      const options = def.options ?? [];
      if (options.length > DRAFT_LIMITS.options) return `Item “${name}”: no máximo ${DRAFT_LIMITS.options} opções.`;
      if (options.some((option) => tooLong(option.code, option.label))) return `Item “${name}”: o nome de uma opção é grande demais.`;
      const optionRepeat = repeatedFilled(options.map((option) => option.code));
      if (optionRepeat) return `Item “${name}”: o nome interno da opção “${optionRepeat}” está repetido.`;
      const appointments = def.config?.appointments ?? [];
      if (appointments.length > DRAFT_LIMITS.appointments) return `Item “${name}”: no máximo ${DRAFT_LIMITS.appointments} apontamentos.`;
      if (appointments.some((appointment) => tooLong(appointment.code, appointment.label))) return `Item “${name}”: o nome de um apontamento é grande demais.`;
      const appointmentRepeat = repeatedFilled(appointments.map((appointment) => appointment.code));
      if (appointmentRepeat) return `Item “${name}”: o nome interno do apontamento “${appointmentRepeat}” está repetido.`;
    }
  }
  return undefined;
}
