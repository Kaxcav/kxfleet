import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearch } from "@tanstack/react-router";
import { CheckCircle2, ClipboardCheck, Filter, ListPlus, Plus, Trash2, Truck } from "lucide-react";
import {
  Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState,
  Input, KpiTile, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  StatusBadge, Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { api } from "../../lib/api";
import { opsApi, type CustomFieldDef, type OperationAnswerFilter } from "../../lib/ops-api";
import { unwrap, useBusinessContext, type Checklist, type ChecklistDetail, type Vehicle } from "../shared/api";
import { CHECKLIST_RESULT_LABELS, humanizeCode, labelOf, MISSING_VALUE, plural, VEHICLE_KIND_LABELS, VEHICLE_STATUS_LABELS } from "../shared/labels";
import { ErrorState, formatDateTime, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { formatPercent } from "./module-utils";
import { answerText, matchesAll, OPERATOR_OPTIONS, operatorLabel, type FilterOperator, type FilterValue, type FilterValues } from "./operation-filters";

interface FilterField { value: string; label: string }

/** Quantos campos personalizados viram colunas da tabela de respostas. */
const MAX_CUSTOM_COLUMNS = 6;

const baseFilterFields: FilterField[] = [
  { value: "asset.plate", label: "Ativo · Placa ou ID" },
  { value: "asset.fleet_number", label: "Ativo · Número da frota" },
  { value: "asset.kind", label: "Ativo · Tipo" },
  { value: "asset.status", label: "Ativo · Situação" },
  { value: "asset.brand", label: "Ativo · Fabricante" },
  { value: "asset.model", label: "Ativo · Modelo" },
  { value: "asset.year", label: "Ativo · Ano" },
  { value: "asset.odometer_km", label: "Ativo · Odômetro cadastrado" },
  { value: "inspection.result", label: "Checklist · Resultado" },
  { value: "inspection.unit_name", label: "Checklist · Filial" },
  { value: "inspection.odometer_km", label: "Checklist · Odômetro" },
  { value: "inspection.completed_at", label: "Checklist · Data de conclusão" },
  { value: "inspection.inspector_name", label: "Checklist · Vistoriador" },
];

function itemValue(item: ChecklistDetail["items"][number] | undefined): FilterValue {
  if (!item) return undefined;
  return item.value_number ?? item.value_text ?? item.answer;
}

/** O campo personalizado lê a resposta da pergunta que o atualiza (ou de uma pergunta com o mesmo código). */
function customFieldItem(detail: ChecklistDetail, field: CustomFieldDef): ChecklistDetail["items"][number] | undefined {
  const codes = new Set([field.code, field.auto_updated_by_question].filter((code): code is string => Boolean(code)));
  return detail.items.find((item) => codes.has(item.item_code));
}

function operationValues(vehicle: Vehicle | undefined, checklist: Checklist | undefined, detail: ChecklistDetail | undefined, fields: CustomFieldDef[]): FilterValues {
  const summary = detail?.checklist ?? checklist;
  const values: FilterValues = {
    "asset.plate": vehicle?.plate ?? summary?.vehicle_plate,
    "asset.fleet_number": vehicle?.fleet_number ?? detail?.vehicles.find((item) => item.role === "primary")?.fleet_number,
    "asset.kind": vehicle?.kind ? labelOf(VEHICLE_KIND_LABELS, vehicle.kind) : undefined,
    "asset.status": vehicle?.status ? labelOf(VEHICLE_STATUS_LABELS, vehicle.status) : undefined,
    "asset.brand": vehicle?.brand,
    "asset.model": vehicle?.model,
    "asset.year": vehicle?.year,
    "asset.odometer_km": vehicle?.odometer_km,
    "inspection.result": summary?.result ? labelOf(CHECKLIST_RESULT_LABELS, summary.result) : undefined,
    "inspection.unit_name": summary?.unit_name,
    "inspection.odometer_km": summary?.odometer_km,
    "inspection.completed_at": summary?.completed_at,
    "inspection.inspector_name": summary?.inspector_name,
  };
  for (const [key, value] of Object.entries(vehicle?.metadata ?? {})) values[`asset.metadata.${key}`] = value;
  for (const item of detail?.items ?? []) {
    values[`question.${item.item_code}`] = itemValue(item);
    values[`question.${item.item_code}.__answer`] = item.answer;
  }
  if (detail) {
    for (const field of fields) {
      const item = customFieldItem(detail, field);
      values[`custom.${field.code}`] = itemValue(item);
      values[`custom.${field.code}.__answer`] = item?.answer;
    }
  }
  return values;
}

const numberFormat = new Intl.NumberFormat("pt-BR");

export function DadosOperacaoPage() {
  const search = useSearch({ strict: false });
  const { tenantId } = useBusinessContext();
  const [filters, setFilters] = useState<OperationAnswerFilter[]>([]);
  const [draftField, setDraftField] = useState("asset.plate");
  const [draftOperator, setDraftOperator] = useState<FilterOperator>("eq");
  const [draftValue, setDraftValue] = useState("");

  const query = useQuery({
    queryKey: ["dados-operacao", tenantId, search.unit],
    queryFn: async () => {
      const [vehicles, checklists, registries] = await Promise.all([
        unwrap(api.GET("/vehicles", { params: { query: { unit_id: search.unit, limit: 100 } } })),
        unwrap(api.GET("/checklists", { params: { query: { unit_id: search.unit, limit: 50 } } })),
        opsApi.listRegistries(),
      ]);
      const details = await Promise.all(checklists.items.slice(0, 12).map((item) => unwrap(api.GET("/checklists/{id}", { params: { path: { id: item.id } } }))));
      return { vehicles: vehicles.items, checklists: checklists.items, details, customFields: registries.custom_fields };
    },
  });
  const title = "Utilização da frota";
  const description = "Odômetro, checklists e conformidade de cada ativo, para comparar a frota.";
  const fieldsLink = <Button variant="outline" asChild><Link to="/modulos/cadastros-avancados" search={{ tab: "fields" }}><ListPlus aria-hidden="true" />Campos personalizados</Link></Button>;
  if (query.isPending) return <><ModuleHeader slug="dados-operacao" title={title} description={description} /><PageSkeleton cards={3} /></>;
  if (query.error) return <><ModuleHeader slug="dados-operacao" title={title} description={description} /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

  const { vehicles: sourceVehicles, checklists: sourceChecklists, details: sourceDetails, customFields: allCustomFields } = query.data;
  const customFields = allCustomFields.slice(0, MAX_CUSTOM_COLUMNS);
  const metadataFields = Array.from(new Set(sourceVehicles.flatMap((vehicle) => Object.keys(vehicle.metadata ?? {})))).map((key) => ({ value: `asset.metadata.${key}`, label: `Ativo · Campo personalizado · ${humanizeCode(key)}` }));
  const customFilterFields = allCustomFields.map((field) => ({ value: `custom.${field.code}`, label: `Campo personalizado · ${field.label}` }));
  const questionFields = Array.from(new Set(sourceDetails.flatMap((detail) => detail.items.map((item) => item.item_code)))).sort().map((code) => ({ value: `question.${code}`, label: `Resposta · ${humanizeCode(code)}` }));
  const filterFields = [...baseFilterFields, ...customFilterFields, ...questionFields, ...metadataFields];
  const fieldLabels = new Map(filterFields.map((field) => [field.value, field.label]));
  const latestForVehicle = (vehicle: Vehicle) => sourceChecklists.filter((item) => item.vehicle_plate === vehicle.plate).sort((a, b) => b.completed_at.localeCompare(a.completed_at))[0];
  const vehicles = sourceVehicles.filter((vehicle) => {
    const latest = latestForVehicle(vehicle);
    const detail = sourceDetails.find((item) => item.checklist.id === latest?.id);
    return matchesAll(operationValues(vehicle, latest, detail, allCustomFields), filters);
  });
  const checklists = sourceChecklists.filter((checklist) => {
    const vehicle = sourceVehicles.find((item) => item.plate === checklist.vehicle_plate);
    const detail = sourceDetails.find((item) => item.checklist.id === checklist.id);
    return matchesAll(operationValues(vehicle, checklist, detail, allCustomFields), filters);
  });
  const visibleChecklistIds = new Set(checklists.map((checklist) => checklist.id));
  const details = sourceDetails.filter((detail) => visibleChecklistIds.has(detail.checklist.id));
  const rows = vehicles.map((vehicle) => {
    const inspections = checklists.filter((item) => item.vehicle_plate === vehicle.plate).sort((a, b) => b.completed_at.localeCompare(a.completed_at));
    const latest = inspections[0];
    const odometer = latest?.odometer_km ?? vehicle.odometer_km ?? undefined;
    const compliant = inspections.filter((item) => item.result !== "rejected").length;
    const conformity = inspections.length > 0 ? (compliant / inspections.length) * 100 : undefined;
    return { vehicle, latest, inspections: inspections.length, odometer, conformity };
  });
  const approved = checklists.filter((item) => item.result !== "rejected").length;
  const fleetConformity = checklists.length > 0 ? (approved / checklists.length) * 100 : 0;
  const noFilteredData = vehicles.length === 0 || checklists.length === 0;

  const addFilter = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (draftOperator !== "is_nok" && !draftValue.trim()) return;
    setFilters((current) => [...current, { field: draftField, operator: draftOperator, value: draftOperator === "is_nok" ? "" : draftValue.trim() }]);
    setDraftValue("");
  };

  return <div>
    <ModuleHeader slug="dados-operacao" title={title} description={description} actions={fieldsLink} />

    <Card className="mb-6">
      <CardHeader><CardTitle className="flex items-center gap-2"><Filter className="size-5" aria-hidden="true" />Filtrar pelas respostas dos checklists</CardTitle><CardDescription>Combine condições sobre os ativos, os checklists, os campos personalizados e as respostas. A tela mostra só o que atende a todas. Considera os {plural(sourceChecklists.length, "checklist mais recente", "checklists mais recentes")} e até 100 ativos. Os filtros por resposta valem para os 12 checklists mais recentes.</CardDescription></CardHeader>
      <CardContent>
        <form className="grid items-end gap-3 lg:grid-cols-[1.4fr_1fr_1fr_auto]" onSubmit={addFilter}>
          <div><Label htmlFor="operation-filter-field">Filtrar por</Label><Select value={draftField} onValueChange={setDraftField}><SelectTrigger id="operation-filter-field" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent>{filterFields.map((field) => <SelectItem key={field.value} value={field.value}>{field.label}</SelectItem>)}</SelectContent></Select></div>
          <div><Label htmlFor="operation-filter-operator">Condição</Label><Select value={draftOperator} onValueChange={(value) => { setDraftOperator(value as FilterOperator); if (value === "is_nok") setDraftValue(""); }}><SelectTrigger id="operation-filter-operator" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent>{OPERATOR_OPTIONS.map((operator) => <SelectItem key={operator.value} value={operator.value}>{operator.label}</SelectItem>)}</SelectContent></Select></div>
          <div><Label htmlFor="operation-filter-value">Valor</Label><Input id="operation-filter-value" className="mt-2" value={draftValue} onChange={(event) => setDraftValue(event.target.value)} disabled={draftOperator === "is_nok"} placeholder={draftOperator === "between" ? "1000, 2000" : draftOperator === "in" ? "Cavalo, Van" : draftOperator === "is_nok" ? "Não precisa de valor" : "Digite o valor"} /></div>
          <Button type="submit" disabled={draftOperator !== "is_nok" && !draftValue.trim()}><Plus aria-hidden="true" />Adicionar filtro</Button>
        </form>
        <p className="mt-3 text-xs text-muted-foreground">Em <strong>Entre dois valores</strong>, separe os limites por vírgula. Em <strong>Está na lista</strong>, separe os valores por vírgula. <strong>Resposta Não OK</strong> mostra só quem respondeu Não OK àquela pergunta.</p>
        {filters.length > 0 ? <div className="mt-4 flex flex-wrap items-center gap-2"><span className="text-sm font-medium">{plural(filters.length, "filtro ativo", "filtros ativos")}:</span>{filters.map((filter, index) => <Badge key={`${filter.field}-${filter.operator}-${index}`} variant="secondary" className="gap-1 py-1 pl-3 pr-1">{fieldLabels.get(filter.field) ?? filter.field} · {operatorLabel(filter.operator)}{filter.value ? ` · ${filter.value}` : ""}<Button type="button" size="sm" variant="ghost" className="size-6 p-0" onClick={() => setFilters((current) => current.filter((_, itemIndex) => itemIndex !== index))} aria-label={`Remover filtro ${index + 1}`}><Trash2 aria-hidden="true" /></Button></Badge>)}<Button type="button" variant="ghost" size="sm" onClick={() => setFilters([])}>Limpar todos</Button></div> : <p className="mt-4 text-sm text-muted-foreground">Nenhum filtro ativo. Adicione uma condição para recortar os ativos e os checklists.</p>}
      </CardContent>
    </Card>

    {sourceVehicles.length === 0 || sourceChecklists.length === 0 ? <EmptyState icon={Truck} title="Ainda não há dados para comparar" description={sourceVehicles.length === 0 ? "Não há ativos neste recorte. Escolha outra filial no filtro do topo ou cadastre os ativos." : "Não há checklists para cruzar com os ativos. Eles aparecem aqui assim que forem feitos."} action={sourceVehicles.length === 0 ? <Button asChild><Link to="/veiculos">Ver ativos</Link></Button> : <Button asChild><Link to="/checklists">Ver checklists realizados</Link></Button>} /> : noFilteredData ? <EmptyState icon={Filter} title="Nenhum resultado para os filtros" description={`Com os filtros atuais restaram ${plural(vehicles.length, "ativo", "ativos")} e ${plural(checklists.length, "checklist", "checklists")}. Remova ou ajuste as condições para ver os números de volta.`} action={<Button onClick={() => setFilters([])}>Limpar filtros</Button>} /> : <>
      <section aria-label="Resumo da utilização" className="grid gap-3 sm:grid-cols-3">
        <KpiTile label="Ativos analisados" value={vehicles.length} intent="neutral" />
        <KpiTile label="Checklists analisados" value={`${checklists.length} de ${sourceChecklists.length}`} intent="neutral" />
        <KpiTile label="Conformidade dos checklists" value={formatPercent(fleetConformity)} intent={fleetConformity >= 90 ? "ok" : "warn"} />
      </section>
      <p className="mt-3 text-xs leading-5 text-muted-foreground">Checklists aprovados e aprovados com restrições contam como conformes; os reprovados ficam fora. A situação das revisões de cada ativo fica em <Link to="/modulos/preventiva" className="underline">Preventiva</Link>.</p>

      <Card className="mt-6">
        <CardHeader><CardTitle>Odômetro e conformidade por ativo</CardTitle><CardDescription>Odômetro do checklist mais recente; se o ativo não tem checklist, vale o odômetro do cadastro.</CardDescription></CardHeader>
        <CardContent><Table><TableHeader><TableRow><TableHead>Ativo</TableHead><TableHead>Tipo</TableHead><TableHead>Odômetro</TableHead><TableHead>Checklists</TableHead><TableHead>Conformidade</TableHead></TableRow></TableHeader><TableBody>{rows.map((row) => <TableRow key={row.vehicle.id}><TableCell><Link to="/veiculos/$id" params={{ id: row.vehicle.id }} className="font-mono font-semibold hover:underline">{row.vehicle.plate}</Link><span className="block text-xs text-muted-foreground">{row.vehicle.fleet_number ?? "Sem número de frota"}</span></TableCell><TableCell>{labelOf(VEHICLE_KIND_LABELS, row.vehicle.kind)}</TableCell><TableCell>{row.odometer === undefined ? <span className="text-muted-foreground">{MISSING_VALUE}</span> : row.latest ? <Link to="/checklists/$id" params={{ id: row.latest.id }} className="font-mono tabular-nums hover:underline">{numberFormat.format(row.odometer)} km</Link> : <span className="font-mono tabular-nums">{numberFormat.format(row.odometer)} km</span>}</TableCell><TableCell className="font-mono tabular-nums">{row.inspections}</TableCell><TableCell>{row.conformity === undefined ? <Badge variant="outline">Sem checklist</Badge> : <Badge variant={row.conformity >= 90 ? "secondary" : "destructive"}>{formatPercent(row.conformity)}</Badge>}</TableCell></TableRow>)}</TableBody></Table></CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader><CardTitle>Campos personalizados nos checklists</CardTitle><CardDescription>O valor de cada campo personalizado, lido da resposta do checklist que o atualiza.{allCustomFields.length > MAX_CUSTOM_COLUMNS ? ` Mostrando os ${MAX_CUSTOM_COLUMNS} primeiros de ${allCustomFields.length}.` : ""}</CardDescription></CardHeader>
        <CardContent>{customFields.length === 0 ? <EmptyState icon={ListPlus} title="Nenhum campo personalizado" description="Crie campos personalizados para acompanhar, por exemplo, o horímetro ou o número do lacre em cada checklist." action={<Button asChild><Link to="/modulos/cadastros-avancados" search={{ tab: "fields" }}>Criar campo personalizado</Link></Button>} /> : details.length === 0 ? <EmptyState title="Nenhum checklist com respostas" description="Não há respostas detalhadas no recorte para mostrar os campos personalizados." /> : <Table><TableHeader><TableRow><TableHead>Checklist / ativo</TableHead><TableHead>Concluído em</TableHead>{customFields.map((field) => <TableHead key={field.id}>{field.label}</TableHead>)}</TableRow></TableHeader><TableBody>{details.map((detail) => <TableRow key={detail.checklist.id}><TableCell><Link to="/checklists/$id" params={{ id: detail.checklist.id }} className="font-mono font-medium hover:underline">{detail.checklist.vehicle_plate ?? detail.vehicles.find((vehicle) => vehicle.role === "primary")?.plate ?? MISSING_VALUE}</Link><span className="block text-xs text-muted-foreground">{detail.checklist.unit_name ?? "Filial não identificada"}</span></TableCell><TableCell><time dateTime={detail.checklist.completed_at}>{formatDateTime(detail.checklist.completed_at)}</time></TableCell>{customFields.map((field) => { const item = customFieldItem(detail, field); return <TableCell key={field.id}><span className={item ? "font-medium" : "text-muted-foreground"}>{answerText(itemValue(item))}</span></TableCell>; })}</TableRow>)}</TableBody></Table>}</CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader><CardTitle className="flex items-center gap-2"><ClipboardCheck className="size-5" aria-hidden="true" />Cavalo e carreta em cada checklist</CardTitle><CardDescription>Os ativos ligados em cada checklist detalhado.</CardDescription></CardHeader>
        <CardContent>{details.length === 0 ? <EmptyState title="Nenhum conjunto para mostrar" description="Faça um checklist de cavalo e carreta para ver a composição aqui." /> : <Table><TableHeader><TableRow><TableHead>Cavalo</TableHead><TableHead>Carreta</TableHead><TableHead>Resultado</TableHead><TableHead>Concluído em</TableHead></TableRow></TableHeader><TableBody>{details.map((detail) => {
          const tractor = detail.vehicles.find((vehicle) => vehicle.role === "primary");
          const trailers = detail.vehicles.filter((vehicle) => vehicle.role === "trailer");
          return <TableRow key={detail.checklist.id}><TableCell><Link to="/checklists/$id" params={{ id: detail.checklist.id }} className="font-mono font-medium hover:underline">{tractor?.plate ?? detail.checklist.vehicle_plate ?? "Não identificado"}</Link></TableCell><TableCell>{trailers.length > 0 ? trailers.map((trailer) => <span key={trailer.vehicle_id} className="block font-mono text-xs">{trailer.plate ?? MISSING_VALUE}</span>) : <span className="text-muted-foreground">Sem carreta ligada</span>}</TableCell><TableCell><StatusBadge status={detail.checklist.result} /></TableCell><TableCell><time dateTime={detail.checklist.completed_at}>{formatDateTime(detail.checklist.completed_at)}</time></TableCell></TableRow>;
        })}</TableBody></Table>}</CardContent>
      </Card>
      <p className="mt-4 flex items-center gap-2 text-xs text-muted-foreground"><CheckCircle2 className="size-4 text-status-ok" aria-hidden="true" />Os números desta tela vêm dos registros da sua operação. Nada é estimado.</p>
    </>}
  </div>;
}
