import type { CapturedPhoto, DraftAnswer, TemplateItem } from "../../../types";

/** Telas de captura abertas a partir do cartão do item. */
export type MediaRoute = "foto" | "video" | "assinatura" | "leitor";

export interface ItemProps {
  item: TemplateItem;
  sectionCode: string;
  answer: DraftAnswer | undefined;
  photos: CapturedPhoto[];
  onChange: (next: DraftAnswer) => void;
  onAddPhoto: () => void;
  /** Abre a tela de captura (câmera, vídeo, assinatura ou leitor de código). */
  onOpenMedia: (route: MediaRoute) => void;
  /** Anexa um arquivo já conferido (seletor de arquivos). Lança Error com a mensagem se o item recusar. */
  onAddFile: (file: CapturedPhoto) => void;
  onRemoveFile: (id: string) => void;
  /**
   * Fluxo "uma questão por tela" (SPEC onda 3 B): textos e placeholders da plataforma anterior.
   * Ausente = telas por seção, idênticas às de sempre.
   */
  question?: boolean;
  /** Escolha com auto-avanço (single_choice de até 2 opções e dropdown): recebe a resposta já marcada. */
  /** Pendência do item (já com o motivo em português): o cartão fica marcado quando a pessoa tenta avançar. */
  error?: string;
  onAutoAdvance?: (next: DraftAnswer) => void;
}

/** Resposta nova com os padrões do contrato; os campos de `patch` sobrescrevem. */
export function baseAnswer(sectionCode: string, item: TemplateItem, patch: Partial<DraftAnswer> = {}): DraftAnswer {
  return { sectionCode, itemCode: item.code, answer: "ok", valueNumber: null, valueText: null, ...patch };
}
