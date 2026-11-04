/** Formatação pt-BR compartilhada (cresce nas Etapas 8+). */
export function formatInt(value: number): string {
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 }).format(value);
}
