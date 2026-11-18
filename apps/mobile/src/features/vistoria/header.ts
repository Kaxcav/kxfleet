import type { TemplateHeaderField, TemplateSchema } from "../../types";

// Campos de cabeçalho (SPEC onda 2, B e E.4): respondidos antes do primeiro item.

/** Campos de cabeçalho do schema; vazio quando o template não define (template legado). */
export function headerFields(schema: TemplateSchema): TemplateHeaderField[] {
  return schema.settings?.header_fields ?? [];
}

export function hasHeader(schema: TemplateSchema): boolean {
  return headerFields(schema).length > 0;
}

/** Primeira mensagem de erro dos campos de cabeçalho (obrigatório ausente, valor fora da lista). */
export function headerError(schema: TemplateSchema, values: Readonly<Record<string, string>> | undefined): string | undefined {
  for (const field of headerFields(schema)) {
    const value = (values?.[field.code] ?? "").trim();
    if (!value) {
      if (field.required !== false) return `Preencha “${field.label}”.`;
      continue;
    }
    if (field.choice_list && !(field.options ?? []).includes(value)) return `Escolha uma opção válida em “${field.label}”.`;
  }
  return undefined;
}

/**
 * `header_values` do payload: só existe quando o template define header_fields (o payload legado
 * não ganha a chave, e o hash dele fica intacto). Valores vazios e códigos fora do schema não vão.
 */
export function headerPayload(schema: TemplateSchema, values: Readonly<Record<string, string>> | undefined): Record<string, string> | undefined {
  const fields = headerFields(schema);
  if (fields.length === 0) return undefined;
  const result: Record<string, string> = {};
  for (const field of fields) {
    const value = (values?.[field.code] ?? "").trim();
    if (value) result[field.code] = value;
  }
  return result;
}
