import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, ArrowDownToLine, Boxes, CheckCircle2, Warehouse, Wrench } from "lucide-react";
import {
  Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState,
  KpiTile, Progress, Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { api } from "../../lib/api";
import { unwrap, useBusinessContext, type Schema } from "../shared/api";
import { FilterSelect } from "../shared/filters";
import { ErrorState, formatDateTime, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { formatCurrency, formatPercent } from "./module-utils";

interface StockDefinition { id: string; name: string; sku: string; balance: number; minimum: number; reorder: number; curve: "A" | "B" | "C"; unitCost: number }
interface StockItem extends StockDefinition { unitId: string }
const definitions: StockDefinition[] = [
  { id: "contra-golpe", name: "Kit contra-golpe", sku: "CG-290-01", balance: 18, minimum: 12, reorder: 16, curve: "A", unitCost: 890 },
  { id: "borrachao", name: "Borrachão de para-lama", sku: "BR-UN-14", balance: 8, minimum: 10, reorder: 14, curve: "B", unitCost: 145.9 },
  { id: "para-brisa", name: "Para-brisa laminado", sku: "PB-LAM-440", balance: 5, minimum: 4, reorder: 6, curve: "A", unitCost: 2190 },
  { id: "cabos", name: "Jogo de cabos de aço", sku: "CA-ACO-08", balance: 22, minimum: 10, reorder: 15, curve: "C", unitCost: 460 },
  { id: "pneus", name: "Pneu 295/80 R22.5", sku: "PN-29580-R225", balance: 12, minimum: 8, reorder: 12, curve: "A", unitCost: 2380 },
  { id: "oleo", name: "Filtro e óleo de motor", sku: "OL-10W40-KIT", balance: 30, minimum: 20, reorder: 25, curve: "B", unitCost: 735 },
];

function stockForUnits(units: Schema["Unit"][]): StockItem[] {
  return units.flatMap((unit, unitIndex) => definitions.map((item, itemIndex) => ({ ...item, unitId: unit.id, balance: Math.max(0, item.balance + ((unitIndex * 5 + itemIndex * 3) % 9) - 4) })));
}

export function AlmoxarifadoPage() {
  const { tenantId } = useBusinessContext();
  const [unitId, setUnitId] = useState<string | undefined>();
  const query = useQuery({
    queryKey: ["almoxarifado", tenantId],
    queryFn: async () => {
      const [units, workOrders] = await Promise.all([
        unwrap(api.GET("/units", { params: { query: { limit: 100 } } })),
        unwrap(api.GET("/nonconformities", { params: { query: { status: "in_progress", limit: 100 } } })),
      ]);
      return { units: units.items, workOrders: workOrders.items };
    },
  });
  if (query.isPending) return <><ModuleHeader slug="almoxarifado" title="Almoxarifado" description="Saldo, segurança e ressuprimento por unidade operacional." /><PageSkeleton cards={4} /></>;
  if (query.error) return <><ModuleHeader slug="almoxarifado" title="Almoxarifado" description="Saldo, segurança e ressuprimento por unidade operacional." /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

  const { units, workOrders } = query.data;
  const stock = stockForUnits(units);
  const filtered = stock.filter((item) => !unitId || item.unitId === unitId);
  const inventoryValue = filtered.reduce((sum, item) => sum + item.balance * item.unitCost, 0);
  const belowMinimum = filtered.filter((item) => item.balance <= item.minimum).length;
  const reorderCount = filtered.filter((item) => item.balance <= item.reorder).length;
  const curveValues = (["A", "B", "C"] as const).map((curve) => ({ curve, value: filtered.filter((item) => item.curve === curve).reduce((sum, item) => sum + item.balance * item.unitCost, 0) }));
  const movements = workOrders.filter((nc) => nc.work_order_id && (!unitId || nc.unit_id === unitId)).slice(0, 10);

  return <div>
    <ModuleHeader slug="almoxarifado" title="Almoxarifado" description="Estoque multi-unidade conectado às OS abertas a partir das vistorias." />
    {units.length === 0 ? <EmptyState icon={Warehouse} title="Nenhuma unidade cadastrada" description="Cadastre uma unidade para organizar os saldos e os pontos de ressuprimento." action={<Button onClick={() => void query.refetch()}>Atualizar unidades</Button>} /> : <>
      <div className="mb-4"><FilterSelect id="stock-unit" label="Filtrar estoque por unidade" value={unitId} allLabel="Todas as unidades" options={units.map((unit) => ({ value: unit.id, label: unit.name }))} onChange={setUnitId} /></div>
      <section aria-label="Resumo do almoxarifado" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile label="Unidades com estoque" value={unitId ? 1 : units.length} intent="neutral" />
        <KpiTile label="Saldo em estoque" value={formatCurrency(inventoryValue)} intent="neutral" />
        <KpiTile label="Abaixo do mínimo" value={belowMinimum} intent={belowMinimum > 0 ? "fail" : "ok"} />
        <KpiTile label="No ponto de ressuprimento" value={reorderCount} intent={reorderCount > 0 ? "warn" : "ok"} />
      </section>

      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Boxes className="size-5" aria-hidden="true" />Saldo e estoque de segurança</CardTitle><CardDescription>Saldos ilustrativos distribuídos pelas unidades reais do tenant.</CardDescription></CardHeader>
          <CardContent>{filtered.length === 0 ? <EmptyState title="Nenhum saldo no recorte" description="Selecione outra unidade para consultar o estoque." action={<Button onClick={() => setUnitId(undefined)}>Ver todas as unidades</Button>} /> : <Table><TableHeader><TableRow><TableHead>Item</TableHead><TableHead>Unidade</TableHead><TableHead>Curva</TableHead><TableHead>Saldo</TableHead><TableHead>Mínimo</TableHead><TableHead>Ressuprimento</TableHead><TableHead>Situação</TableHead></TableRow></TableHeader><TableBody>{filtered.map((item) => {
            const unit = units.find((candidate) => candidate.id === item.unitId);
            const level = Math.min(100, (item.balance / item.reorder) * 100);
            return <TableRow key={`${item.unitId}-${item.id}`}><TableCell><strong>{item.name}</strong><span className="block font-mono text-xs text-muted-foreground">{item.sku}</span></TableCell><TableCell>{unit?.name ?? "Unidade não identificada"}</TableCell><TableCell><Badge variant="outline">Curva {item.curve}</Badge></TableCell><TableCell><div className="min-w-24"><span className="font-mono font-medium tabular-nums">{item.balance} un.</span><Progress className="mt-2" value={level} aria-label={`Saldo de ${item.name}: ${item.balance} unidades`} /></div></TableCell><TableCell className="font-mono tabular-nums">{item.minimum} un.</TableCell><TableCell className="font-mono tabular-nums">{item.reorder} un.</TableCell><TableCell>{item.balance <= item.minimum ? <Badge variant="destructive"><AlertTriangle aria-hidden="true" />Abaixo do mínimo</Badge> : item.balance <= item.reorder ? <Badge variant="secondary"><ArrowDownToLine aria-hidden="true" />Ressuprir</Badge> : <Badge variant="secondary"><CheckCircle2 aria-hidden="true" />Seguro</Badge>}</TableCell></TableRow>;
          })}</TableBody></Table>}</CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Curva ABC por valor em estoque</CardTitle><CardDescription>Participação de cada classe no saldo do recorte.</CardDescription></CardHeader>
          <CardContent className="space-y-5">{curveValues.map(({ curve, value }) => {
            const share = inventoryValue > 0 ? (value / inventoryValue) * 100 : 0;
            return <div key={curve}><div className="mb-2 flex items-center justify-between gap-3"><span className="font-medium">Curva {curve}</span><span className="font-mono text-sm tabular-nums">{formatPercent(share)}</span></div><Progress value={share} aria-label={`Curva ${curve}: ${formatPercent(share)} do valor`} /><p className="mt-2 text-xs text-muted-foreground">{formatCurrency(value)}</p></div>;
          })}<p className="text-xs leading-5 text-muted-foreground">Curva A concentra itens de maior valor e exige reposição prioritária; B e C recebem revisões progressivamente mais espaçadas.</p></CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader><CardTitle className="flex items-center gap-2"><Wrench className="size-5" aria-hidden="true" />Movimentações vinculadas às OS</CardTitle><CardDescription>Reservas previstas para NCs em andamento com OS criada por vistoria.</CardDescription></CardHeader>
        <CardContent>{movements.length === 0 ? <EmptyState icon={Wrench} title="Nenhuma movimentação vinculada" description="Não há OS em andamento com reserva de peça neste recorte." action={<Button variant="outline" asChild><Link to="/nao-conformidades" search={{ status: "in_progress" }}>Ver NCs em andamento</Link></Button>} /> : <Table><TableHeader><TableRow><TableHead>Movimento</TableHead><TableHead>Peça prevista</TableHead><TableHead>Veículo</TableHead><TableHead>OS</TableHead><TableHead>Quantidade</TableHead><TableHead>Vínculo aberto em</TableHead></TableRow></TableHeader><TableBody>{movements.map((nc, index) => <TableRow key={nc.id}><TableCell><Badge variant="secondary"><ArrowDownToLine aria-hidden="true" />Saída prevista</Badge></TableCell><TableCell>{definitions[index % definitions.length]?.name ?? "Item de manutenção"}</TableCell><TableCell className="font-mono">{nc.vehicle_plate ?? nc.vehicle_id}</TableCell><TableCell><Link to="/checklists/$id" params={{ id: nc.checklist_id }} className="font-mono text-xs hover:underline" title="Abrir vistoria de origem">{(nc.work_order_id ?? nc.id).slice(0, 8)}</Link></TableCell><TableCell className="font-mono tabular-nums">1 un.</TableCell><TableCell><time dateTime={nc.created_at}>{formatDateTime(nc.created_at)}</time></TableCell></TableRow>)}</TableBody></Table>}</CardContent>
      </Card>
    </>}
  </div>;
}
