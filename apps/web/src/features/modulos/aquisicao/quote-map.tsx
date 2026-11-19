import { CheckCircle2, GitCompareArrows } from "lucide-react";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "ui";
import { acquisitionApi, type AcqDetail, type AcqMapCell } from "../../../lib/ops/acquisition-api";
import { plural } from "../../shared/labels";
import { formatCurrency } from "../module-utils";
import { paymentTermText } from "./acquisition-logic";
import { useAcqAction } from "./use-acquisition";

function CellBody({ cell }: { cell: AcqMapCell }) {
  if (cell.unavailable) return <span className="text-sm text-muted-foreground">Indisponível</span>;
  if (!cell.quoted) return <span className="text-sm text-muted-foreground">Sem cotação</span>;
  return <span className="block">
    <span className="flex flex-wrap items-center gap-1.5">
      <strong className="font-mono text-base tabular-nums">{formatCurrency(cell.unit_price)}</strong>
      {cell.best_price ? <Badge variant="secondary">Melhor preço</Badge> : null}
      {cell.fastest ? <Badge variant="outline">Mais rápido</Badge> : null}
      {cell.selected ? <Badge><CheckCircle2 aria-hidden="true" />Escolhida</Badge> : null}
    </span>
    <span className="mt-1 block text-xs">{cell.in_stock === false ? "Sob encomenda" : "Em estoque"} · Prazo de entrega: {plural(cell.lead_days, "dia")}</span>
    {cell.brand ? <span className="block text-xs text-muted-foreground">{cell.brand}</span> : null}
    <span className="mt-1 block font-mono text-xs text-muted-foreground">Total: {formatCurrency(cell.line_total)}</span>
  </span>;
}

/** Mapa de cotação (fases 3 a 6) com a escolha do fornecedor por item e o resumo. Todo valor vem do servidor. */
export function QuoteMap({ detail, canSelect, canClear }: { detail: AcqDetail; canSelect: boolean; canClear: boolean }) {
  const choose = useAcqAction(detail.id, (value: { itemId: string; supplier: string }) => acquisitionApi.select(detail.id, [{ item_id: value.itemId, supplier_name: value.supplier }]),
    { success: "", error: "Não foi possível gravar a escolha." });
  const clear = useAcqAction(detail.id, () => acquisitionApi.clearSelection(detail.id), { success: "Seleções limpas.", error: "Não foi possível limpar as seleções." });
  const suppliers = detail.suppliers;
  const { summary } = detail;
  const itemName = (id: string) => detail.items.find((item) => item.id === id)?.name ?? "Peça";

  return <Card>
    <CardHeader><div className="flex flex-wrap items-start justify-between gap-2"><div>
      <CardTitle className="flex items-center gap-2"><GitCompareArrows className="size-5" aria-hidden="true" />Mapa de cotação</CardTitle>
      <CardDescription>{canSelect ? "Clique na cotação do fornecedor que você escolhe para cada peça. Clique de novo na escolhida para desfazer." : "Itens nas linhas e fornecedores nas colunas."}</CardDescription></div>
      {canClear ? <Button size="sm" variant="outline" disabled={clear.isPending || summary.selected_items === 0} onClick={() => clear.mutate(undefined)}>Limpar seleções</Button> : null}</div></CardHeader>
    <CardContent className="space-y-6">
      {detail.map.length === 0 ? <EmptyState title="Sem peças para comparar" description="Esta cotação ainda não tem peças com proposta." /> : <div className="overflow-x-auto"><Table>
        <TableHeader><TableRow><TableHead>ITEM</TableHead><TableHead>MARCA</TableHead><TableHead>QTD</TableHead><TableHead>MINHA SELEÇÃO</TableHead>{suppliers.map((supplier) => <TableHead key={supplier.name} className="min-w-48">{supplier.name}</TableHead>)}</TableRow></TableHeader>
        <TableBody>{detail.map.map((row) => <TableRow key={row.item_id}>
          <TableCell className="whitespace-normal font-medium">{itemName(row.item_id)}</TableCell>
          <TableCell className="whitespace-normal">{row.selected_brand || "—"}</TableCell>
          <TableCell>{row.quantity}</TableCell>
          <TableCell className="whitespace-normal">{row.selected_supplier || "—"}</TableCell>
          {row.cells.map((cell) => {
            const clickable = canSelect && cell.quoted && !cell.unavailable;
            return <TableCell key={cell.supplier_name} className="whitespace-normal align-top">
              {clickable ? <button type="button" aria-pressed={cell.selected} disabled={choose.isPending}
                aria-label={`${cell.selected ? "Desfazer escolha de" : "Escolher"} ${cell.supplier_name} para ${itemName(row.item_id)}`}
                onClick={() => choose.mutate({ itemId: row.item_id, supplier: cell.selected ? "" : cell.supplier_name })}
                className={`w-full rounded-md border p-2 text-left hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring ${cell.selected ? "border-primary bg-accent" : ""}`}><CellBody cell={cell} /></button>
                : <div className={`rounded-md border p-2 ${cell.selected ? "border-primary bg-accent" : ""}`}><CellBody cell={cell} /></div>}
            </TableCell>;
          })}
        </TableRow>)}</TableBody>
      </Table></div>}

      <section aria-label="Resumo da compra" className="rounded-lg border p-4">
        <div className="flex flex-wrap items-end gap-x-8 gap-y-2">
          <div><p className="text-xs text-muted-foreground">Valor Total</p><p className="font-mono text-2xl font-semibold tabular-nums">{formatCurrency(summary.total)}</p></div>
          {summary.saved != null ? <div><p className="text-xs text-muted-foreground">Economizado</p><p className="font-mono text-2xl font-semibold tabular-nums">{formatCurrency(summary.saved)}</p></div> : null}
          <p className="text-sm text-muted-foreground">{summary.selected_items} de {plural(summary.total_items, "peça", "peças")} com fornecedor escolhido</p>
        </div>
        {summary.suppliers.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">Nenhum fornecedor escolhido ainda.</p> : <div className="mt-4 overflow-x-auto"><Table>
          <TableHeader><TableRow><TableHead>Fornecedor</TableHead><TableHead>Peças</TableHead><TableHead>Subtotal</TableHead><TableHead>Frete</TableHead><TableHead>Desconto</TableHead><TableHead>Total</TableHead><TableHead>Entrega</TableHead><TableHead>Prazo de pgto.</TableHead></TableRow></TableHeader>
          <TableBody>{summary.suppliers.map((supplier) => <TableRow key={supplier.supplier_name}>
            <TableCell className="font-medium">{supplier.supplier_name}</TableCell><TableCell>{supplier.items}</TableCell>
            <TableCell className="font-mono">{formatCurrency(supplier.subtotal)}</TableCell><TableCell className="font-mono">{formatCurrency(supplier.freight)}</TableCell>
            <TableCell className="font-mono">{formatCurrency(supplier.discount)}</TableCell><TableCell className="font-mono font-semibold">{formatCurrency(supplier.total)}</TableCell>
            <TableCell>{plural(supplier.lead_days, "dia")}</TableCell><TableCell>{paymentTermText(supplier.payment_term_text, supplier.payment_days)}</TableCell>
          </TableRow>)}</TableBody>
        </Table></div>}
      </section>
    </CardContent>
  </Card>;
}
