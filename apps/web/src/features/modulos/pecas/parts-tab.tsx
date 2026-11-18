import { useMemo, useState } from "react";
import { Columns3, Package, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, Input, KpiTile, Label, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "ui";
import type { PartCatalogItem } from "../../../lib/ops/parts-api";
import { ColumnsDialog, DeletePartDialog, PartFormDialog } from "./part-dialogs";
import { columnsStorageKey, filterParts, loadColumns, PART_COLUMNS, saveColumns, type ColumnId } from "./pecas-logic";
import { formatCurrency } from "../module-utils";

function cell(part: PartCatalogItem, id: ColumnId) {
  switch (id) {
    case "sku": return <span className="font-mono text-xs">{part.sku}</span>;
    case "name": return <strong>{part.name}</strong>;
    case "unit_cost": return <span className="font-mono tabular-nums">{formatCurrency(part.unit_cost)}</span>;
    case "sla_hours": return <span className="font-mono tabular-nums">{part.sla_hours}</span>;
    case "abc_curve": return <Badge variant="outline">Curva {part.abc_curve}</Badge>;
    default: return part[id] || "--";
  }
}

export function PartsTab({ parts, canOperate, tenantId, userId, pendingRequests, pendingValue, onRequest }: {
  parts: PartCatalogItem[]; canOperate: boolean; tenantId: string; userId: string; pendingRequests: number; pendingValue: number; onRequest(partId: string): void;
}) {
  const storageKey = columnsStorageKey(tenantId, userId);
  const [columns, setColumns] = useState<ColumnId[]>(() => loadColumns(typeof localStorage === "undefined" ? undefined : localStorage, storageKey));
  const [term, setTerm] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<PartCatalogItem | undefined>();
  const [deleting, setDeleting] = useState<PartCatalogItem | undefined>();
  const [columnsOpen, setColumnsOpen] = useState(false);
  const visible = useMemo(() => filterParts(parts, term), [parts, term]);
  const shownColumns = PART_COLUMNS.filter((column) => columns.includes(column.id));

  return <div className="space-y-6">
    <section aria-label="Resumo de peças" className="grid gap-3 sm:grid-cols-3">
      <KpiTile label="Itens no catálogo" value={parts.length} intent="neutral" />
      <KpiTile label="Pedidos pendentes" value={pendingRequests} intent="warn" />
      <KpiTile label="Valor pendente" value={formatCurrency(pendingValue)} intent="neutral" />
    </section>

    <Card>
      <CardHeader><CardTitle>Peças</CardTitle><CardDescription>Catálogo de peças da empresa.</CardDescription></CardHeader>
      <CardContent>
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <div className="relative min-w-60 flex-1 sm:max-w-sm">
            <Label htmlFor="parts-search" className="sr-only">Pesquisar</Label>
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input id="parts-search" type="search" className="pl-9" placeholder="Pesquisar" value={term} onChange={(event) => setTerm(event.target.value)} />
          </div>
          <Button variant="outline" onClick={() => setColumnsOpen(true)}><Columns3 aria-hidden="true" />Configurar Colunas</Button>
          {canOperate ? <Button onClick={() => { setEditing(undefined); setFormOpen(true); }}><Plus aria-hidden="true" />Adicionar Peça</Button> : null}
        </div>
        {parts.length === 0 ? <EmptyState icon={Package} title="Nenhuma peça cadastrada" description={canOperate ? "Use “Adicionar Peça” para cadastrar a primeira." : "Quando alguém cadastrar peças, elas aparecem aqui."} />
          : visible.length === 0 ? <EmptyState icon={Search} title="Nenhuma peça encontrada" description="Tente outro nome, código, marca ou categoria." />
          : <Table>
            <TableHeader><TableRow>{shownColumns.map((column) => <TableHead key={column.id}>{column.label}</TableHead>)}{canOperate ? <TableHead><span className="sr-only">Ações</span></TableHead> : null}</TableRow></TableHeader>
            <TableBody>{visible.map((part) => <TableRow key={part.id}>
              {shownColumns.map((column) => <TableCell key={column.id}>{cell(part, column.id)}</TableCell>)}
              {canOperate ? <TableCell className="whitespace-nowrap text-right">
                <Button variant="ghost" size="sm" onClick={() => { setEditing(part); setFormOpen(true); }} aria-label={`Editar Peça ${part.name}`}><Pencil aria-hidden="true" />Editar Peça</Button>
                <Button variant="ghost" size="sm" onClick={() => setDeleting(part)} aria-label={`Excluir peça ${part.name}`}><Trash2 aria-hidden="true" />Excluir peça</Button>
              </TableCell> : null}
            </TableRow>)}</TableBody>
          </Table>}
      </CardContent>
    </Card>

    {parts.length > 0 ? <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><Package className="size-5" aria-hidden="true" />Catálogo por categoria de problema</CardTitle><CardDescription>Fabricante, curva (A, B ou C), custo e fornecedor de referência de cada peça. A curva A reúne as peças que mais pesam no custo.</CardDescription></CardHeader>
      <CardContent>
        {visible.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma peça encontrada para a pesquisa.</p> : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{visible.map((part) => <article key={part.id} className="rounded-lg border p-4">
          <div className="flex flex-wrap gap-2"><Badge variant="secondary">{part.category}</Badge><Badge variant="outline">Curva {part.abc_curve}</Badge></div>
          <h3 className="mt-3 font-semibold">{part.name}</h3><p className="mt-1 font-mono text-xs text-muted-foreground">{part.sku}</p>
          <dl className="mt-4 space-y-2 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Fabricante</dt><dd className="text-right font-medium">{part.brand || "--"}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Custo unitário</dt><dd className="font-mono font-medium tabular-nums">{formatCurrency(part.unit_cost)}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Fornecedor</dt><dd className="text-right">{part.supplier_name || "--"}</dd></div>
          </dl>
          {canOperate ? <Button variant="outline" size="sm" className="mt-4 w-full" onClick={() => onRequest(part.id)}><Plus aria-hidden="true" />Pedir esta peça</Button> : null}
        </article>)}</div>}
      </CardContent>
    </Card> : null}

    <PartFormDialog open={formOpen} onOpenChange={setFormOpen} part={editing} tenantId={tenantId} />
    <DeletePartDialog part={deleting} onClose={() => setDeleting(undefined)} tenantId={tenantId} />
    <ColumnsDialog open={columnsOpen} onOpenChange={setColumnsOpen} columns={columns} onSave={(next) => { setColumns(next); saveColumns(typeof localStorage === "undefined" ? undefined : localStorage, storageKey, next); }} />
  </div>;
}
