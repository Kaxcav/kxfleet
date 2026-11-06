import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowDownToLine, Boxes, CheckCircle2, MapPin, Printer, QrCode, ShoppingBasket, Warehouse } from "lucide-react";
import { toast } from "sonner";
import {
  Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Checkbox, EmptyState,
  KpiTile, Label, Progress, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { opsApi, type StockInventoryItem, type StockMovement } from "../../lib/ops-api";
import { useBusinessContext } from "../shared/api";
import { FilterSelect } from "../shared/filters";
import { ErrorState, formatDateTime, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { formatCurrency, formatPercent } from "./module-utils";

type LabelFormat = Parameters<typeof opsApi.printStockLabels>[1];
interface StockData { items: StockInventoryItem[]; movements: StockMovement[] }

const stages: { id: StockMovement["stage"]; label: string }[] = [
  { id: "requested", label: "Requisitado" },
  { id: "separated", label: "Separado" },
  { id: "dispatched", label: "Expedição" },
  { id: "applied", label: "Aplicado em OS" },
];
const movementKinds: Record<StockMovement["kind"], string> = { in: "Entrada", out: "Saída", reserve: "Reserva", transfer: "Transferência", adjust: "Ajuste" };

export function AlmoxarifadoPage() {
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const [unitId, setUnitId] = useState<string | undefined>();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [labelFormat, setLabelFormat] = useState<LabelFormat>("thermal_zebra");
  const query = useQuery<StockData>({ queryKey: ["almoxarifado", tenantId], queryFn: () => opsApi.listStock() });
  const printLabels = useMutation({
    mutationFn: ({ itemIds, format }: { itemIds: string[]; format: LabelFormat }) => opsApi.printStockLabels(itemIds, format),
    onSuccess: (result, variables) => {
      queryClient.setQueryData<StockData>(["almoxarifado", tenantId], (current) => current ? { ...current, items: current.items.map((item) => variables.itemIds.includes(item.id) ? { ...item, label_printed_at: result.generated_at } : item) } : current);
      setSelectedIds([]);
      toast.success(`${result.printed} etiqueta(s) enviada(s) para impressão.`);
    },
    onError: (error) => toast.error(`Não foi possível imprimir as etiquetas: ${error.message}`),
  });
  const replenishment = useMutation({
    mutationFn: (selectedUnit: string | undefined) => opsApi.generateReplenishmentAcquisition(selectedUnit),
    onSuccess: (acquisition) => {
      toast.success(`${acquisition.code} criada com ${acquisition.items.length} item(ns) para cotação P2P.`);
      void queryClient.invalidateQueries({ queryKey: ["aquisicoes"] });
    },
    onError: (error) => toast.error(`Não foi possível gerar o ressuprimento: ${error.message}`),
  });

  if (query.isPending) return <><ModuleHeader slug="almoxarifado" title="Almoxarifado" description="Saldo, segurança e ressuprimento por unidade operacional." /><PageSkeleton cards={4} /></>;
  if (query.error) return <><ModuleHeader slug="almoxarifado" title="Almoxarifado" description="Saldo, segurança e ressuprimento por unidade operacional." /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

  const { items, movements } = query.data;
  const units = Array.from(new Map(items.map((item) => [item.unit_id, item.unit_name])).entries()).map(([id, name]) => ({ id, name }));
  const filtered = items.filter((item) => !unitId || item.unit_id === unitId);
  const filteredMovements = movements.filter((movement) => !unitId || movement.unit_name === units.find((unit) => unit.id === unitId)?.name);
  const lowItems = filtered.filter((item) => item.balance <= item.reorder_point);
  const inventoryValue = filtered.reduce((sum, item) => sum + item.balance * item.unit_cost, 0);
  const belowMinimum = filtered.filter((item) => item.balance <= item.minimum).length;
  const curveValues = (["A", "B", "C"] as const).map((curve) => ({ curve, value: filtered.filter((item) => item.abc_curve === curve).reduce((sum, item) => sum + item.balance * item.unit_cost, 0) }));
  const printTargets = selectedIds.length > 0 ? selectedIds : filtered.map((item) => item.id);
  const allSelected = filtered.length > 0 && filtered.every((item) => selectedIds.includes(item.id));

  const changeUnit = (nextUnit: string | undefined) => {
    setUnitId(nextUnit);
    setSelectedIds([]);
  };
  const toggleItem = (id: string, checked: boolean) => setSelectedIds((current) => checked ? Array.from(new Set([...current, id])) : current.filter((itemId) => itemId !== id));
  const toggleAll = (checked: boolean) => setSelectedIds(checked ? filtered.map((item) => item.id) : []);

  return <div>
    <ModuleHeader slug="almoxarifado" title="Almoxarifado" description="Endereçamento físico, etiquetas QR e ressuprimento P2P por unidade operacional." actions={<>
      <Button variant="outline" disabled={filtered.length === 0 || printLabels.isPending} onClick={() => printLabels.mutate({ itemIds: printTargets, format: labelFormat })}><Printer aria-hidden="true" />{printLabels.isPending ? "Imprimindo..." : "Imprimir Etiquetas QR/Térmica"}</Button>
      <Button disabled={lowItems.length === 0 || replenishment.isPending} onClick={() => replenishment.mutate(unitId)}><ShoppingBasket aria-hidden="true" />{replenishment.isPending ? "Gerando..." : "Gerar Cesta de Ressuprimento"}</Button>
    </>} />
    {items.length === 0 ? <EmptyState icon={Warehouse} title="Nenhum item em estoque" description="Não há saldos de almoxarifado disponíveis para este tenant." action={<Button onClick={() => void query.refetch()}>Atualizar estoque</Button>} /> : <>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <FilterSelect id="stock-unit" label="Filtrar estoque por unidade" value={unitId} allLabel="Todas as unidades" options={units.map((unit) => ({ value: unit.id, label: unit.name }))} onChange={changeUnit} />
        <div><Label htmlFor="stock-label-format" className="sr-only">Formato da etiqueta</Label><Select value={labelFormat} onValueChange={(value) => setLabelFormat(value as LabelFormat)}><SelectTrigger id="stock-label-format" aria-label="Formato da etiqueta" className="bg-card"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="thermal_zebra">Térmica Zebra</SelectItem><SelectItem value="a4_sheet">Folha A4</SelectItem></SelectContent></Select></div>
        <p className="pb-2 text-xs text-muted-foreground">{selectedIds.length > 0 ? `${selectedIds.length} item(ns) selecionado(s)` : `Sem seleção: imprimir os ${filtered.length} itens do recorte`} · {lowItems.length} item(ns) no ressuprimento</p>
      </div>
      <section aria-label="Resumo do almoxarifado" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile label="Unidades com estoque" value={unitId ? 1 : units.length} intent="neutral" />
        <KpiTile label="Saldo em estoque" value={formatCurrency(inventoryValue)} intent="neutral" />
        <KpiTile label="Abaixo do mínimo" value={belowMinimum} intent={belowMinimum > 0 ? "fail" : "ok"} />
        <KpiTile label="No ponto de ressuprimento" value={lowItems.length} intent={lowItems.length > 0 ? "warn" : "ok"} />
      </section>

      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[1.8fr_1fr]">
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Boxes className="size-5" aria-hidden="true" />Saldo, endereço e etiquetas</CardTitle><CardDescription>Selecione itens para imprimir ou use todo o recorte. O código QR identifica cada posição de estoque.</CardDescription></CardHeader>
          <CardContent>{filtered.length === 0 ? <EmptyState title="Nenhum saldo no recorte" description="Selecione outra unidade para consultar o estoque." action={<Button onClick={() => changeUnit(undefined)}>Ver todas as unidades</Button>} /> : <Table><TableHeader><TableRow><TableHead><Checkbox aria-label="Selecionar todos os itens do recorte" checked={allSelected} onCheckedChange={(checked) => toggleAll(checked === true)} /></TableHead><TableHead>Item / unidade</TableHead><TableHead>Endereço físico</TableHead><TableHead>Código QR da etiqueta</TableHead><TableHead>Saldo</TableHead><TableHead>Mínimo / pedido</TableHead><TableHead>Situação</TableHead></TableRow></TableHeader><TableBody>{filtered.map((item) => {
            const level = item.reorder_point > 0 ? Math.min(100, (item.balance / item.reorder_point) * 100) : 100;
            return <TableRow key={item.id}>
              <TableCell><Checkbox aria-label={`Selecionar ${item.name}`} checked={selectedIds.includes(item.id)} onCheckedChange={(checked) => toggleItem(item.id, checked === true)} /></TableCell>
              <TableCell><div className="flex items-center gap-2"><strong>{item.name}</strong><Badge variant="outline">Curva {item.abc_curve}</Badge></div><span className="block font-mono text-xs text-muted-foreground">{item.sku} · {item.unit_name}</span><span className="mt-1 block text-xs text-muted-foreground">{item.reserved} reservada(s) · {formatCurrency(item.unit_cost)}/un.</span></TableCell>
              <TableCell><span className="inline-flex items-center gap-1.5 whitespace-nowrap font-medium"><MapPin className="size-4 text-muted-foreground" aria-hidden="true" />{item.aisle} · {item.shelf} · {item.bin}</span></TableCell>
              <TableCell><span className="inline-flex items-center gap-2"><QrCode className="size-7 shrink-0" aria-hidden="true" /><span className="font-mono text-xs">{item.qr_code}</span></span>{item.label_printed_at ? <span className="mt-1 block text-xs text-muted-foreground">Impressa em {formatDateTime(item.label_printed_at)}</span> : <span className="mt-1 block text-xs text-muted-foreground">Etiqueta pendente</span>}</TableCell>
              <TableCell><div className="min-w-24"><span className="font-mono font-medium tabular-nums">{item.balance} un.</span><Progress className="mt-2" value={level} aria-label={`Saldo de ${item.name}: ${item.balance} unidades`} /></div></TableCell>
              <TableCell className="font-mono text-xs tabular-nums">{item.minimum} / {item.reorder_point} un.</TableCell>
              <TableCell>{item.balance <= item.minimum ? <Badge variant="destructive"><AlertTriangle aria-hidden="true" />Abaixo do mínimo</Badge> : item.balance <= item.reorder_point ? <Badge variant="secondary"><ArrowDownToLine aria-hidden="true" />Ressuprir</Badge> : <Badge variant="secondary"><CheckCircle2 aria-hidden="true" />Seguro</Badge>}</TableCell>
            </TableRow>;
          })}</TableBody></Table>}</CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Curva ABC por valor em estoque</CardTitle><CardDescription>Participação de cada classe no saldo do recorte.</CardDescription></CardHeader>
          <CardContent className="space-y-5">{curveValues.map(({ curve, value }) => {
            const share = inventoryValue > 0 ? (value / inventoryValue) * 100 : 0;
            return <div key={curve}><div className="mb-2 flex items-center justify-between gap-3"><span className="font-medium">Curva {curve}</span><span className="font-mono text-sm tabular-nums">{formatPercent(share)}</span></div><Progress value={share} aria-label={`Curva ${curve}: ${formatPercent(share)} do valor`} /><p className="mt-2 text-xs text-muted-foreground">{formatCurrency(value)}</p></div>;
          })}<p className="text-xs leading-5 text-muted-foreground">A cesta de ressuprimento reúne automaticamente os itens com saldo menor ou igual ao ponto de pedido e abre uma Aquisição P2P na fase de Regulação.</p></CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader><CardTitle>Quadro de movimentações</CardTitle><CardDescription>Acompanhe cada item desde a requisição até a aplicação na Ordem de Serviço.</CardDescription></CardHeader>
        <CardContent><div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-4">{stages.map((stage) => {
          const stageMovements = filteredMovements.filter((movement) => movement.stage === stage.id);
          return <section key={stage.id} aria-label={stage.label} className="rounded-lg border bg-muted/20 p-3"><div className="mb-3 flex items-center justify-between gap-2"><h3 className="font-medium">{stage.label}</h3><Badge variant="secondary">{stageMovements.length}</Badge></div>{stageMovements.length === 0 ? <p className="py-6 text-center text-xs text-muted-foreground">Nenhuma movimentação neste estágio.</p> : <div className="space-y-3">{stageMovements.map((movement) => <article key={movement.id} className="rounded-md border bg-card p-3"><div className="flex items-center justify-between gap-2"><Badge variant="outline">{movementKinds[movement.kind]}</Badge><span className="font-mono text-sm font-medium tabular-nums">{movement.quantity} un.</span></div><h4 className="mt-3 text-sm font-medium">{movement.part_name}</h4><p className="mt-1 font-mono text-xs text-muted-foreground">{movement.sku} · {movement.unit_name}</p><dl className="mt-3 space-y-1 text-xs"><div className="flex justify-between gap-2"><dt className="text-muted-foreground">Veículo / OS</dt><dd className="text-right font-mono">{movement.vehicle_plate ?? "—"} · {movement.work_order_code ?? "—"}</dd></div><div className="flex justify-between gap-2"><dt className="text-muted-foreground">Responsável</dt><dd className="text-right">{movement.actor_name}</dd></div></dl><time className="mt-3 block text-xs text-muted-foreground" dateTime={movement.occurred_at}>{formatDateTime(movement.occurred_at)}</time></article>)}</div>}</section>;
        })}</div></CardContent>
      </Card>
    </>}
  </div>;
}
