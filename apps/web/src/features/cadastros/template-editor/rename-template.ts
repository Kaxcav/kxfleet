/** Regras puras para renomear formulário: mesma regra do servidor (1 a 120 caracteres após aparar). */
export const MIN_RENAME_NAME_LENGTH = 1;
export const MAX_RENAME_NAME_LENGTH = 120;

/** Contagem de caracteres em pontos de código Unicode (igual a `utf8.RuneCountInString` no servidor). */
export function renameNameLength(value: string): number {
  return [...value].length;
}

/** Motivo de recusa do novo nome, ou `undefined` quando o nome tem entre 1 e 120 caracteres. */
export function renameTemplateError(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (renameNameLength(trimmed) < MIN_RENAME_NAME_LENGTH) {
    return "Informe o nome do formulário.";
  }
  if (renameNameLength(trimmed) > MAX_RENAME_NAME_LENGTH || renameNameLength(raw) > MAX_RENAME_NAME_LENGTH) {
    return `O nome do formulário pode ter no máximo ${MAX_RENAME_NAME_LENGTH} caracteres.`;
  }
  return undefined;
}

/** Habilita o salvamento quando o nome respeita os limites e mudou em relação ao atual. */
export function canSubmitRenameTemplate(raw: string, currentName: string): boolean {
  if (renameTemplateError(raw) !== undefined) return false;
  return raw.trim() !== currentName.trim();
}
