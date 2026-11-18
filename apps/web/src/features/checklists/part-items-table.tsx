import type { PartItemRow } from "./item-value";

/** Resposta de part_items: tabela com Descrição e Quantidade (vírgula decimal). */
export function PartItemsTable({ rows, label }: { rows: PartItemRow[]; label: string }) {
  return <div className="pb-4"><table className="w-full max-w-xl text-sm"><caption className="sr-only">Itens informados em {label}</caption><thead><tr className="border-b text-left text-xs text-muted-foreground"><th scope="col" className="py-1.5 pr-3 font-medium">Descrição</th><th scope="col" className="py-1.5 text-right font-medium">Quantidade</th></tr></thead><tbody>{rows.map((row, index) => <tr key={`${row.description}-${index}`} className="border-b last:border-0"><td className="py-1.5 pr-3">{row.description}{row.code ? <span className="ml-2 font-mono text-xs text-muted-foreground">{row.code}</span> : null}</td><td className="py-1.5 text-right font-mono tabular-nums">{row.quantity}</td></tr>)}</tbody></table></div>;
}
