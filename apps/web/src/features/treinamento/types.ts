/** Tipos do treinamento na tela. O conteúdo fica em `registry.ts`; as regras, em `rules.ts`. */

/** Onde o balão se apoia: `tour` = atributo `data-tour="..."`; `selector` = seletor CSS. */
export interface TourAnchor {
  tour?: string;
  selector?: string;
}

export interface TourStep {
  /** Identificador do passo, único dentro do treinamento. */
  id: string;
  /** Sem âncora, o balão aparece no centro da tela (serve também de recurso quando o menu está escondido). */
  anchor?: TourAnchor;
  title: string;
  text: string;
}

export interface Training {
  /** Identificador estável: é a chave do progresso guardado. Não mude depois de publicado. */
  id: string;
  /** Rota (caminho) da tela onde o treinamento começa. Segmento `$nome` vale para qualquer valor (ex.: um formulário aberto). */
  screen: string;
  /**
   * Só para `screen` com `$nome`: a tela para onde o "Ver de novo" leva quando a pessoa ainda não está
   * numa tela que combina. O treinamento abre assim que ela escolher um item.
   */
  replayPath?: string;
  /** Suba o número quando o texto mudar de verdade: quem já viu volta a ver uma vez. */
  version: number;
  title: string;
  /** Uma linha para a lista da página Ajuda. */
  summary: string;
  /** Só para administradores da empresa. */
  adminOnly?: boolean;
  steps: readonly TourStep[];
}

export type TrainingOutcome = "iniciado" | "concluido" | "pulado";

export interface TrainingRecord {
  version: number;
  outcome: TrainingOutcome;
  /** Data ISO do último registro. */
  at: string;
}

export interface TrainingProgress {
  /** O usuário escolheu "Não mostrar treinamentos". */
  optOut: boolean;
  records: Record<string, TrainingRecord>;
}

export type PageState = "carregando" | "erro" | "pronta";

/** Situação de um treinamento para o usuário. */
export type TrainingStatus = "novo" | "iniciado" | "concluido" | "pulado";

export const STATUS_LABELS: Record<TrainingStatus, string> = {
  novo: "Novo",
  iniciado: "Visto em parte",
  concluido: "Concluído",
  pulado: "Pulado",
};
