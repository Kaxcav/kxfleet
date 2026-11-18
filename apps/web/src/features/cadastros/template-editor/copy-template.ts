import type { Schema } from "../../shared/api";

/** Nome da cópia: "<nome> (cópia)". */
export const copyName = (name: string): string => `${name} (cópia)`;

/** Versão a copiar: a mais nova de `GET /templates/{id}/versions`, rascunho incluído. */
export const copySourceVersion = (versions: Schema["TemplateVersion"][]): Schema["TemplateVersion"] | undefined => latestVersion(versions);

/** Última versão (maior número) entre as que o servidor devolve para o template. */
export function latestVersion(versions: Schema["TemplateVersion"][]): Schema["TemplateVersion"] | undefined {
  return versions.reduce<Schema["TemplateVersion"] | undefined>((latest, version) => (!latest || version.version > latest.version ? version : latest), undefined);
}
