import { useQuery } from "@tanstack/react-query";
import { Link, useSearch } from "@tanstack/react-router";
import { Activity, CheckCircle2, ClipboardCheck, Fuel, Gauge, Timer, Truck, Wrench } from "lucide-react";
import {
  Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState,
  KpiTile, Progress, StatusBadge, Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { api } from "../../lib/api";
import { unwrap, useBusinessContext } from "../shared/api";
import { ErrorState, formatDateTime, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { formatDecimal, formatHours, formatPercent } from "./module-utils";

const preventiveInterval = 20_000;
const averageSpeed = 52;
const averageConsumption = 2.8;

export function DadosOperacaoPage() {
  const search = useSearch({ strict: false });
  const { tenantId } = useBusinessContext();
  const query = useQuery({
    queryKey: ["dados-operacao", tenantId, search.unit],
    queryFn: async () => {
      const [vehicles, checklists] = await Promise.all([
        unwrap(api.GET("/vehicles", { params: { query: { unit_id: search.unit, limit: 100 } } })),
        unwrap(api.GET("/checklists", { params: { query: { unit_id: search.unit, limit: 50 } } })),
      ]);
      const details = await Promise.all(checklists.items.slice(0, 12).map((item) => unwrap(api.GET("/checklists/{id}", { params: { path: { id: item.id } } }))));
      return { vehicles: vehicles.items, checklists: checklists.items, details };
    },
  });
  if (query.isPending) return <><ModuleHeader slug="dados-operacao" title="Dados da operação" description="Odômetro, utilização e preventiva da frota." /><PageSkeleton cards={4} /></>;
  if (query.error) return <><ModuleHeader slug="dados-operacao" title="Dados da operação" description="Odômetro, utilização e preventiva da frota." /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

  const { vehicles, checklists, details } = query.data;
  const tractors = vehicles.filter((vehicle) => vehicle.kind === "tractor");
  const rows = tractors.map((vehicle) => {
    const inspections = checklists.filter((item) => item.vehicle_plate === vehicle.plate).sort((a, b) => b.completed_at.localeCompare(a.completed_at));
    const latest = inspections[0];
    const odometer = latest?.odometer_km ?? vehicle.odometer_km ?? 0;
    const compliant = inspections.filter((item) => item.result !== "rejected").length;
    const conformity = inspections.length > 0 ? (compliant / inspections.length) * 100 : undefined;
    const nextService = odometer > 0 ? preventiveInterval - (odometer % preventiveInterval) : undefined;
    return { vehicle, latest, inspections: inspections.length, odometer, hours: odometer / averageSpeed, fuel: odometer / averageConsumption, conformity, nextService };
  });
  const approved = checklists.filter((item) => item.result !== "rejected").length;
  const fleetConformity = checklists.length > 0 ? (approved / checklists.length) * 100 : 0;
  const nearPreventive = rows.filter((row) => row.nextService !== undefined && row.nextService <= 2_000).length;
  const estimatedFuel = rows.reduce((sum, row) => sum + row.fuel, 0);

  return <div>
    <ModuleHeader slug="dados-operacao" title="Dados da operação" description="Telemetria de vistoria cruzada com o cadastro real de veículos do tenant." actions={<Badge variant="outline"><Activity aria-hidden="true" />{checklists.length} vistorias analisadas</Badge>} />
    {vehicles.length === 0 || checklists.length === 0 ? <EmptyState icon={Truck} title="Dados insuficientes para a telemetria" description={vehicles.length === 0 ? "Não há veículos neste recorte. Ajuste o filtro global ou atualize a frota." : "Não há vistorias aceitas para cruzar odômetro e conformidade com a frota."} action={<Button onClick={() => void query.refetch()}>Atualizar dados</Button>} /> : <>
      <section aria-label="Resumo da telemetria" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile label="Cavalos analisados" value={tractors.length} intent="neutral" />
        <KpiTile label="Conformidade pré-viagem" value={formatPercent(fleetConformity)} intent={fleetConformity >= 90 ? "ok" : "warn"} />
        <KpiTile label="Preventiva em até 2.000 km" value={nearPreventive} intent={nearPreventive > 0 ? "warn" : "ok"} />
        <KpiTile label="Consumo acumulado estimado" value={`${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 }).format(estimatedFuel)} L`} intent="neutral" />
      </section>
      <p className="mt-3 text-xs leading-5 text-muted-foreground">Horas e litros são estimativas acumuladas a partir do odômetro, usando {averageSpeed} km/h e {averageConsumption} km/L. Não substituem telemetria CAN ou comprovantes de abastecimento.</p>

      <Card className="mt-6">
        <CardHeader><CardTitle className="flex items-center gap-2"><Gauge className="size-5" aria-hidden="true" />Utilização e janela de preventiva</CardTitle><CardDescription>Odômetro mais recente da vistoria, com fallback para o cadastro do veículo.</CardDescription></CardHeader>
        <CardContent>{rows.length === 0 ? <EmptyState icon={Truck} title="Nenhum cavalo no recorte" description="A amostra atual não possui veículos do tipo cavalo para calcular a preventiva." /> : <Table><TableHeader><TableRow><TableHead>Veículo</TableHead><TableHead>Odômetro</TableHead><TableHead>Horas estimadas</TableHead><TableHead>Consumo estimado</TableHead><TableHead>Próxima preventiva</TableHead><TableHead>Conformidade</TableHead></TableRow></TableHeader><TableBody>{rows.map((row) => <TableRow key={row.vehicle.id}><TableCell><Link to="/veiculos/$id" params={{ id: row.vehicle.id }} className="font-mono font-semibold hover:underline">{row.vehicle.plate}</Link><span className="block text-xs text-muted-foreground">{row.vehicle.fleet_number ?? "Sem frota"}</span></TableCell><TableCell>{row.latest ? <Link to="/checklists/$id" params={{ id: row.latest.id }} className="font-mono tabular-nums hover:underline">{new Intl.NumberFormat("pt-BR").format(row.odometer)} km</Link> : <span className="font-mono tabular-nums">{new Intl.NumberFormat("pt-BR").format(row.odometer)} km</span>}</TableCell><TableCell><span className="inline-flex items-center gap-1 font-mono tabular-nums"><Timer className="size-3.5 text-muted-foreground" aria-hidden="true" />{formatHours(row.hours)}</span></TableCell><TableCell><span className="inline-flex items-center gap-1 font-mono tabular-nums"><Fuel className="size-3.5 text-muted-foreground" aria-hidden="true" />{formatDecimal(row.fuel, 0)} L</span></TableCell><TableCell>{row.nextService === undefined ? <span className="text-muted-foreground">Sem odômetro</span> : <div className="min-w-36"><span className="font-mono text-xs tabular-nums">em {new Intl.NumberFormat("pt-BR").format(row.nextService)} km</span><Progress className="mt-2" value={((preventiveInterval - row.nextService) / preventiveInterval) * 100} aria-label={`Progresso do ciclo de preventiva de ${row.vehicle.plate}`} /></div>}</TableCell><TableCell>{row.conformity === undefined ? <Badge variant="outline">Sem amostra</Badge> : <Badge variant={row.conformity >= 90 ? "secondary" : "destructive"}>{formatPercent(row.conformity)} · {row.inspections} vistoria(s)</Badge>}</TableCell></TableRow>)}</TableBody></Table>}</CardContent>
      </Card>

      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><ClipboardCheck className="size-5" aria-hidden="true" />Conformidade por conjunto cavalo + carreta</CardTitle><CardDescription>Vínculos reais das últimas vistorias detalhadas.</CardDescription></CardHeader>
          <CardContent>{details.length === 0 ? <EmptyState title="Nenhum conjunto detalhado" description="Abra uma nova vistoria para analisar a composição cavalo e carreta." /> : <Table><TableHeader><TableRow><TableHead>Cavalo</TableHead><TableHead>Carreta</TableHead><TableHead>Resultado</TableHead><TableHead>Concluída em</TableHead></TableRow></TableHeader><TableBody>{details.map((detail) => {
            const tractor = detail.vehicles.find((vehicle) => vehicle.role === "primary");
            const trailers = detail.vehicles.filter((vehicle) => vehicle.role === "trailer");
            return <TableRow key={detail.checklist.id}><TableCell><Link to="/checklists/$id" params={{ id: detail.checklist.id }} className="font-mono font-medium hover:underline">{tractor?.plate ?? detail.checklist.vehicle_plate ?? "Não identificado"}</Link></TableCell><TableCell>{trailers.length > 0 ? trailers.map((trailer) => <span key={trailer.vehicle_id} className="block font-mono text-xs">{trailer.plate ?? trailer.vehicle_id}</span>) : <span className="text-muted-foreground">Sem carreta vinculada</span>}</TableCell><TableCell><StatusBadge status={detail.checklist.result} /></TableCell><TableCell><time dateTime={detail.checklist.completed_at}>{formatDateTime(detail.checklist.completed_at)}</time></TableCell></TableRow>;
          })}</TableBody></Table>}</CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Wrench className="size-5" aria-hidden="true" />Regra de preventiva da prévia</CardTitle><CardDescription>Critério de referência para visualizar as próximas paradas.</CardDescription></CardHeader>
          <CardContent><dl className="space-y-4 text-sm"><div className="flex items-center justify-between gap-3"><dt className="text-muted-foreground">Intervalo por quilometragem</dt><dd className="font-mono tabular-nums">20.000 km</dd></div><div className="flex items-center justify-between gap-3"><dt className="text-muted-foreground">Janela de atenção</dt><dd className="font-mono tabular-nums">2.000 km</dd></div><div className="flex items-center justify-between gap-3"><dt className="text-muted-foreground">Velocidade média estimada</dt><dd className="font-mono tabular-nums">52 km/h</dd></div><div className="flex items-center justify-between gap-3"><dt className="text-muted-foreground">Consumo médio estimado</dt><dd className="font-mono tabular-nums">2,8 km/L</dd></div></dl><div className="mt-6 rounded-lg border p-4 text-sm text-muted-foreground"><CheckCircle2 className="mb-2 size-5 text-status-ok" aria-hidden="true" />A conformidade considera aprovadas e aprovadas com restrições. Reprovadas permanecem fora do índice até nova vistoria.</div></CardContent>
        </Card>
      </div>
    </>}
  </div>;
}
