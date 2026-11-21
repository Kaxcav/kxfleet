import type { AppAccess } from "../access/appAccess";
import { answerKey, type InspectionDraft, type TemplateSection } from "../../types";
import { isLegacySchema } from "./itemTypes";
import { flowEntries } from "./flow";
import { draftPathAnswers } from "./path";
import { inspectionProgress, inspectionSummary, validateSectionItem } from "./validation";

// Lógica pura da apresentação do checklist (progresso, pendências da seção, resumo do envio).
// Não muda nenhuma regra de validação: só reaproveita as que já existem.

/** Posição na tela de seção: "Parte 2 de 5" (vocabulário da plataforma anterior) e o percentual da barra (a seção atual conta como andada). */
export function sectionPosition(index: number, total: number): { label: string; current: number; total: number; percent: number } {
  const safeTotal = Math.max(1, Math.floor(total));
  const current = Math.min(safeTotal, Math.max(1, Math.floor(index) + 1));
  return { label: `Parte ${current} de ${safeTotal}`, current, total: safeTotal, percent: Math.round((current / safeTotal) * 100) };
}

/**
 * Itens da seção que ainda impedem avançar: código do item -> mensagem (a mesma da validação do envio).
 * Só entram os itens do caminho atual (`reachable`).
 */
export function sectionPendencies(
  draft: InspectionDraft,
  section: TemplateSection,
  reachable: ReadonlySet<string>,
  now: Date = new Date(),
  access?: AppAccess,
): Record<string, string> {
  const legacy = isLegacySchema(draft.schema);
  const result: Record<string, string> = {};
  for (const item of section.items) {
    if (!reachable.has(item.code)) continue;
    const message = validateSectionItem(
      item,
      draft.answers[answerKey(section.code, item.code)],
      draft.photos.filter((photo) => photo.itemCode === item.code),
      now,
      legacy,
      true,
      access,
    );
    if (message) result[item.code] = message;
  }
  return result;
}

/** Frase do topo da seção quando a pessoa tenta avançar com pendências. */
export function pendenciasTexto(count: number): string {
  if (count <= 0) return "";
  return count === 1
    ? "Falta 1 item desta seção. Ele está marcado abaixo."
    : `Faltam ${count} itens desta seção. Eles estão marcados abaixo.`;
}

/** Aviso junto do campo de placa quando o veículo achado não serve para o que se está escolhendo. */
export function vehicleKindError(kind: string | undefined, trailerMode: boolean): string | undefined {
  if (trailerMode && kind !== "trailer") return "Selecione uma carreta para o segundo veículo.";
  if (!trailerMode && kind === "trailer") return "Selecione primeiro um cavalo, caminhão, van ou utilitário.";
  return undefined;
}

/** Número da questão dentro da sua seção ("Questão 3 de 8"), só entre as questões do caminho atual. */
export function questionPosition(draft: InspectionDraft, code: string): { number: number; total: number; label: string; sectionLabel: string } | undefined {
  const entries = flowEntries(draft.schema, draftPathAnswers(draft.answers));
  const target = entries.find((entry) => entry.item.code === code);
  if (!target) return undefined;
  const sameSection = entries.filter((entry) => entry.section.code === target.section.code);
  const number = sameSection.findIndex((entry) => entry.item.code === code) + 1;
  const sectionIndex = Math.max(0, draft.schema.sections.findIndex((section) => section.code === target.section.code));
  const sectionLabel = sectionPosition(sectionIndex, draft.schema.sections.length).label;
  return { number, total: sameSection.length, label: `Questão ${number} de ${sameSection.length}`, sectionLabel };
}

export interface FinishSummary {
  answered: number;
  total: number;
  /** Itens ainda sem resposta no caminho atual. */
  missing: number;
  nonConformities: number;
  photos: number;
  /** Linhas prontas para a tela: "12 de 15 itens respondidos", "2 Não OK", "3 fotos". */
  lines: string[];
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** Resumo da tela de finalizar: o que foi respondido, quantas Não OK e quantas fotos. */
export function finishSummary(draft: InspectionDraft): FinishSummary {
  const progress = inspectionProgress(draft);
  const summary = inspectionSummary(draft);
  const missing = Math.max(0, progress.total - progress.answered);
  const lines = [
    `${progress.answered} de ${progress.total} ${progress.total === 1 ? "item respondido" : "itens respondidos"}`,
    `${summary.nonConformities} Não OK`,
    plural(summary.photos, "foto", "fotos"),
  ];
  return { answered: progress.answered, total: progress.total, missing, nonConformities: summary.nonConformities, photos: summary.photos, lines };
}

export interface SendOutcome {
  /** Texto do botão principal. */
  actionLabel: string;
  /** Frase que diz o que vai acontecer ao tocar. */
  note: string;
}

/** O que o envio vai fazer agora: mandar, ou guardar para mandar quando tiver internet. */
export function sendOutcome(online: boolean): SendOutcome {
  return online
    ? { actionLabel: "Enviar checklist", note: "Vamos enviar agora. As fotos sobem em seguida." }
    : { actionLabel: "Guardar e enviar depois", note: "Sem internet: o checklist fica guardado neste aparelho e é enviado sozinho quando a internet voltar." };
}
