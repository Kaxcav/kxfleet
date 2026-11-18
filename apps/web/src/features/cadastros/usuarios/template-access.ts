import type { Schema } from "../../shared/api";

type UserTemplateAccess = Schema["UserTemplateAccess"];
type Template = Schema["Template"];

export type AccessMode = "all_templates" | "selected_templates" | "no_templates";

export const accessModeLabels: Record<AccessMode, string> = {
  all_templates: "Todos os formulários",
  selected_templates: "Somente os selecionados",
  no_templates: "Nenhum",
};

/** O contrato tipa mode como string livre: valor desconhecido cai no padrão do servidor (todos). */
export function normalizeMode(mode: string | undefined): AccessMode {
  return mode === "selected_templates" || mode === "no_templates" ? mode : "all_templates";
}

/** Corpo do PUT: fora de selected_templates, template_ids vai sempre vazio; ids repetidos são removidos. */
export function buildAccessBody(mode: AccessMode, templateIds: readonly string[]): UserTemplateAccess {
  return { mode, template_ids: mode === "selected_templates" ? [...new Set(templateIds)] : [] };
}

/** Resumo para a lista de usuários; undefined enquanto o acesso não foi carregado. */
export function summarizeAccess(access: UserTemplateAccess | undefined): string | undefined {
  if (!access) return undefined;
  const mode = normalizeMode(access.mode);
  if (mode === "all_templates") return "Todos";
  if (mode === "no_templates") return "Nenhum";
  const count = new Set(access.template_ids ?? []).size;
  if (count === 0) return "Nenhum";
  return count === 1 ? "1 formulário" : `${count} formulários`;
}

/** "Somente os selecionados" sem nenhum marcado deixa o usuário sem formulário: pede confirmação. */
export function needsEmptySelectionConfirmation(mode: AccessMode, templateIds: readonly string[]): boolean {
  return mode === "selected_templates" && templateIds.length === 0;
}

const fold = (text: string): string => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Filtra por nome, sem diferenciar maiúsculas nem acentos. */
export function filterTemplates<T extends Pick<Template, "name">>(templates: readonly T[], term: string): T[] {
  const needle = fold(term);
  return needle === "" ? [...templates] : templates.filter((template) => fold(template.name).includes(needle));
}

/** Marca ou desmarca um id preservando os demais. */
export function toggleId(ids: readonly string[], id: string, checked: boolean): string[] {
  const rest = ids.filter((current) => current !== id);
  return checked ? [...rest, id] : rest;
}
