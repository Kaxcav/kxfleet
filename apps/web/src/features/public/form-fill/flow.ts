import { freeObjectBlank } from "./free-object";
import { readAppointments } from "./answers";
import { isBlockCategory, isFlowItem, isPresentationType, isRequired, itemClass } from "./item-types";
import { toDisplay } from "./masks";
import { mediaCountLabel, filesOf } from "./media-rules";
import { flattenItems, pathAnswersOf, reachableItems, type PathAnswers } from "./path";
import type { DraftAnswer, DraftAnswers, FillFile, FormItem, FormSchema, FormSection } from "./types";

// Fluxo "uma questão por tela": navegação PURA sobre o caminho alcançável. Nada aqui toca em tela ou rede.

/** Uma tela do fluxo: um item do caminho, a assinatura final (quando exigida) ou a tela final (sempre a última). */
export type FlowStep = { kind: "item"; code: string } | { kind: "signature" } | { kind: "final" };

export interface FlowEntry {
  item: FormItem;
  section: FormSection;
}

/** Itens do caminho percorrido, na ordem, que viram tela. */
export function flowEntries(schema: FormSchema, answers: PathAnswers): FlowEntry[] {
  const reachable = new Set(reachableItems(schema, answers));
  const seen = new Set<string>();
  const entries: FlowEntry[] = [];
  for (const { item, section } of flattenItems(schema)) {
    if (!reachable.has(item.code) || seen.has(item.code) || !isFlowItem(item)) continue;
    seen.add(item.code);
    entries.push({ item, section });
  }
  return entries;
}

/** Todas as telas do caminho, na ordem, terminando na assinatura final (se houver) e na tela final. */
export function flowSteps(schema: FormSchema, answers: PathAnswers, withSignature: boolean): FlowStep[] {
  const steps: FlowStep[] = flowEntries(schema, answers).map((entry) => ({ kind: "item", code: entry.item.code }));
  if (withSignature) steps.push({ kind: "signature" });
  steps.push({ kind: "final" });
  return steps;
}

export function sameStep(a: FlowStep, b: FlowStep): boolean {
  if (a.kind !== b.kind) return false;
  return a.kind === "item" && b.kind === "item" ? a.code === b.code : true;
}

function indexOfStep(steps: readonly FlowStep[], step: FlowStep): number {
  return steps.findIndex((candidate) => sameStep(candidate, step));
}

export function firstStep(schema: FormSchema, answers: PathAnswers, withSignature: boolean): FlowStep {
  return flowSteps(schema, answers, withSignature)[0] ?? { kind: "final" };
}

/** Próxima tela depois de `current`; tela fora do caminho recomeça do primeiro. */
export function nextStep(schema: FormSchema, answers: PathAnswers, withSignature: boolean, current: FlowStep): FlowStep {
  const steps = flowSteps(schema, answers, withSignature);
  const index = indexOfStep(steps, current);
  if (index < 0) return steps[0] ?? { kind: "final" };
  return steps[index + 1] ?? { kind: "final" };
}

/** Tela anterior pelo caminho percorrido; `undefined` na primeira (o botão `Anterior` some). */
export function previousStep(schema: FormSchema, answers: PathAnswers, withSignature: boolean, current: FlowStep): FlowStep | undefined {
  const steps = flowSteps(schema, answers, withSignature);
  const index = indexOfStep(steps, current);
  if (index <= 0) return undefined;
  return steps[index - 1];
}

/**
 * Progresso: round((posição do item na lista achatada + 1) × 100 / (total de itens + telas extras)); as telas
 * extras são a assinatura (se houver) e a tela final, que fecha em 100%.
 */
export function progressPercent(schema: FormSchema, step: FlowStep, withSignature: boolean): number {
  if (step.kind === "final") return 100;
  const flat = flattenItems(schema);
  const extras = withSignature ? 2 : 1;
  if (step.kind === "signature") return Math.round(((flat.length + 1) * 100) / (flat.length + extras));
  const index = flat.findIndex((entry) => entry.item.code === step.code);
  if (index < 0) return 0;
  return Math.round(((index + 1) * 100) / (flat.length + extras));
}

