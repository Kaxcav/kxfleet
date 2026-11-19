/**
 * Regras de exibição do treinamento: funções puras (sem tela, sem armazenamento), todas testadas.
 *
 * Em uma frase: o treinamento abre sozinho uma única vez por usuário e por versão, só se a empresa e a
 * pessoa não o desligaram, nunca por cima de uma tela carregando, de um erro, de um diálogo ou de quem está digitando.
 */
import type { PageState, Training, TrainingOutcome, TrainingProgress, TrainingStatus } from "./types";

export function emptyProgress(): TrainingProgress {
  return { optOut: false, records: {} };
}

/** "novo" quando nunca foi visto OU quando o texto ganhou versão nova desde a última vez. */
export function trainingStatus(training: Training, progress: TrainingProgress): TrainingStatus {
  const record = progress.records[training.id];
  if (!record || record.version < training.version) return "novo";
  return record.outcome;
}

export function normalizePath(pathname: string): string {
  const clean = pathname.split("?")[0]?.split("#")[0] ?? "/";
  return clean.length > 1 ? clean.replace(/\/+$/, "") : "/";
}

export type AutoStartReason =
  | "ok"
  | "treinamento-ativo"
  | "ja-mostrado-nesta-visita"
  | "empresa-desligou"
  | "acesso-carregando"
  | "usuario-desligou"
  | "pagina-carregando"
  | "pagina-com-erro"
  | "dialogo-aberto"
  | "usuario-digitando"
  | "tela-indisponivel"
  | "sem-treinamento";

export interface AutoStartContext {
  trainings: readonly Training[];
  pathname: string;
  progress: TrainingProgress;
  /** Chave `ajuda.treinamento` da Central de controle (ausente = ligada). */
  companyEnabled: boolean;
  /** Falso enquanto a projeção de acesso da empresa ainda carrega. */
  accessReady: boolean;
  isAdmin: boolean;
  pageState: PageState;
  /** Já existe um treinamento aberto. */
  active: boolean;
  /** Já abriu um treinamento sozinho nesta visita à tela (um por vez, sem encadear). */
  autoStartedThisVisit: boolean;
  dialogOpen: boolean;
  /** Foco em campo de digitação: a pessoa está trabalhando. */
  userTyping: boolean;
  /** A tela está habilitada pela Central de controle. */
  screenEnabled: boolean;
}

export interface AutoStartDecision {
  start: boolean;
  reason: AutoStartReason;
  training?: Training;
}

/**
 * A rota do treinamento bate com o endereço atual? Segmento `$nome` vale para qualquer valor
 * ("/cadastros/templates/$id" bate com "/cadastros/templates/abc123"), igual às rotas do roteador.
 */
export function screenMatches(screen: string, pathname: string): boolean {
  const wanted = normalizePath(screen).split("/");
  const actual = normalizePath(pathname).split("/");
  if (wanted.length !== actual.length) return false;
  return wanted.every((segment, index) => (segment.startsWith("$") ? (actual[index] ?? "") !== "" : segment === actual[index]));
}

/** Treinamentos desta tela que o usuário pode ver (o de administrador só para administradores). */
export function trainingsForScreen(trainings: readonly Training[], pathname: string, isAdmin: boolean): Training[] {
  return trainings.filter((training) => screenMatches(training.screen, pathname) && (!training.adminOnly || isAdmin));
}

/** Decide se um treinamento abre sozinho agora. A ordem dos testes é a ordem de importância do motivo. */
export function decideAutoStart(context: AutoStartContext): AutoStartDecision {
  if (context.active) return { start: false, reason: "treinamento-ativo" };
  if (context.autoStartedThisVisit) return { start: false, reason: "ja-mostrado-nesta-visita" };
  if (!context.accessReady) return { start: false, reason: "acesso-carregando" };
  if (!context.companyEnabled) return { start: false, reason: "empresa-desligou" };
  if (context.progress.optOut) return { start: false, reason: "usuario-desligou" };
  const candidates = trainingsForScreen(context.trainings, context.pathname, context.isAdmin);
  const due = candidates.find((training) => trainingStatus(training, context.progress) === "novo");
  if (!due) return { start: false, reason: "sem-treinamento" };
  if (!context.screenEnabled) return { start: false, reason: "tela-indisponivel" };
  if (context.pageState === "carregando") return { start: false, reason: "pagina-carregando" };
  if (context.pageState === "erro") return { start: false, reason: "pagina-com-erro" };
  if (context.dialogOpen) return { start: false, reason: "dialogo-aberto" };
  if (context.userTyping) return { start: false, reason: "usuario-digitando" };
  return { start: true, reason: "ok", training: due };
}

/** Lê os sinais da página (vindos do DOM) e diz se ela está pronta para um balão. */
export function pageStateFromSignals(signals: { hasHeading: boolean; loadingMarkers: number; errorMarkers: number }): PageState {
  if (signals.errorMarkers > 0) return "erro";
  if (signals.loadingMarkers > 0 || !signals.hasHeading) return "carregando";
  return "pronta";
}

/** Grava o resultado. Um registro de versão mais nova nunca é rebaixado por uma versão antiga. */
export function withRecord(progress: TrainingProgress, training: Training, outcome: TrainingOutcome, now: Date): TrainingProgress {
  const current = progress.records[training.id];
  if (current && current.version > training.version) return progress;
  return {
    ...progress,
    records: { ...progress.records, [training.id]: { version: training.version, outcome, at: now.toISOString() } },
  };
}

export function withOptOut(progress: TrainingProgress, optOut: boolean): TrainingProgress {
  return progress.optOut === optOut ? progress : { ...progress, optOut };
}

/**
 * Passos que dá para mostrar agora: os sem âncora sempre; os ancorados só se o elemento existe e está visível.
 * Se o treinamento tem passos ancorados e nenhum está visível, não começa (lista vazia).
 */
export function playableStepIds(steps: readonly { id: string; anchored: boolean }[], visible: (id: string) => boolean): string[] {
  const anyAnchored = steps.some((step) => step.anchored);
  const anyAnchoredVisible = steps.some((step) => step.anchored && visible(step.id));
  if (anyAnchored && !anyAnchoredVisible) return [];
  return steps.filter((step) => !step.anchored || visible(step.id)).map((step) => step.id);
}

/** Sinais extraídos de uma camada sobreposta do DOM (diálogo, gaveta, menu) para decidir se pausa o balão. */
export interface OverlayDescriptor {
  insideBalloon: boolean;
  dataState: string | null;
  hidden: boolean;
  ariaHidden: boolean;
  isDialogTagOpen: boolean;
  displayNone: boolean;
  visibilityHidden: boolean;
  hasBox: boolean;
}

/**
 * Verdadeiro quando o elemento representa um diálogo, gaveta ou menu aberto que deve esconder o balão.
 * Ignora o próprio balão e elementos já em animação de fechamento (`data-state="closed"`).
 */
export function isBlockingOverlay(overlay: OverlayDescriptor): boolean {
  if (overlay.insideBalloon || overlay.hidden || overlay.ariaHidden) return false;
  if (overlay.dataState === "closed") return false;
  if (overlay.displayNone || overlay.visibilityHidden) return false;
  if (overlay.dataState === "open" || overlay.isDialogTagOpen) return true;
  return overlay.hasBox;
}

/** O balão só aparece enquanto há treinamento ativo com passo válido e nenhum diálogo aberto o pausou. */
export function isBalloonVisible(state: { active: boolean; hasStep: boolean; paused: boolean }): boolean {
  return state.active && state.hasStep && !state.paused;
}
