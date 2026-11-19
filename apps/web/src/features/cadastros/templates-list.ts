/** Lógica pura da lista de formulários: situação, busca por título e rótulo do tipo. */
import type { Schema } from "../shared/api";
import { MISSING_VALUE } from "../shared/labels";

type Template = Schema["Template"];

export const KIND_LABELS: Record<Schema["TemplateKind"], string> = { pre_trip: "Pré-viagem", post_trip: "Pós-viagem", periodic: "Periódico", custom: "Personalizado" };

export type TemplateSituation = "published" | "draft" | "archived";

/** Situação: arquivado; sem versão publicada = rascunho; senão publicado (com `has_draft` indicando edição pendente). */
export function templateSituation(template: Pick<Template, "status" | "current_version">): TemplateSituation {
  if (template.status !== "active") return "archived";
  return template.current_version > 0 ? "published" : "draft";
}

export const SITUATION_LABELS: Record<TemplateSituation, string> = { published: "Publicado", draft: "Rascunho", archived: "Arquivado" };

/** "Publicado · versão 3" / "Rascunho" / "Arquivado". */
export function situationText(template: Pick<Template, "status" | "current_version">): string {
  const situation = templateSituation(template);
  return situation === "published" ? `${SITUATION_LABELS.published} · versão ${template.current_version}` : SITUATION_LABELS[situation];
}

function normalize(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR").trim();
}

/** Busca por título, sem diferenciar maiúsculas nem acentos. */
export function filterByTitle<T extends Pick<Template, "name">>(templates: readonly T[], term: string): T[] {
  const needle = normalize(term);
  if (!needle) return [...templates];
  return templates.filter((template) => normalize(template.name).includes(needle));
}

/** Contagem dos últimos 30 dias; `--` quando o servidor ainda não informa. */
export function realizedText(count: number | undefined): string {
  return count === undefined ? MISSING_VALUE : new Intl.NumberFormat("pt-BR").format(count);
}

/** Palavra digitada para confirmar o arquivamento. */
export const ARCHIVE_WORD = "ARQUIVAR";

export const MIN_TEMPLATE_NAME_LENGTH = 3;
export const MAX_TEMPLATE_NAME_LENGTH = 120;

/** Contagem de caracteres em pontos de código Unicode (igual a `[]rune` no servidor). */
export function templateNameLength(value: string): number {
  return [...value].length;
}

/** Erro de validação do nome do formulário na criação (`undefined` quando válido). */
export function templateNameError(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return "Informe o nome do formulário.";
  if (templateNameLength(trimmed) < MIN_TEMPLATE_NAME_LENGTH) {
    return `O nome do formulário precisa ter pelo menos ${MIN_TEMPLATE_NAME_LENGTH} caracteres.`;
  }
  if (templateNameLength(trimmed) > MAX_TEMPLATE_NAME_LENGTH || templateNameLength(raw) > MAX_TEMPLATE_NAME_LENGTH) {
    return `O nome do formulário pode ter no máximo ${MAX_TEMPLATE_NAME_LENGTH} caracteres.`;
  }
  return undefined;
}

export function canSubmitTemplateName(raw: string): boolean {
  return templateNameError(raw) === undefined;
}
