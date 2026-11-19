import { freeObjectBlank } from "./free-object";
import { readAppointments } from "./answers";
import { isBlockCategory, isFlowItem, isPresentationType, isRequired, itemClass } from "./item-types";
import { toDisplay } from "./masks";
import { mediaCountLabel, filesOf } from "./media-rules";
import { flattenItems, pathAnswersOf, reachableItems, type PathAnswers } from "./path";
import type { DraftAnswer, DraftAnswers, FillFile, FormItem, FormSchema, FormSection } from "./types";

// Navegação PURA sobre o caminho alcançável nos modos "Por seções" e "Uma questão por tela". Nada aqui toca em tela ou rede.

export type PresentationMode = "sections" | "one_per_screen";

/** Modo de exibição configurado no formulário: por seções (padrão do editor) ou uma questão por tela. */
export function presentationMode(schema: FormSchema): PresentationMode {
  return schema.settings?.presentation === "one_per_screen" ? "one_per_screen" : "sections";
}

/** Uma tela do fluxo: uma questão, uma seção inteira, a assinatura final (quando exigida) ou a tela final (sempre a última). */
export type FlowStep =
  | { kind: "item"; code: string }
  | { kind: "section"; code: string }
  | { kind: "signature" }
  | { kind: "final" };

export interface FlowEntry {
  item: FormItem;
  section: FormSection;
}

export interface SectionFlow {
  section: FormSection;
  items: FormItem[];
}

/** Itens do caminho percorrido, na ordem, que viram questão na tela. */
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

/** Seções com ao menos uma questão alcançável no caminho atual, na ordem do formulário. */
export function sectionFlows(schema: FormSchema, answers: PathAnswers): SectionFlow[] {
  const entries = flowEntries(schema, answers);
  const bySection = new Map<string, FormItem[]>();
  for (const entry of entries) {
    const list = bySection.get(entry.section.code);
    if (list) list.push(entry.item);
    else bySection.set(entry.section.code, [entry.item]);
  }
  const result: SectionFlow[] = [];
  const seen = new Set<string>();
  for (const section of schema.sections) {
    if (seen.has(section.code)) continue;
    seen.add(section.code);
    const items = bySection.get(section.code);
    if (items && items.length > 0) result.push({ section, items });
  }
  return result;
}

export function sectionCodeOfItem(schema: FormSchema, itemCode: string): string | undefined {
  return flattenItems(schema).find((entry) => entry.item.code === itemCode)?.section.code;
}

/** Todas as telas do caminho, na ordem, terminando na assinatura final (se houver) e na tela final. */
export function flowSteps(
  schema: FormSchema,
  answers: PathAnswers,
  withSignature: boolean,
  mode: PresentationMode = "one_per_screen",
): FlowStep[] {
  const steps: FlowStep[] = mode === "sections"
    ? sectionFlows(schema, answers).map((entry) => ({ kind: "section", code: entry.section.code }))
    : flowEntries(schema, answers).map((entry) => ({ kind: "item", code: entry.item.code }));
  if (withSignature) steps.push({ kind: "signature" });
  steps.push({ kind: "final" });
  return steps;
}

export function sameStep(a: FlowStep, b: FlowStep): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "item" && b.kind === "item") return a.code === b.code;
  if (a.kind === "section" && b.kind === "section") return a.code === b.code;
  return true;
}

function indexOfStep(steps: readonly FlowStep[], step: FlowStep): number {
  return steps.findIndex((candidate) => sameStep(candidate, step));
}

export function firstStep(
  schema: FormSchema,
  answers: PathAnswers,
  withSignature: boolean,
  mode: PresentationMode = "one_per_screen",
): FlowStep {
  return flowSteps(schema, answers, withSignature, mode)[0] ?? { kind: "final" };
}

/** Próxima tela depois de `current`; tela fora do caminho recomeça do primeiro. */
export function nextStep(
  schema: FormSchema,
  answers: PathAnswers,
  withSignature: boolean,
  current: FlowStep,
  mode: PresentationMode = "one_per_screen",
): FlowStep {
  const steps = flowSteps(schema, answers, withSignature, mode);
  const index = indexOfStep(steps, current);
  if (index < 0) return steps[0] ?? { kind: "final" };
  return steps[index + 1] ?? { kind: "final" };
}

/** Tela anterior pelo caminho percorrido; `undefined` na primeira (o botão `Anterior` some). */
export function previousStep(
  schema: FormSchema,
  answers: PathAnswers,
  withSignature: boolean,
  current: FlowStep,
  mode: PresentationMode = "one_per_screen",
): FlowStep | undefined {
  const steps = flowSteps(schema, answers, withSignature, mode);
  const index = indexOfStep(steps, current);
  if (index <= 0) return undefined;
  return steps[index - 1];
}

/** Ajusta um passo salvo ou apontado para o modo de exibição ativo do formulário. */
export function normalizeStepForMode(
  schema: FormSchema,
  answers: PathAnswers,
  withSignature: boolean,
  step: FlowStep,
  mode: PresentationMode,
): FlowStep {
  if (step.kind === "final") return { kind: "final" };
  if (step.kind === "signature") return withSignature ? { kind: "signature" } : { kind: "final" };
  const steps = flowSteps(schema, answers, withSignature, mode);
  if (steps.some((candidate) => sameStep(candidate, step))) return step;
  if (mode === "sections" && step.kind === "item") {
    const sectionCode = sectionCodeOfItem(schema, step.code);
    if (sectionCode && steps.some((candidate) => candidate.kind === "section" && candidate.code === sectionCode)) {
      return { kind: "section", code: sectionCode };
    }
  }
  if (mode === "one_per_screen" && step.kind === "section") {
    const firstInSection = flowEntries(schema, answers).find((entry) => entry.section.code === step.code);
    if (firstInSection) return { kind: "item", code: firstInSection.item.code };
  }
  return steps[0] ?? { kind: "final" };
}

/**
 * Progresso: round((posição + 1) × 100 / (total + telas extras)); as telas
 * extras são a assinatura (se houver) e a tela final, que fecha em 100%.
 */
export function progressPercent(schema: FormSchema, step: FlowStep, withSignature: boolean): number {
  if (step.kind === "final") return 100;
  const extras = withSignature ? 2 : 1;
  if (step.kind === "section") {
    const flowSections = schema.sections.filter(
      (section, index, list) =>
        list.findIndex((candidate) => candidate.code === section.code) === index
        && section.items.some((item) => isFlowItem(item)),
    );
    const sectionIndex = flowSections.findIndex((section) => section.code === step.code);
    if (sectionIndex < 0) return 0;
    return Math.round(((sectionIndex + 1) * 100) / (flowSections.length + extras));
  }
  const flat = flattenItems(schema);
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
