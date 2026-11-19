import type { Schema } from "../../shared/api";

const COPY_SUFFIX = " (cópia)";
const MAX_COPY_NAME_LENGTH = 120;

/** Nome da cópia: "<nome> (cópia)", truncando a base se passar do limite de 120 caracteres. */
export const copyName = (name: string): string => {
  const trimmed = name.trim();
  const chars = [...trimmed];
  const maxBase = MAX_COPY_NAME_LENGTH - [...COPY_SUFFIX].length;
  const base = chars.length > maxBase ? chars.slice(0, maxBase).join("").trimEnd() : trimmed;
  return `${base}${COPY_SUFFIX}`;
};

/** Versão a copiar: a mais nova de `GET /templates/{id}/versions`, rascunho incluído. */
export const copySourceVersion = (versions: Schema["TemplateVersion"][]): Schema["TemplateVersion"] | undefined => latestVersion(versions);

/** Última versão (maior número) entre as que o servidor devolve para o template. */
export function latestVersion(versions: Schema["TemplateVersion"][]): Schema["TemplateVersion"] | undefined {
  return versions.reduce<Schema["TemplateVersion"] | undefined>((latest, version) => (!latest || version.version > latest.version ? version : latest), undefined);
}
