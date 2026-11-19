import type { Schema } from "../../shared/api";

export type TemplateSchema = Schema["TemplateSchema"];
export type ItemType = Schema["ItemType"];

/*
 * O gerador de tipos marca como obrigatórios os campos com default (required, attention, critical,
 * photo_required_on_nok, blocks_vehicle_on_nok). O editor não emite chaves que o original não tinha
 * (o servidor aplica o default), então trabalhamos com esses campos opcionais.
 */
type Relax<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>;
export type OptionDef = Relax<Schema["TemplateOptionDef"], "attention">;
export type AppointmentDef = Relax<Schema["TemplateAppointmentDef"], "critical">;
export type ItemConfig = Omit<Schema["TemplateItemConfig"], "appointments"> & { appointments?: AppointmentDef[] };
export type ItemDef = Omit<Relax<Schema["TemplateItemDef"], "required" | "photo_required_on_nok" | "blocks_vehicle_on_nok">, "options" | "config"> & {
  options?: OptionDef[];
  config?: ItemConfig;
};
export type SectionDef = Omit<TemplateSchema["sections"][number], "items"> & { items: ItemDef[] };
/** Schema aceito pelo editor: o do contrato ou o mesmo com os campos com default omitidos. */
export type EditableSchema = Omit<TemplateSchema, "sections"> & { sections: SectionDef[] };
export type Severity = Schema["Severity"];
export type NcCategory = Schema["NCCategory"];

/** Item do editor: o `def` é o próprio objeto do contrato (preserva campos que a tela não edita). */
export interface EditorItem {
  id: string;
  def: ItemDef;
}

export interface EditorSection {
  id: string;
  code: string;
  label: string;
  /** Campos da seção que a tela não edita (preservados no round-trip). */
  extras: Record<string, unknown>;
  items: EditorItem[];
}

export interface EditorDoc {
  /** Campos do schema fora de `sections` (ex.: settings), preservados no round-trip. */
  extras: Record<string, unknown>;
  sections: EditorSection[];
}

export interface CustomFieldOption {
  code: string;
  label: string;
}

/** Item posterior disponível como destino de salto. */
export interface JumpTarget {
  code: string;
  label: string;
}

export interface ItemCallbacks {
  /** `undefined`, "" e [] removem a chave opcional do item. */
  updateItem(itemId: string, patch: Partial<ItemDef>): void;
  updateConfig(itemId: string, patch: Partial<ItemConfig>): void;
  changeType(itemId: string, type: ItemType): void;
  removeItem(itemId: string): void;
  /** Copia a questão logo abaixo da original e leva o foco para a cópia. */
  duplicateItem(itemId: string): void;
  /** Cria uma questão nova e vazia logo acima ou logo abaixo da questão indicada. */
  addItemNextTo(itemId: string, where: "above" | "below"): void;
  /** Move a questão uma posição para cima ou para baixo dentro da seção. */
  moveItem(itemId: string, direction: "up" | "down"): void;
  /** Chamado ao terminar de editar o código: reescreve saltos/referências que apontavam para o código antigo. */
  renameItemCode(itemId: string, oldCode: string, newCode: string): void;
}

export interface SectionCallbacks extends ItemCallbacks {
  updateSection(id: string, patch: Partial<Pick<EditorSection, "code" | "label">>): void;
  removeSection(id: string): void;
  duplicateSection(id: string): void;
  /** Move a seção uma posição para cima ou para baixo no formulário. */
  moveSection(id: string, direction: "up" | "down"): void;
  addItem(sectionId: string): void;
  /** Abre a caixa "Adicionar várias questões" da seção. */
  openBulkAdd(sectionId: string): void;
}

export const END_JUMP = "$end";
