import type { CapturedPhoto, DraftAnswer, TemplateItem, TemplateSchema, TemplateSection } from "../../types";
import { CONFORMIDADE } from "../../ui/textos";
import { toDisplay } from "./datetime";
import { freeObjectBlank } from "./freeObject";
import { isBlockCategory, itemClass } from "./itemTypes";
import { mediaCountLabel } from "./media";
import { flattenItems, reachableItems, type PathAnswers } from "./path";

// Fluxo "uma questão por tela" (SPEC onda 3 B): navegação PURA sobre o caminho alcançável.
// Nada aqui toca em tela, banco ou rede; as telas só traduzem o resultado em rotas.

/** Uma tela do fluxo: um item do caminho ou a tela final sintética (sempre a última). */
export type FlowStep = { kind: "item"; code: string } | { kind: "final" };

export interface FlowEntry {
  item: TemplateItem;
  section: TemplateSection;
}

/** Tipos de apresentação, sem resposta: viram tela própria (imagem + título + descrição) ou a pré-visualização. */
export function isPresentationType(item: Pick<TemplateItem, "type">): boolean {
  return item.type === "intro" || item.type === "conclusion" || item.type === "preview";
}

/**
 * O item vira tela? Pergunta (qualquer classe que recebe resposta ou mídia) e os tipos de apresentação.
 * A categoria os_category em bloco e tipos desconhecidos não têm o que mostrar e ficam de fora.
 */
export function isFlowItem(item: TemplateItem): boolean {
  if (isPresentationType(item)) return true;
  if (isBlockCategory(item)) return false;
  return itemClass(item) !== "display";
}

/** Itens do caminho percorrido, na ordem, que viram tela. */
export function flowEntries(schema: TemplateSchema, answers: PathAnswers): FlowEntry[] {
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

export function flowCodes(schema: TemplateSchema, answers: PathAnswers): string[] {
  return flowEntries(schema, answers).map((entry) => entry.item.code);
}

/** Primeira tela do fluxo (a tela final quando não há nenhum item no caminho). */
export function firstStep(schema: TemplateSchema, answers: PathAnswers): FlowStep {
  const [first] = flowCodes(schema, answers);
  return first ? { kind: "item", code: first } : { kind: "final" };
}

/** Próxima tela depois de `currentCode`; sem item seguinte, a tela final. Código fora do caminho recomeça do primeiro. */
export function nextStep(schema: TemplateSchema, answers: PathAnswers, currentCode: string): FlowStep {
  const codes = flowCodes(schema, answers);
  const index = codes.indexOf(currentCode);
  if (index < 0) return firstStep(schema, answers);
  const next = codes[index + 1];
  return next ? { kind: "item", code: next } : { kind: "final" };
}

/**
 * Tela anterior pelo caminho percorrido; `undefined` na primeira (o botão `Anterior` some).
 * A partir da tela final volta ao último item do caminho.
 */
export function previousStep(schema: TemplateSchema, answers: PathAnswers, current: FlowStep): FlowStep | undefined {
  const codes = flowCodes(schema, answers);
  if (current.kind === "final") {
    const last = codes[codes.length - 1];
    return last ? { kind: "item", code: last } : undefined;
  }
  const index = codes.indexOf(current.code);
  if (index <= 0) return undefined;
  const previous = codes[index - 1];
  return previous ? { kind: "item", code: previous } : undefined;
}

export function isFirstStep(schema: TemplateSchema, answers: PathAnswers, current: FlowStep): boolean {
  return previousStep(schema, answers, current) === undefined;
}

export function isFinalStep(step: FlowStep): boolean {
  return step.kind === "final";
}

/**
 * Progresso: round((posição do item na lista achatada + 1) × 100 / (total de itens + 1)); o +1 é a tela
 * final, que fecha em 100%. Item desconhecido = 0.
 */
export function progressPercent(schema: TemplateSchema, step: FlowStep): number {
  const flat = flattenItems(schema);
  if (step.kind === "final") return 100;
  const index = flat.findIndex((entry) => entry.item.code === step.code);
  if (index < 0) return 0;
  return Math.round(((index + 1) * 100) / (flat.length + 1));
}

/**
 * Para onde ir depois de confirmar uma questão aberta pela pré-visualização: de volta a ela, se continua
 * no caminho (o destino do salto não mudou); senão, segue o caminho normal a partir da editada.
 * As respostas das questões que saíram do caminho NÃO são apagadas (ficam no rascunho e só são podadas no payload).
 */
export function stepAfterPreviewEdit(schema: TemplateSchema, answers: PathAnswers, editedCode: string, previewCode: string): FlowStep {
  return flowCodes(schema, answers).includes(previewCode) ? { kind: "item", code: previewCode } : nextStep(schema, answers, editedCode);
}

/** Resumo de uma resposta para a pré-visualização. */
export interface AnswerSummary {
  answered: boolean;
  /** Texto do resumo; vazio quando não respondida (a tela mostra `Questão não respondida`). */
  text: string;
}

export const UNANSWERED_TEXT = "Questão não respondida";

const CONFORMITY_LABEL: Record<string, string> = CONFORMIDADE;

export function answerSummary(item: TemplateItem, answer: DraftAnswer | undefined, files: readonly CapturedPhoto[]): AnswerSummary {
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
    case "free_object": {
      const filled = answer?.valueJson !== undefined && (itemClass(item) === "appointments"
        ? Array.isArray(answer.valueJson.appointments) && answer.valueJson.appointments.length > 0
        : !freeObjectBlank(item, answer));
      return filled ? done("Questão preenchida") : none;
    }
    case "media": {
      const own = files.filter((file) => file.itemCode === item.code);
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
export function isPreviewQuestion(item: TemplateItem): boolean {
  return isFlowItem(item) && !isPresentationType(item);
}

/**
 * Lista da pré-visualização: as questões do caminho percorrido ATÉ a própria pré-visualização
 * (`previewCode`), numeradas. Sem `previewCode`, todas as do caminho.
 */
export function previewRows(
  schema: TemplateSchema,
  answers: PathAnswers,
  draftAnswers: Readonly<Record<string, DraftAnswer>>,
  files: readonly CapturedPhoto[],
  previewCode?: string,
): PreviewRow[] {
  const rows: PreviewRow[] = [];
  for (const { item, section } of flowEntries(schema, answers)) {
    if (previewCode !== undefined && item.code === previewCode) break;
    if (!isPreviewQuestion(item)) continue;
    const answer = draftAnswers[`${section.code}:${item.code}`];
    rows.push({
      code: item.code,
      number: `${String(rows.length + 1).padStart(2, "0")}.`,
      title: item.label,
      required: item.required !== false,
      summary: answerSummary(item, answer, files),
    });
  }
  return rows;
}
