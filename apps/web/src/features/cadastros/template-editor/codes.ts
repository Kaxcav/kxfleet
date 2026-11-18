import { slugify } from "./item-type-meta";

/**
 * Nome interno (código) gerado a partir do nome na tela: sem acentos, minúsculas, sublinhado e
 * único dentro de `existingCodes` (acrescenta _2, _3… se já existir). Sem letras/números -> "".
 */
export function slugifyCode(label: string, existingCodes: readonly string[]): string {
  const base = slugify(label);
  if (!base) return "";
  const taken = new Set(existingCodes.map((code) => code.trim()));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}_${n}`)) n += 1;
  return `${base}_${n}`;
}

interface AutoCodeInput {
  /** Código atual do item/seção/opção. */
  code: string;
  previousLabel: string;
  nextLabel: string;
  /** Códigos dos outros itens do mesmo conjunto (sem o próprio). */
  others: readonly string[];
  /** Códigos que já vinham da versão carregada: nunca mudam por causa do nome na tela. */
  locked: ReadonlySet<string>;
}

/**
 * Novo código quando o nome na tela muda, ou `undefined` se o código deve ficar como está
 * (editado à mão ou vindo de uma versão já salva). Só acompanha o nome enquanto estiver vazio
 * ou igual ao que o nome anterior geraria.
 */
export function autoCodeFor({ code, previousLabel, nextLabel, others, locked }: AutoCodeInput): string | undefined {
  const trimmed = code.trim();
  const follows = trimmed === "" || (!locked.has(code) && code === slugifyCode(previousLabel, others));
  return follows ? slugifyCode(nextLabel, others) : undefined;
}
