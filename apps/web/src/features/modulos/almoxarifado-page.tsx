import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowDownToLine, Boxes, CheckCircle2, MapPin, Plus, Printer, QrCode, ShoppingBasket, Warehouse } from "lucide-react";
import {
  Alert, AlertDescription, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Checkbox,
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, EmptyState,
  Input, KpiTile, Label, Progress, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { opsApi, type StockInventoryItem, type StockMovement } from "../../lib/ops-api";
import { useBusinessContext } from "../shared/api";
import { FilterSelect } from "../shared/filters";
import { plural } from "../shared/labels";
import { notify } from "../shared/notify";
import { ErrorState, formatDateTime, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { formatCurrency, formatPercent } from "./module-utils";

type LabelFormat = Parameters<typeof opsApi.printStockLabels>[1];
interface StockData { items: StockInventoryItem[]; movements: StockMovement[] }

const stages: { id: StockMovement["stage"]; label: string }[] = [
  { id: "requested", label: "Solicitações" },
  { id: "separated", label: "Separado" },
  { id: "dispatched", label: "Expedição" },
  { id: "applied", label: "Aplicado em O.S." },
];
const movementKinds: Record<StockMovement["kind"], string> = { in: "Entrada", out: "Saída", reserve: "Reserva", transfer: "Transferência", adjust: "Ajuste" };

export function AlmoxarifadoPage() {
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const [unitId, setUnitId] = useState<string | undefined>();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [labelFormat, setLabelFormat] = useState<LabelFormat>("thermal_zebra");
  const query = useQuery<StockData>({ queryKey: ["almoxarifado", tenantId], queryFn: () => opsApi.listStock() });
  const partsQuery = useQuery({
    queryKey: ["almoxarifado-parts", tenantId],
    queryFn: () => opsApi.listPartsAndRequests(),
  });
  const catalog = partsQuery.data?.catalog ?? [];

  const [stockDialogOpen, setStockDialogOpen] = useState(false);
  const [stockPartId, setStockPartId] = useState("");
  const [stockUnitId, setStockUnitId] = useState("none");
  const [stockAisle, setStockAisle] = useState("");
  const [stockShelf, setStockShelf] = useState("");
  const [stockBin, setStockBin] = useState("");
  const [stockBalance, setStockBalance] = useState(0);
  const [stockReserved, setStockReserved] = useState(0);
  const [stockMinimum, setStockMinimum] = useState(0);
  const [stockReorderPoint, setStockReorderPoint] = useState(0);

  const resetStockForm = () => {
    setStockPartId("");
    setStockUnitId("none");
    setStockAisle("");
    setStockShelf("");
    setStockBin("");
    setStockBalance(0);
    setStockReserved(0);
    setStockMinimum(0);
    setStockReorderPoint(0);
  };

  const createStockItem = useMutation({
    mutationFn: (payload: {
      part_id: string;
      unit_id?: string;
      aisle: string;
      shelf: string;
      bin: string;
      balance: number;
      reserved: number;
      minimum: number;
      reorder_point: number;
    }) => opsApi.createStockItem(payload),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ["almoxarifado", tenantId] });
      setStockDialogOpen(false);
      resetStockForm();
      notify.success(`Item ${created.name ?? created.sku} cadastrado no estoque.`);
    },
    onError: (error) => notify.error(error, "Não foi possível cadastrar o item no estoque."),
  });

  const submitStockItem = () => {
    if (!stockPartId) {
      notify.errorText("Escolha uma peça do catálogo.");
      return;
    }
    createStockItem.mutate({
      part_id: stockPartId,
      unit_id: stockUnitId && stockUnitId !== "none" ? stockUnitId : undefined,
      aisle: stockAisle.trim(),
      shelf: stockShelf.trim(),
      bin: stockBin.trim(),
      balance: stockBalance,
      reserved: stockReserved,
      minimum: stockMinimum,
      reorder_point: stockReorderPoint,
    });
  };
  const printLabels = useMutation({
    mutationFn: ({ itemIds, format }: { itemIds: string[]; format: LabelFormat }) => opsApi.printStockLabels(itemIds, format),
    onSuccess: (result, variables) => {
      queryClient.setQueryData<StockData>(["almoxarifado", tenantId], (current) => current ? { ...current, items: current.items.map((item) => variables.itemIds.includes(item.id) ? { ...item, label_printed_at: result.generated_at } : item) } : current);
      setSelectedIds([]);
      notify.success(`${plural(result.printed, "etiqueta enviada", "etiquetas enviadas")} para impressão.`);
    },
    onError: (error) => notify.error(error, "Não foi possível imprimir as etiquetas."),
  });
  const replenishment = useMutation({
    mutationFn: (selectedUnit: string | undefined) => opsApi.generateReplenishmentAcquisition(selectedUnit),
    onSuccess: (acquisition) => {
      notify.success(`Lista de reposição criada: compra ${acquisition.code} com ${plural(acquisition.items.length, "item", "itens")} para cotação.`);
      void queryClient.invalidateQueries({ queryKey: ["aquisicoes"] });
    },
    onError: (error) => notify.error(error, "Não foi possível gerar a lista de reposição."),
  });

  if (query.isPending) return <><ModuleHeader slug="almoxarifado" title="Almoxarifado" description="Estoque por filial: onde cada peça está, etiquetas e reposição." /><PageSkeleton cards={4} /></>;
  if (query.error) return <><ModuleHeader slug="almoxarifado" title="Almoxarifado" description="Estoque por filial: onde cada peça está, etiquetas e reposição." /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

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
    <ModuleHeader slug="almoxarifado" title="Almoxarifado" description="Estoque por filial: onde cada peça está, etiquetas e reposição." actions={<>
      <Button onClick={() => setStockDialogOpen(true)}><Plus aria-hidden="true" />Novo item de estoque</Button>
      <Button variant="outline" disabled={filtered.length === 0 || printLabels.isPending} onClick={() => printLabels.mutate({ itemIds: printTargets, format: labelFormat })}><Printer aria-hidden="true" />{printLabels.isPending ? "Imprimindo..." : "Imprimir etiquetas"}</Button>
      <Button disabled={lowItems.length === 0 || replenishment.isPending} onClick={() => replenishment.mutate(unitId)}><ShoppingBasket aria-hidden="true" />{replenishment.isPending ? "Gerando..." : "Gerar lista de reposição"}</Button>
    </>} />
    {items.length === 0 ? <EmptyState icon={Warehouse} title="Nenhum item em estoque" description="Ainda não há saldo de peças no estoque. Cadastre o primeiro item para começar." action={<Button onClick={() => setStockDialogOpen(true)}><Plus aria-hidden="true" />Cadastrar item</Button>} /> : <>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <FilterSelect id="stock-unit" label="Filtrar estoque por filial" value={unitId} allLabel="Todas as filiais" options={units.map((unit) => ({ value: unit.id, label: unit.name }))} onChange={changeUnit} />
        <div><Label htmlFor="stock-label-format" className="sr-only">Formato da etiqueta</Label><Select value={labelFormat} onValueChange={(value) => setLabelFormat(value as LabelFormat)}><SelectTrigger id="stock-label-format" aria-label="Formato da etiqueta" className="bg-card"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="thermal_zebra">Térmica Zebra</SelectItem><SelectItem value="a4_sheet">Folha A4</SelectItem></SelectContent></Select></div>
        <p className="pb-2 text-xs text-muted-foreground">{selectedIds.length > 0 ? `${plural(selectedIds.length, "item selecionado", "itens selecionados")}` : `Sem seleção: imprimir os ${plural(filtered.length, "item", "itens")} do recorte`} · {plural(lowItems.length, "item", "itens")} para repor</p>
      </div>
      <section aria-label="Resumo do almoxarifado" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile label="Filiais com estoque" value={unitId ? 1 : units.length} intent="neutral" />
        <KpiTile label="Saldo em estoque" value={formatCurrency(inventoryValue)} intent="neutral" />
        <KpiTile label="Abaixo do mínimo" value={belowMinimum} intent={belowMinimum > 0 ? "fail" : "ok"} />
        <KpiTile label="Para repor" value={lowItems.length} intent={lowItems.length > 0 ? "warn" : "ok"} />
      </section>

      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[1.8fr_1fr]">
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Boxes className="size-5" aria-hidden="true" />Saldo, endereço e etiquetas</CardTitle><CardDescription>Marque os itens para imprimir ou use todo o recorte. A etiqueta tem um código de barras 2D (QR) que identifica a posição no estoque.</CardDescription></CardHeader>
          <CardContent>{filtered.length === 0 ? <EmptyState title="Nenhum saldo no recorte" description="Escolha outra filial para consultar o estoque." action={<Button onClick={() => changeUnit(undefined)}>Ver todas as filiais</Button>} /> : <Table><TableHeader><TableRow><TableHead><Checkbox aria-label="Selecionar todos os itens do recorte" checked={allSelected} onCheckedChange={(checked) => toggleAll(checked === true)} /></TableHead><TableHead>Item / filial</TableHead><TableHead>Localização</TableHead><TableHead>Etiqueta</TableHead><TableHead>Saldo</TableHead><TableHead>Mínimo / reposição</TableHead><TableHead>Situação</TableHead></TableRow></TableHeader><TableBody>{filtered.map((item) => {
            const level = item.reorder_point > 0 ? Math.min(100, (item.balance / item.reorder_point) * 100) : 100;
            return <TableRow key={item.id}>
              <TableCell><Checkbox aria-label={`Selecionar ${item.name}`} checked={selectedIds.includes(item.id)} onCheckedChange={(checked) => toggleItem(item.id, checked === true)} /></TableCell>
              <TableCell><div className="flex items-center gap-2"><strong>{item.name}</strong><Badge variant="outline">Classe {item.abc_curve}</Badge></div><span className="block font-mono text-xs text-muted-foreground">{item.sku} · {item.unit_name}</span><span className="mt-1 block text-xs text-muted-foreground">{plural(item.reserved, "reservada", "reservadas")} · {formatCurrency(item.unit_cost)}/un.</span></TableCell>
              <TableCell><span className="inline-flex items-center gap-1.5 whitespace-nowrap font-medium"><MapPin className="size-4 text-muted-foreground" aria-hidden="true" />{item.aisle} · {item.shelf} · {item.bin}</span></TableCell>
              <TableCell><span className="inline-flex items-center gap-2"><QrCode className="size-7 shrink-0" aria-hidden="true" /><span className="font-mono text-xs">{item.qr_code}</span></span>{item.label_printed_at ? <span className="mt-1 block text-xs text-muted-foreground">Impressa em {formatDateTime(item.label_printed_at)}</span> : <span className="mt-1 block text-xs text-muted-foreground">Etiqueta pendente</span>}</TableCell>
              <TableCell><div className="min-w-24"><span className="font-mono font-medium tabular-nums">{item.balance} un.</span><Progress className="mt-2" value={level} aria-label={`Saldo de ${item.name}: ${item.balance} unidades`} /></div></TableCell>
              <TableCell className="font-mono text-xs tabular-nums">{item.minimum} / {item.reorder_point} un.</TableCell>
              <TableCell>{item.balance <= item.minimum ? <Badge variant="destructive"><AlertTriangle aria-hidden="true" />Abaixo do mínimo</Badge> : item.balance <= item.reorder_point ? <Badge variant="secondary"><ArrowDownToLine aria-hidden="true" />Repor</Badge> : <Badge variant="secondary"><CheckCircle2 aria-hidden="true" />Seguro</Badge>}</TableCell>
            </TableRow>;
          })}</TableBody></Table>}</CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Itens por valor em estoque (A, B, C)</CardTitle><CardDescription>Quanto cada classe pesa no valor do estoque do recorte. A classe A reúne os itens de maior valor.</CardDescription></CardHeader>
          <CardContent className="space-y-5">{curveValues.map(({ curve, value }) => {
            const share = inventoryValue > 0 ? (value / inventoryValue) * 100 : 0;
            return <div key={curve}><div className="mb-2 flex items-center justify-between gap-3"><span className="font-medium">Classe {curve}</span><span className="font-mono text-sm tabular-nums">{formatPercent(share)}</span></div><Progress value={share} aria-label={`Classe ${curve}: ${formatPercent(share)} do valor`} /><p className="mt-2 text-xs text-muted-foreground">{formatCurrency(value)}</p></div>;
          })}<p className="text-xs leading-5 text-muted-foreground">A lista de reposição reúne os itens que chegaram ao estoque mínimo de reposição e abre um pedido de compra para cotação.</p></CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader><CardTitle>Quadro de movimentações</CardTitle><CardDescription>Acompanhe cada item desde a solicitação até a aplicação na Ordem de Serviço (O.S.).</CardDescription></CardHeader>
        <CardContent><div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-4">{stages.map((stage) => {
          const stageMovements = filteredMovements.filter((movement) => movement.stage === stage.id);
          return <section key={stage.id} aria-label={stage.label} className="rounded-lg border bg-muted/20 p-3"><div className="mb-3 flex items-center justify-between gap-2"><h3 className="font-medium">{stage.label}</h3><Badge variant="secondary">{stageMovements.length}</Badge></div>{stageMovements.length === 0 ? <p className="py-6 text-center text-xs text-muted-foreground">Nenhuma movimentação nesta etapa.</p> : <div className="space-y-3">{stageMovements.map((movement) => <article key={movement.id} className="rounded-md border bg-card p-3"><div className="flex items-center justify-between gap-2"><Badge variant="outline">{movementKinds[movement.kind]}</Badge><span className="font-mono text-sm font-medium tabular-nums">{movement.quantity} un.</span></div><h4 className="mt-3 text-sm font-medium">{movement.part_name}</h4><p className="mt-1 font-mono text-xs text-muted-foreground">{movement.sku} · {movement.unit_name}</p><dl className="mt-3 space-y-1 text-xs"><div className="flex justify-between gap-2"><dt className="text-muted-foreground">Ativo / O.S.</dt><dd className="text-right font-mono">{movement.vehicle_plate ?? "--"} · {movement.work_order_code ?? "--"}</dd></div><div className="flex justify-between gap-2"><dt className="text-muted-foreground">Responsável</dt><dd className="text-right">{movement.actor_name}</dd></div></dl><time className="mt-3 block text-xs text-muted-foreground" dateTime={movement.occurred_at}>{formatDateTime(movement.occurred_at)}</time></article>)}</div>}</section>;
        })}</div></CardContent>
      </Card>
    </>}

    <Dialog open={stockDialogOpen} onOpenChange={(open) => { setStockDialogOpen(open); if (!open) resetStockForm(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Novo item de estoque</DialogTitle>
          <DialogDescription>Cadastre onde a peça fica guardada e os níveis de estoque dela.</DialogDescription>
        </DialogHeader>

        {catalog.length === 0 ? (
          <Alert>
            <AlertTriangle className="size-4" aria-hidden="true" />
            <AlertDescription>Cadastre uma peça em Peças antes de criar o item de estoque.</AlertDescription>
          </Alert>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Label htmlFor="stock-part">Peça (obrigatório)</Label>
            <Select value={stockPartId} onValueChange={setStockPartId} disabled={catalog.length === 0}>
              <SelectTrigger id="stock-part" className="mt-2 w-full">
                <SelectValue placeholder={catalog.length === 0 ? "Nenhuma peça disponível" : "Selecione uma peça"} />
              </SelectTrigger>
              <SelectContent>
                {catalog.map((part) => (
                  <SelectItem key={part.id} value={part.id}>
                    {part.name} ({part.sku})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="sm:col-span-2">
            <Label htmlFor="stock-unit-select">Filial</Label>
            <Select value={stockUnitId} onValueChange={setStockUnitId}>
              <SelectTrigger id="stock-unit-select" className="mt-2 w-full">
                <SelectValue placeholder="Selecione a filial" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Sem filial específica</SelectItem>
                {units.map((unit) => (
                  <SelectItem key={unit.id} value={unit.id}>
                    {unit.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <Label htmlFor="stock-aisle">Corredor</Label>
            <Input id="stock-aisle" value={stockAisle} onChange={(event) => setStockAisle(event.target.value)} placeholder="Ex: A1" className="mt-2" />
          </div>

          <div>
            <Label htmlFor="stock-shelf">Prateleira</Label>
            <Input id="stock-shelf" value={stockShelf} onChange={(event) => setStockShelf(event.target.value)} placeholder="Ex: N1" className="mt-2" />
          </div>

          <div className="sm:col-span-2">
            <Label htmlFor="stock-bin">Posição</Label>
            <Input id="stock-bin" value={stockBin} onChange={(event) => setStockBin(event.target.value)} placeholder="Ex: P01" className="mt-2" />
          </div>

          <div>
            <Label htmlFor="stock-balance">Saldo</Label>
            <Input id="stock-balance" type="number" min={0} value={stockBalance} onChange={(event) => setStockBalance(Number.isFinite(event.target.valueAsNumber) ? Math.max(0, Math.trunc(event.target.valueAsNumber)) : 0)} className="mt-2" />
          </div>

          <div>
            <Label htmlFor="stock-reserved">Reservado</Label>
            <Input id="stock-reserved" type="number" min={0} value={stockReserved} onChange={(event) => setStockReserved(Number.isFinite(event.target.valueAsNumber) ? Math.max(0, Math.trunc(event.target.valueAsNumber)) : 0)} className="mt-2" />
          </div>

          <div>
            <Label htmlFor="stock-minimum">Mínimo</Label>
            <Input id="stock-minimum" type="number" min={0} value={stockMinimum} onChange={(event) => setStockMinimum(Number.isFinite(event.target.valueAsNumber) ? Math.max(0, Math.trunc(event.target.valueAsNumber)) : 0)} className="mt-2" />
          </div>

          <div>
            <Label htmlFor="stock-reorder">Ponto de reposição</Label>
            <Input id="stock-reorder" type="number" min={0} value={stockReorderPoint} onChange={(event) => setStockReorderPoint(Number.isFinite(event.target.valueAsNumber) ? Math.max(0, Math.trunc(event.target.valueAsNumber)) : 0)} className="mt-2" />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => { setStockDialogOpen(false); resetStockForm(); }}>Cancelar</Button>
          <Button disabled={catalog.length === 0 || !stockPartId || createStockItem.isPending} onClick={submitStockItem}>
            <CheckCircle2 aria-hidden="true" />{createStockItem.isPending ? "Salvando..." : "Salvar item de estoque"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}