/**
 * Para onde ir depois de confirmar uma questão aberta pela pré-visualização: de volta a ela, se continua
 * no caminho (o destino do salto não mudou); senão, segue o caminho normal a partir da editada.
 */
export function stepAfterPreviewEdit(
  schema: FormSchema,
  answers: PathAnswers,
  withSignature: boolean,
  editedCode: string,
  previewCode: string,
): FlowStep {
  const inPath = flowEntries(schema, answers).some((entry) => entry.item.code === previewCode);
  return inPath ? { kind: "item", code: previewCode } : nextStep(schema, answers, withSignature, { kind: "item", code: editedCode });
}

// --- Pré-visualização ---

export const UNANSWERED_TEXT = "Questão não respondida";
export const FILLED_TEXT = "Questão preenchida";

const CONFORMITY_LABEL: Record<string, string> = { ok: "OK", nok: "Não OK", na: "N/A" };

export interface AnswerSummary {
  answered: boolean;
  /** Vazio quando não respondida (a tela mostra `Questão não respondida`). */
  text: string;
}

export function answerSummary(item: FormItem, answer: DraftAnswer | undefined, files: readonly FillFile[]): AnswerSummary {
  const none: AnswerSummary = { answered: false, text: "" };
  const done = (text: string): AnswerSummary => ({ answered: true, text });
  switch (itemClass(item)) {
    case "conformity":
      return answer ? done(CONFORMITY_LABEL[answer.answer] ?? answer.answer) : none;
    case "numeric": {
      if (!answer) return none;
      const raw = answer.numberInput?.trim() || (answer.valueNumber === null ? "" : String(answer.valueNumber));
      return raw ? done(raw) : none;
    }
    case "text": {
      const value = answer?.valueText?.trim() ?? "";
      return value ? done(toDisplay(item.type, value)) : none;
    }
    case "single_choice":
    case "multiple_choice": {
      const chosen = answer?.valueOptions ?? [];
      const labels = chosen.map((code) => item.options?.find((option) => option.code === code)?.label ?? code);
      return labels.length > 0 ? done(labels.join(", ")) : none;
    }
    case "appointments":
      return readAppointments(answer).appointments.length > 0 ? done(FILLED_TEXT) : none;
    case "free_object":
      return answer && !freeObjectBlank(item, answer) ? done(FILLED_TEXT) : none;
    case "media": {
      const own = filesOf(item, files);
      if (own.length === 0) return none;
      if (item.type === "signature") return done("Assinada");
      if (item.type === "attachment") return done(`${own.length} arquivo(s)`);
      return done(mediaCountLabel(item, own.length));
    }
    default:
      return none;
  }
}

export interface PreviewRow {
  /** Código do item (para reabrir a questão). */
  code: string;
  /** `01.`, `02.`… */
  number: string;
  title: string;
  required: boolean;
  summary: AnswerSummary;
}

/** Itens que entram na pré-visualização: perguntas (não as telas de apresentação). */
export function isPreviewQuestion(item: FormItem): boolean {
  return isFlowItem(item) && !isPresentationType(item);
}

/** Lista da pré-visualização: as questões do caminho percorrido ATÉ a própria pré-visualização, numeradas. */
export function previewRows(
  schema: FormSchema,
  answers: DraftAnswers,
  files: readonly FillFile[],
  previewCode?: string,
): PreviewRow[] {
  const rows: PreviewRow[] = [];
  for (const { item } of flowEntries(schema, pathAnswersOf(answers))) {
    if (previewCode !== undefined && item.code === previewCode) break;
    if (!isPreviewQuestion(item)) continue;
    rows.push({
      code: item.code,
      number: `${String(rows.length + 1).padStart(2, "0")}.`,
      title: item.label,
      required: isRequired(item),
      summary: answerSummary(item, answers[item.code], files),
    });
  }
  return rows;
}

/** Perguntas que a tela não consegue apresentar (tipo desconhecido): são puladas, e a tela avisa quais. */
export function unsupportedItems(schema: FormSchema, answers: PathAnswers): FormItem[] {
  const reachable = new Set(reachableItems(schema, answers));
  return flattenItems(schema)
    .map((entry) => entry.item)
    .filter((item) => reachable.has(item.code) && !isFlowItem(item) && !isBlockCategory(item) && itemClass(item) === "display");
}
