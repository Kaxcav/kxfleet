import type { CapturedPhoto, DraftAnswer, TemplateItem } from "../../../types";

export interface ItemProps {
  item: TemplateItem;
  sectionCode: string;
  answer: DraftAnswer | undefined;
  photos: CapturedPhoto[];
  onChange: (next: DraftAnswer) => void;
  onAddPhoto: () => void;
}

/** Resposta nova com os padrões do contrato; os campos de `patch` sobrescrevem. */
export function baseAnswer(sectionCode: string, item: TemplateItem, patch: Partial<DraftAnswer> = {}): DraftAnswer {
  return { sectionCode, itemCode: item.code, answer: "ok", valueNumber: null, valueText: null, ...patch };
}
