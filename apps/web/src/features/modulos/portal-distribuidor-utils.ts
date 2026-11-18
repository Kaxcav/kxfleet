/**
 * Prazo, entregas no prazo, avaliação e casos de garantia dos distribuidores são digitados no
 * cadastro; o sistema não mede nada disso. Valor zero é o padrão de quando ninguém informou,
 * então não pode aparecer como dado. Testado em portal-distribuidor-utils.test.ts.
 */

export const NOT_INFORMED_LABEL = "Não informado";

/** Só vale como informado o número finito maior que zero. */
export function isInformed(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/** Média só dos valores informados. Sem nenhum informado, devolve undefined (a tela mostra "Não informado"). */
export function informedAverage(values: ReadonlyArray<number | null | undefined>): number | undefined {
  const informed = values.filter(isInformed);
  if (informed.length === 0) return undefined;
  return informed.reduce((sum, value) => sum + value, 0) / informed.length;
}
