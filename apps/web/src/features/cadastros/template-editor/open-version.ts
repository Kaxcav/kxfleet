import type { Schema } from "../../shared/api";

type Template = Schema["Template"];
type Version = Schema["TemplateVersion"];

/** Decisão de abertura do editor: qual versão mostrar e em que modo. */
export type OpenDecision =
  | { kind: "not_found" }
  /** Template sem nenhuma versão: o usuário decide criar o primeiro rascunho (nunca automático). */
  | { kind: "empty"; canCreateDraft: boolean }
  | { kind: "edit"; version: Version }
  /** Somente leitura; `canCreateDraft` mostra o botão "Criar próximo rascunho". */
  | { kind: "readonly"; version: Version; canCreateDraft: boolean };

const newest = (versions: Version[]): Version | undefined => versions.reduce<Version | undefined>((best, version) => (!best || version.version > best.version ? version : best), undefined);

/**
 * Função pura: com rascunho abre o rascunho (editável); sem rascunho abre a publicada (ou, na falta,
 * a versão mais nova) em leitura. Template arquivado é sempre leitura e não oferece novo rascunho.
 */
export function decideOpen(template: Template | undefined, versions: Version[]): OpenDecision {
  if (!template) return { kind: "not_found" };
  const archived = template.status !== "active";
  const draft = newest(versions.filter((version) => version.status === "draft"));
  const published = newest(versions.filter((version) => version.status === "published"));
  const shown = draft ?? published ?? newest(versions);
  if (!shown) return { kind: "empty", canCreateDraft: !archived };
  if (draft && !archived) return { kind: "edit", version: draft };
  return { kind: "readonly", version: shown, canCreateDraft: !archived && !draft };
}
