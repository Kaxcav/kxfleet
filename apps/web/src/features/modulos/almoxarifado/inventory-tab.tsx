import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowDownToLine, AlertTriangle, CheckCircle2, FolderTree, MapPin, Pencil, PackagePlus, Plus, Printer, Shapes, ShoppingBasket, Trash2, Warehouse } from "lucide-react";
import { Badge, Button, Card, CardContent, Checkbox, EmptyState, Input, KpiTile, Label, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "ui";
import { opsApi } from "../../../lib/ops-api";
import { stockApi, type StockApplication, type StockItemDetail, type StockPartKind } from "../../../lib/ops/stock-api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { FilterSelect } from "../../shared/filters";
import { plural } from "../../shared/labels";
import { notify } from "../../shared/notify";
import { ErrorState, formatDateTime, PageSkeleton } from "../../shared/states";
import { formatCurrency } from "../module-utils";
import { buildLabelSheetHtml, openLabelSheet } from "../suprimentos-etiquetas";
import { CategoryDialog, ClassifyDialog, DeleteItemDialog, EditItemDialog, EntryDialog, LocationDialog, NewItemDialog } from "./inventory-dialogs";
import { ReplenishmentDialog } from "./replenishment-dialog";
import {
  APPLICATION_LABELS, BULK_NO_SELECTION_REASON, canBulkActOnInventory, filterInventory, hasLocation,
  inventorySummary, locationText, PART_KIND_LABELS, selectedInventoryItems, stockLevel, streetOptions,
} from "./stock-logic";
import { useStockKeys, useStockLookups } from "./stock-queries";

type Dialog = "new" | "entry" | "classify" | "location" | "category" | "replenish" | null;

export function InventoryTab({ canOperate }: { canOperate: boolean }) {
  const keys = useStockKeys();
  const query = useQuery({ queryKey: keys.inventory, queryFn: () => stockApi.inventory() });
  const lookups = useStockLookups();
  const [unitId, setUnitId] = useState<string | undefined>();
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<StockPartKind | undefined>();
  const [application, setApplication] = useState<StockApplication | undefined>();
  const [street, setStreet] = useState<string | undefined>();
  const [label, setLabel] = useState<"never" | "printed" | undefined>();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [editing, setEditing] = useState<StockItemDetail | null>(null);
  const [deleting, setDeleting] = useState<StockItemDetail | null>(null);
  const [pendingBatch, setPendingBatch] = useState<string[] | null>(null);

  const items = useMemo(() => query.data?.items ?? [], [query.data]);
  const filtered = useMemo(() => filterInventory(items, { search, unitId, kind, application, street, label }), [items, search, unitId, kind, application, street, label]);
  const summary = inventorySummary(filtered);
  const streets = useMemo(() => streetOptions(items), [items]);
  const units = lookups.data?.units ?? [];
  const selectedItems = useMemo(() => selectedInventoryItems(filtered, selectedIds), [filtered, selectedIds]);
  const noBulkSelection = !canBulkActOnInventory(selectedItems.length);
  const allSelected = filtered.length > 0 && selectedItems.length === filtered.length;
  const belowMinimum = filtered.filter((i) => stockLevel(i) === "below").length;

  const printLabels = useMutation({
    mutationFn: (ids: string[]) => opsApi.printStockLabels(ids, "a4_sheet"),
    onSuccess: (result) => { setSelectedIds([]); void keys.refreshAll(); notify.success(`${plural(result.printed, "etiqueta marcada como impressa", "etiquetas marcadas como impressas")}.`); },
    onError: (error) => notify.error(error, "Não foi possível marcar as etiquetas como impressas."),
  });

  // A folha sai pelo navegador; a peça só conta como etiquetada depois da confirmação do lote.
  const startPrint = () => {
    const targets = selectedItems.length > 0 ? selectedItems : filtered;
    const html = buildLabelSheetHtml(targets.map((i) => ({ code: i.qr_code, name: i.name, sku: i.sku, location: locationText(i) })));
    if (!openLabelSheet(html)) { notify.errorText("O navegador bloqueou a janela da folha de etiquetas. Libere as janelas deste site e tente de novo."); return; }
    setPendingBatch(targets.map((i) => i.id));
  };
  const toggle = (id: string, on: boolean) => setSelectedIds((cur) => on ? Array.from(new Set([...cur, id])) : cur.filter((x) => x !== id));
  const toggleAll = (on: boolean) => setSelectedIds(on ? filtered.map((i) => i.id) : []);

  if (query.isPending) return <PageSkeleton cards={4} />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const needsLookups = Boolean(lookups.data);
  return <div>
    {canOperate ? <div className="mb-4 flex flex-wrap gap-2">
      <Button disabled={!needsLookups} onClick={() => setDialog("new")}><Plus aria-hidden="true" />Novo item de estoque</Button>
      <Button variant="outline" disabled={!needsLookups} onClick={() => setDialog("entry")}><PackagePlus aria-hidden="true" />Entrada manual</Button>
      <Button variant="outline" disabled={!needsLookups} onClick={() => setDialog("replenish")}><ShoppingBasket aria-hidden="true" />Solicitar compra para reposição</Button>
      <Button variant="outline" onClick={() => setDialog("classify")}><Shapes aria-hidden="true" />Classificar peças</Button>
    </div> : null}

    {items.length === 0 ? <EmptyState icon={Warehouse} title="Nenhum item em estoque" description="Ainda não há peças no estoque. Cadastre o primeiro item ou dê entrada em peças recebidas." action={canOperate && needsLookups ? <Button onClick={() => setDialog("new")}><Plus aria-hidden="true" />Cadastrar item</Button> : undefined} /> : <>
      <section aria-label="Indicadores do inventário" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile label="Total de itens" value={summary.total} intent="neutral" />
        <KpiTile label="Valor em estoque" value={formatCurrency(summary.value)} intent="neutral" />
        <KpiTile label="Sem locação" value={summary.withoutLocation} intent={summary.withoutLocation > 0 ? "warn" : "ok"} />
        <KpiTile label="Sem etiqueta" value={summary.withoutLabel} intent={summary.withoutLabel > 0 ? "warn" : "ok"} />
      </section>

      <div className="mt-6 flex flex-wrap items-end gap-3">
        <div className="min-w-48"><Label htmlFor="inv-search" className="sr-only">Busca</Label><Input id="inv-search" placeholder="Busca" value={search} onChange={(e) => { setSearch(e.target.value); setSelectedIds([]); }} /></div>
        <FilterSelect id="inv-unit" label="Filtrar por unidade" value={unitId} allLabel="Todas as unidades" options={units.map((u) => ({ value: u.id, label: u.name }))} onChange={(v) => { setUnitId(v); setSelectedIds([]); }} />
        <FilterSelect id="inv-kind" label="Filtrar por tipo" value={kind} allLabel="Tipo: todos" options={Object.entries(PART_KIND_LABELS).map(([value, text]) => ({ value, label: text }))} onChange={(v) => { setKind(v as StockPartKind | undefined); setSelectedIds([]); }} />
        <FilterSelect id="inv-app" label="Filtrar por aplicação" value={application} allLabel="Aplicação: todas" options={Object.entries(APPLICATION_LABELS).map(([value, text]) => ({ value, label: text }))} onChange={(v) => { setApplication(v as StockApplication | undefined); setSelectedIds([]); }} />
        <FilterSelect id="inv-street" label="Filtrar por rua" value={street} allLabel="Rua: todas" options={streets.map((s) => ({ value: s, label: s }))} onChange={(v) => { setStreet(v); setSelectedIds([]); }} />
        <FilterSelect id="inv-label" label="Filtrar por etiqueta" value={label} allLabel="Etiqueta: todas" options={[{ value: "never", label: "Nunca impressas" }, { value: "printed", label: "Impressas" }]} onChange={(v) => { setLabel(v as "never" | "printed" | undefined); setSelectedIds([]); }} />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2" role="toolbar" aria-label="Ações em lote">
        <span className="text-sm text-muted-foreground">{noBulkSelection ? BULK_NO_SELECTION_REASON : plural(selectedItems.length, "item selecionado", "itens selecionados")}</span>
        {canOperate ? <>
          <span title={noBulkSelection ? BULK_NO_SELECTION_REASON : undefined}>
            <Button size="sm" variant="outline" disabled={noBulkSelection} aria-disabled={noBulkSelection} onClick={() => { if (!noBulkSelection) setDialog("location"); }}><MapPin aria-hidden="true" />Definir locação</Button>
          </span>
          <span title={noBulkSelection ? BULK_NO_SELECTION_REASON : undefined}>
            <Button size="sm" variant="outline" disabled={noBulkSelection} aria-disabled={noBulkSelection} onClick={() => { if (!noBulkSelection) setDialog("category"); }}><FolderTree aria-hidden="true" />Definir categoria</Button>
          </span>
        </> : null}
        <Button size="sm" variant="outline" disabled={filtered.length === 0 || printLabels.isPending} onClick={startPrint}><Printer aria-hidden="true" />Imprimir etiquetas{noBulkSelection ? " (todo o recorte)" : ""}</Button>
        {belowMinimum > 0 ? <Badge variant="destructive"><AlertTriangle aria-hidden="true" />{plural(belowMinimum, "item abaixo do mínimo", "itens abaixo do mínimo")}</Badge> : null}
      </div>

      <Card className="mt-3"><CardContent className="pt-6">
        {filtered.length === 0 ? <EmptyState title="Nenhum item neste recorte" description="Mude a busca ou os filtros para ver outros itens." action={<Button onClick={() => { setSearch(""); setUnitId(undefined); setKind(undefined); setApplication(undefined); setStreet(undefined); setLabel(undefined); setSelectedIds([]); }}>Limpar filtros</Button>} /> : <Table>
          <TableHeader><TableRow>
            <TableHead><Checkbox aria-label="Selecionar todos os itens do recorte" checked={allSelected} onCheckedChange={(c) => toggleAll(c === true)} /></TableHead>
            <TableHead>Código</TableHead><TableHead>Nome</TableHead><TableHead>Cód. cliente</TableHead><TableHead>Localização</TableHead><TableHead>Etiqueta</TableHead><TableHead>Tipo</TableHead><TableHead>Aplicação</TableHead><TableHead>Categoria</TableHead><TableHead>Curva</TableHead><TableHead>Marcas</TableHead><TableHead>Qtd. Total</TableHead><TableHead>Estoque Mín.</TableHead><TableHead>Valor Total</TableHead>
            {canOperate ? <TableHead><span className="sr-only">Ações</span></TableHead> : null}
          </TableRow></TableHeader>
          <TableBody>{filtered.map((item) => {
            const level = stockLevel(item);
            return <TableRow key={item.id}>
              <TableCell><Checkbox aria-label={`Selecionar ${item.name}`} checked={selectedIds.includes(item.id)} onCheckedChange={(c) => toggle(item.id, c === true)} /></TableCell>
              <TableCell className="font-mono text-xs">{item.sku}</TableCell>
              <TableCell><strong>{item.name}</strong><span className="block text-xs text-muted-foreground">{item.unit_name}</span></TableCell>
              <TableCell>{item.client_code || "--"}</TableCell>
              <TableCell>{hasLocation(item) ? <span className="whitespace-nowrap">{locationText(item)}</span> : <span className="text-muted-foreground">sem locação</span>}</TableCell>
              <TableCell>{item.label_printed_at ? <span className="text-xs">Impressa em {formatDateTime(item.label_printed_at)}</span> : <span className="text-xs text-muted-foreground">Nunca impressa</span>}</TableCell>
              <TableCell>{PART_KIND_LABELS[item.kind]}</TableCell>
              <TableCell>{APPLICATION_LABELS[item.application]}</TableCell>
              <TableCell>{item.category || "--"}</TableCell>
              <TableCell><Badge variant="outline">{item.abc_curve}</Badge></TableCell>
              <TableCell>{item.brand || "--"}</TableCell>
              <TableCell><span className="font-mono font-medium tabular-nums">{item.balance} un.</span>{item.reserved > 0 ? <span className="block text-xs text-muted-foreground">{item.reserved} reservada(s)</span> : null}</TableCell>
              <TableCell><span className="font-mono tabular-nums">{item.minimum}</span>{level === "below" ? <Badge variant="destructive" className="ml-2"><AlertTriangle aria-hidden="true" />Abaixo do mínimo</Badge> : level === "reorder" ? <Badge variant="secondary" className="ml-2"><ArrowDownToLine aria-hidden="true" />Repor</Badge> : <CheckCircle2 className="ml-2 inline size-4 text-muted-foreground" aria-label="Saldo seguro" />}</TableCell>
              <TableCell className="font-mono tabular-nums">{formatCurrency(item.total_value)}</TableCell>
              {canOperate ? <TableCell><div className="flex gap-1"><Button size="icon" variant="ghost" aria-label={`Editar ${item.name}`} onClick={() => setEditing(item)}><Pencil aria-hidden="true" /></Button><Button size="icon" variant="ghost" aria-label={`Excluir ${item.name}`} onClick={() => setDeleting(item)}><Trash2 aria-hidden="true" /></Button></div></TableCell> : null}
            </TableRow>;
          })}</TableBody>
        </Table>}
      </CardContent></Card>
    </>}

    {dialog === "new" && lookups.data ? <NewItemDialog lookups={lookups.data} defaultUnitId={unitId} onClose={() => setDialog(null)} /> : null}
    {dialog === "entry" && lookups.data ? <EntryDialog lookups={lookups.data} defaultUnitId={unitId} onClose={() => setDialog(null)} /> : null}
    {dialog === "replenish" && lookups.data ? <ReplenishmentDialog lookups={lookups.data} defaultUnitId={unitId} onClose={() => setDialog(null)} /> : null}
    {dialog === "classify" ? <ClassifyDialog onClose={() => setDialog(null)} /> : null}
    {dialog === "location" && selectedItems.length > 0 ? <LocationDialog items={selectedItems} onClose={() => setDialog(null)} onDone={() => { setDialog(null); setSelectedIds([]); }} /> : null}
    {dialog === "category" && selectedItems.length > 0 ? <CategoryDialog items={selectedItems} onClose={() => setDialog(null)} onDone={() => { setDialog(null); setSelectedIds([]); }} /> : null}
    {editing ? <EditItemDialog item={editing} onClose={() => setEditing(null)} /> : null}
    {deleting ? <DeleteItemDialog item={deleting} onClose={() => { setSelectedIds((cur) => cur.filter((id) => id !== deleting.id)); setDeleting(null); }} /> : null}
    {pendingBatch ? <ConfirmDialog open onOpenChange={(open) => { if (!open) setPendingBatch(null); }} title="Lote impresso com sucesso?" description={`A folha com ${plural(pendingBatch.length, "etiqueta", "etiquetas")} foi aberta em outra janela. As peças só passam a contar como etiquetadas se você confirmar que o lote saiu.`} confirmLabel="Sim, o lote saiu" cancelLabel="Não, nada foi impresso" tone="default" pending={printLabels.isPending} onConfirm={() => printLabels.mutate(pendingBatch, { onSettled: () => setPendingBatch(null) })} /> : null}
  </div>;
}
