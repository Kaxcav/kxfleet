import type { FormSchema, HeaderField, Responder } from "./types";

// Campos de cabeçalho do formulário e dados de quem responde.

/** Campos de cabeçalho: os do contrato público (`header_fields`) ou, na falta, os do schema. */
export function headerFieldsOf(schema: FormSchema, fromApi?: readonly HeaderField[]): HeaderField[] {
  if (fromApi && fromApi.length > 0) return [...fromApi];
  return schema.settings?.header_fields ?? [];
}

/** Primeira mensagem de erro dos campos de cabeçalho (obrigatório ausente, valor fora da lista). */
export function headerError(fields: readonly HeaderField[], values: Readonly<Record<string, string>>): { code: string; message: string } | undefined {
  for (const field of fields) {
    const value = (values[field.code] ?? "").trim();
    if (!value) {
      if (field.required !== false) return { code: field.code, message: `Preencha “${field.label}”.` };
      continue;
    }
    if (field.choice_list && !(field.options ?? []).includes(value)) return { code: field.code, message: `Escolha uma opção válida em “${field.label}”.` };
  }
  return undefined;
}

/** `header_values` do envio: só valores preenchidos e só de campos do formulário. */
export function headerPayload(fields: readonly HeaderField[], values: Readonly<Record<string, string>>): Record<string, string> | undefined {
  if (fields.length === 0) return undefined;
  const result: Record<string, string> = {};
  for (const field of fields) {
    const value = (values[field.code] ?? "").trim();
    if (value) result[field.code] = value;
  }
  return result;
}

export function validEmail(value: string): boolean {
  if (/\s/.test(value)) return false;
  const parts = value.split("@");
  return parts.length === 2 && Boolean(parts[0]) && Boolean(parts[1]);
}

export const INVALID_PHONE_MESSAGE = "Informe um telefone com DDD, por exemplo (11) 91234-5678.";

/**
 * Telefone brasileiro plausível: 10 ou 11 dígitos com DDD, aceitando parênteses no DDD,
 * espaço, hífen e o prefixo +55.
 */
export function validPhone(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || [...trimmed].length > 30) return false;
  let national = trimmed;
  if (national.startsWith("+")) {
    if (!national.startsWith("+55")) return false;
    national = national.slice(3);
    if (national.startsWith("-")) national = national.slice(1);
    national = national.trim();
  }
  if (!national || national.startsWith("-") || national.endsWith("-") || national.includes("--")) return false;
  if (!/^[0-9() -]+$/.test(national)) return false;
  const openCount = (national.match(/\(/g) ?? []).length;
  const closeCount = (national.match(/\)/g) ?? []).length;
  if (openCount !== closeCount || openCount > 1) return false;
  if (openCount === 1 && !/^\(\s*[1-9]{2}\s*\)/.test(national)) return false;
  const digits = national.replace(/\D/g, "");
  if (digits.length !== 10 && digits.length !== 11) return false;
  const dddFirst = digits.charAt(0);
  const dddSecond = digits.charAt(1);
  const subFirst = digits.charAt(2);
  if (dddFirst < "1" || dddFirst > "9" || dddSecond < "1" || dddSecond > "9") return false;
  if (digits.length === 11) return subFirst === "9";
  return subFirst >= "1" && subFirst <= "9";
}

export type ResponderField = "name" | "email" | "phone";

/** Erro dos dados de quem responde: nome obrigatório (até 120), e-mail válido se informado, telefone brasileiro se informado. */
export function responderError(responder: Responder): { field: ResponderField; message: string } | undefined {
  const name = responder.name.trim();
  if (!name) return { field: "name", message: "Informe seu nome para continuar." };
  if ([...name].length > 120) return { field: "name", message: "O nome pode ter no máximo 120 letras." };
  const email = responder.email.trim();
  if (email && !validEmail(email)) return { field: "email", message: "Esse e-mail não parece certo. Confira ou deixe em branco." };
  const phone = responder.phone.trim();
  if (phone && !validPhone(phone)) return { field: "phone", message: INVALID_PHONE_MESSAGE };
  return undefined;
}
