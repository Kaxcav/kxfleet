import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearch } from "@tanstack/react-router";
import { Activity, CheckCircle2, ClipboardCheck, Filter, Fuel, Gauge, Plus, Timer, Trash2, Truck, Wrench } from "lucide-react";
import { toast } from "sonner";
import {
  Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Checkbox,
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, EmptyState,
  Input, KpiTile, Label, Progress, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  StatusBadge, Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { api } from "../../lib/api";
import { opsApi, type CustomFieldDef, type OperationAnswerFilter } from "../../lib/ops-api";
import { unwrap, useBusinessContext, type Checklist, type ChecklistDetail, type Vehicle } from "../shared/api";
import { ErrorState, formatDateTime, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { formatDecimal, formatHours, formatPercent } from "./module-utils";

const preventiveInterval = 20_000;
const averageSpeed = 52;
const averageConsumption = 2.8;

type FilterOperator = OperationAnswerFilter["operator"];
type FilterValue = string | number | boolean | null | undefined;
type FilterValues = Record<string, FilterValue>;
interface FilterField { value: string; label: string }
interface DynamicField {
  code: string;
  label: string;
  aliases: string[];
  source?: CustomFieldDef;
}

const operatorOptions: { value: FilterOperator; label: string }[] = [
  { value: "eq", label: "Igual (eq)" },
  { value: "neq", label: "Diferente (neq)" },
  { value: "contains", label: "Contém (contains)" },
  { value: "gt", label: "Maior que (gt)" },
  { value: "gte", label: "Maior ou igual (gte)" },
  { value: "lt", label: "Menor que (lt)" },
  { value: "lte", label: "Menor ou igual (lte)" },
  { value: "between", label: "Entre dois valores (between)" },
  { value: "in", label: "Presente na lista (in)" },
  { value: "is_nok", label: "Resposta não conforme (is_nok)" },
];
const baseFilterFields: FilterField[] = [
  { value: "asset.plate", label: "Ativo · Placa" },
  { value: "asset.fleet_number", label: "Ativo · Número da frota" },
  { value: "asset.kind", label: "Ativo · Tipo" },
  { value: "asset.status", label: "Ativo · Status" },
  { value: "asset.brand", label: "Ativo · Fabricante" },
  { value: "asset.model", label: "Ativo · Modelo" },
  { value: "asset.year", label: "Ativo · Ano" },
  { value: "asset.odometer_km", label: "Ativo · Odômetro cadastral" },
  { value: "asset.unit_id", label: "Ativo · ID da unidade" },
  { value: "inspection.result", label: "Vistoria · Resultado" },
  { value: "inspection.unit_name", label: "Vistoria · Unidade" },
  { value: "inspection.odometer_km", label: "Vistoria · Odômetro" },
  { value: "inspection.completed_at", label: "Vistoria · Data de conclusão" },
  { value: "inspection.inspector_name", label: "Vistoria · Inspetor" },
];
const dynamicFieldDefaults: DynamicField[] = [
  { code: "horimetro_motor", label: "Horímetro", aliases: ["horimetro_atual", "horimetro", "horimetro_motor"] },
  { code: "fabricante_quinta_roda", label: "Fabricante Quinta Roda", aliases: ["fabricante_quinta_roda", "quinta_roda_fabricante", "fabricante_da_quinta_roda"] },
  { code: "numero_lacre_bau", label: "Lacre do Baú", aliases: ["numero_lacre_bau", "lacre_bau", "lacre_do_bau", "numero_do_lacre_de_carga"] },
];

function humanize(value: string): string {
  const spaced = value.replaceAll("_", " ");
  return spaced.charAt(0).toLocaleUpperCase("pt-BR") + spaced.slice(1);
}

function itemValue(item: ChecklistDetail["items"][number] | undefined): FilterValue {
  if (!item) return undefined;
  return item.value_number ?? item.value_text ?? item.answer;
}

function displayItemValue(item: ChecklistDetail["items"][number] | undefined): string {
  const value = itemValue(item);
  if (value === undefined || value === null || value === "") return "Não respondido";
  if (value === "nok") return "NOK";
  if (value === "na") return "Não se aplica";
  if (value === "ok") return "OK";
  if (typeof value === "number") return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(value);
  return String(value);
}

function customFieldItem(detail: ChecklistDetail, field: DynamicField): ChecklistDetail["items"][number] | undefined {
  const codes = new Set([field.code, field.source?.auto_updated_by_question, ...field.aliases].filter((code): code is string => Boolean(code)));
  return detail.items.find((item) => codes.has(item.item_code));
}

function operationValues(vehicle: Vehicle | undefined, checklist: Checklist | undefined, detail: ChecklistDetail | undefined, fields: DynamicField[]): FilterValues {
  const summary = detail?.checklist ?? checklist;
  const values: FilterValues = {
    "asset.plate": vehicle?.plate ?? summary?.vehicle_plate,
    "asset.fleet_number": vehicle?.fleet_number ?? detail?.vehicles.find((item) => item.role === "primary")?.fleet_number,
    "asset.kind": vehicle?.kind,
    "asset.status": vehicle?.status,
    "asset.brand": vehicle?.brand,
    "asset.model": vehicle?.model,
    "asset.year": vehicle?.year,
    "asset.odometer_km": vehicle?.odometer_km,
    "asset.unit_id": vehicle?.unit_id ?? summary?.unit_id,
    "inspection.result": summary?.result,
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

function normalized(value: FilterValue): string {
  return String(value ?? "").trim().toLocaleLowerCase("pt-BR");
}

function numeric(value: FilterValue): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value !== "string" || !value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function matchesFilter(values: FilterValues, filter: OperationAnswerFilter): boolean {
  const actual = values[filter.field];
  if (filter.operator === "is_nok") return normalized(actual) === "nok" || normalized(values[`${filter.field}.__answer`]) === "nok";
  if (actual === undefined || actual === null || actual === "") return false;
  const expected = filter.value.trim();
  const actualNumber = numeric(actual);
  const expectedNumber = numeric(expected);
  switch (filter.operator) {
    case "eq": return actualNumber !== undefined && expectedNumber !== undefined ? actualNumber === expectedNumber : normalized(actual) === normalized(expected);
    case "neq": return actualNumber !== undefined && expectedNumber !== undefined ? actualNumber !== expectedNumber : normalized(actual) !== normalized(expected);
    case "contains": return normalized(actual).includes(normalized(expected));
    case "gt": return actualNumber !== undefined && expectedNumber !== undefined && actualNumber > expectedNumber;
    case "gte": return actualNumber !== undefined && expectedNumber !== undefined && actualNumber >= expectedNumber;
    case "lt": return actualNumber !== undefined && expectedNumber !== undefined && actualNumber < expectedNumber;
    case "lte": return actualNumber !== undefined && expectedNumber !== undefined && actualNumber <= expectedNumber;
    case "between": {
      const limits = expected.split(/\s*(?:,|\.\.)\s*/).map(numeric);
      return actualNumber !== undefined && limits.length === 2 && limits[0] !== undefined && limits[1] !== undefined && actualNumber >= limits[0] && actualNumber <= limits[1];
    }
    case "in": {
      const options = expected.split(",").map((value) => normalized(value)).filter(Boolean);
      return options.includes(normalized(actual));
    }
  }
}

function matchesAll(values: FilterValues, filters: OperationAnswerFilter[]): boolean {
  return filters.every((filter) => matchesFilter(values, filter));
}

export function DadosOperacaoPage() {
  const search = useSearch({ strict: false });
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const [filters, setFilters] = useState<OperationAnswerFilter[]>([]);
  const [draftField, setDraftField] = useState("asset.plate");
  const [draftOperator, setDraftOperator] = useState<FilterOperator>("eq");
  const [draftValue, setDraftValue] = useState("");
  const [fieldDialogOpen, setFieldDialogOpen] = useState(false);
  const [fieldCode, setFieldCode] = useState("");
  const [fieldLabel, setFieldLabel] = useState("");
  const [fieldEntity, setFieldEntity] = useState<CustomFieldDef["entity"]>("vehicle");
  const [fieldGroupName, setFieldGroupName] = useState("");
  const [fieldType, setFieldType] = useState<CustomFieldDef["field_type"]>("TEXT");
  const [fieldRequired, setFieldRequired] = useState(false);
  const [fieldOptions, setFieldOptions] = useState("");

  const resetFieldForm = () => {
    setFieldCode("");
    setFieldLabel("");
    setFieldEntity("vehicle");
    setFieldGroupName("");
    setFieldType("TEXT");
    setFieldRequired(false);
    setFieldOptions("");
  };

  const createField = useMutation({
    mutationFn: (payload: Partial<CustomFieldDef>) => opsApi.createCustomField(payload),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ["dados-operacao", tenantId, search.unit] });
      setFieldDialogOpen(false);
      resetFieldForm();
      toast.success(`Campo "${created.label}" cadastrado com sucesso.`);
    },
    onError: (error) => toast.error(`Não foi possível cadastrar o campo: ${error.message}`),
  });

  const submitField = () => {
    if (!fieldCode.trim() || !fieldLabel.trim()) {
      toast.error("Informe o código e o rótulo do campo.");
      return;
    }
    const options = fieldOptions
      .split(",")
      .map((opt) => opt.trim())
      .filter(Boolean);
    createField.mutate({
      code: fieldCode.trim(),
      label: fieldLabel.trim(),
      entity: fieldEntity,
      group_name: fieldGroupName.trim(),
      field_type: fieldType,
      required: fieldRequired,
      options,
    });
  };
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
  if (query.isPending) return <><ModuleHeader slug="dados-operacao" title="Dados da operação" description="Odômetro, utilização e preventiva da frota." /><PageSkeleton cards={4} /></>;
  if (query.error) return <><ModuleHeader slug="dados-operacao" title="Dados da operação" description="Odômetro, utilização e preventiva da frota." /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

  const { vehicles: sourceVehicles, checklists: sourceChecklists, details: sourceDetails, customFields: customFieldSources } = query.data;
  const customFields = dynamicFieldDefaults.map((field) => ({ ...field, source: customFieldSources.find((source) => source.code === field.code) }));
  const metadataFields = Array.from(new Set(sourceVehicles.flatMap((vehicle) => Object.keys(vehicle.metadata ?? {})))).map((key) => ({ value: `asset.metadata.${key}`, label: `Ativo · Campo personalizado · ${humanize(key)}` }));
  const customFilterFields = customFields.map((field) => ({ value: `custom.${field.code}`, label: `Campo dinâmico · ${field.label}` }));
  const questionFields = Array.from(new Set(sourceDetails.flatMap((detail) => detail.items.map((item) => item.item_code)))).sort().map((code) => ({ value: `question.${code}`, label: `Resposta de pergunta · ${humanize(code)}` }));
  const filterFields = [...baseFilterFields, ...customFilterFields, ...questionFields, ...metadataFields];
  const fieldLabels = new Map(filterFields.map((field) => [field.value, field.label]));
  const latestForVehicle = (vehicle: Vehicle) => sourceChecklists.filter((item) => item.vehicle_plate === vehicle.plate).sort((a, b) => b.completed_at.localeCompare(a.completed_at))[0];
  const vehicles = sourceVehicles.filter((vehicle) => {
    const latest = latestForVehicle(vehicle);
    const detail = sourceDetails.find((item) => item.checklist.id === latest?.id);
    return matchesAll(operationValues(vehicle, latest, detail, customFields), filters);
  });
  const checklists = sourceChecklists.filter((checklist) => {
    const vehicle = sourceVehicles.find((item) => item.plate === checklist.vehicle_plate);
    const detail = sourceDetails.find((item) => item.checklist.id === checklist.id);
    return matchesAll(operationValues(vehicle, checklist, detail, customFields), filters);
  });
  const visibleChecklistIds = new Set(checklists.map((checklist) => checklist.id));
  const details = sourceDetails.filter((detail) => visibleChecklistIds.has(detail.checklist.id));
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
  const noFilteredData = vehicles.length === 0 || checklists.length === 0;

  const addFilter = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (draftOperator !== "is_nok" && !draftValue.trim()) return;
    setFilters((current) => [...current, { field: draftField, operator: draftOperator, value: draftOperator === "is_nok" ? "" : draftValue.trim() }]);
    setDraftValue("");
  };

  return <div>
    <ModuleHeader slug="dados-operacao" title="Dados da operação" description="Telemetria de vistoria cruzada com o cadastro real de veículos do tenant." actions={<>
      <Badge variant="outline"><Activity aria-hidden="true" />{checklists.length} de {sourceChecklists.length} vistorias analisadas</Badge>
      <Button onClick={() => setFieldDialogOpen(true)}><Plus aria-hidden="true" />Novo campo</Button>
    </>} />

    <Card className="mb-6">
      <CardHeader><CardTitle className="flex items-center gap-2"><Filter className="size-5" aria-hidden="true" />Construtor de Filtros Avançados por Resposta de Pergunta (10 Operadores Rabbot v3+)</CardTitle><CardDescription>Combine critérios de ativos, vistorias, campos dinâmicos e qualquer resposta carregada. Os resultados e indicadores são atualizados em tempo real.</CardDescription></CardHeader>
      <CardContent>
        <form className="grid items-end gap-3 lg:grid-cols-[1.4fr_1fr_1fr_auto]" onSubmit={addFilter}>
          <div><Label htmlFor="operation-filter-field">Critério operacional</Label><Select value={draftField} onValueChange={setDraftField}><SelectTrigger id="operation-filter-field" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent>{filterFields.map((field) => <SelectItem key={field.value} value={field.value}>{field.label}</SelectItem>)}</SelectContent></Select></div>
          <div><Label htmlFor="operation-filter-operator">Operador</Label><Select value={draftOperator} onValueChange={(value) => { setDraftOperator(value as FilterOperator); if (value === "is_nok") setDraftValue(""); }}><SelectTrigger id="operation-filter-operator" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent>{operatorOptions.map((operator) => <SelectItem key={operator.value} value={operator.value}>{operator.label}</SelectItem>)}</SelectContent></Select></div>
          <div><Label htmlFor="operation-filter-value">Valor</Label><Input id="operation-filter-value" className="mt-2" value={draftValue} onChange={(event) => setDraftValue(event.target.value)} disabled={draftOperator === "is_nok"} placeholder={draftOperator === "between" ? "1000, 2000" : draftOperator === "in" ? "active, maintenance" : draftOperator === "is_nok" ? "Não se aplica" : "Digite o valor"} /></div>
          <Button type="submit" disabled={draftOperator !== "is_nok" && !draftValue.trim()}><Plus aria-hidden="true" />Adicionar filtro</Button>
        </form>
        <p className="mt-3 text-xs text-muted-foreground">Em <strong>between</strong>, separe os limites por vírgula. Em <strong>in</strong>, informe uma lista separada por vírgulas. <strong>is_nok</strong> consulta diretamente a resposta da pergunta.</p>
        {filters.length > 0 ? <div className="mt-4 flex flex-wrap items-center gap-2"><span className="text-sm font-medium">{filters.length} filtro(s) ativo(s):</span>{filters.map((filter, index) => <Badge key={`${filter.field}-${filter.operator}-${index}`} variant="secondary" className="gap-1 py-1 pl-3 pr-1">{fieldLabels.get(filter.field) ?? filter.field} · {filter.operator}{filter.value ? ` · ${filter.value}` : ""}<Button type="button" size="sm" variant="ghost" className="size-6 p-0" onClick={() => setFilters((current) => current.filter((_, itemIndex) => itemIndex !== index))} aria-label={`Remover filtro ${index + 1}`}><Trash2 aria-hidden="true" /></Button></Badge>)}<Button type="button" variant="ghost" size="sm" onClick={() => setFilters([])}>Limpar todos</Button></div> : <p className="mt-4 text-sm text-muted-foreground">Nenhum filtro avançado ativo. Adicione um critério para recortar ativos e vistorias.</p>}
      </CardContent>
    </Card>

    {sourceVehicles.length === 0 || sourceChecklists.length === 0 ? <EmptyState icon={Truck} title="Dados insuficientes para a telemetria" description={sourceVehicles.length === 0 ? "Não há veículos neste recorte. Ajuste o filtro global ou atualize a frota." : "Não há vistorias aceitas para cruzar odômetro e conformidade com a frota."} action={<Button onClick={() => void query.refetch()}>Atualizar dados</Button>} /> : noFilteredData ? <EmptyState icon={Filter} title="Nenhum resultado para os filtros avançados" description={`O recorte atual retornou ${vehicles.length} ativo(s) e ${checklists.length} vistoria(s). Remova ou ajuste os critérios para recuperar os indicadores.`} action={<Button onClick={() => setFilters([])}>Limpar filtros</Button>} /> : <>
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

      <Card className="mt-6">
        <CardHeader><CardTitle>Campos Customizados Dinâmicos</CardTitle><CardDescription>Horímetro, Fabricante Quinta Roda e Lacre do Baú lidos das respostas vinculadas a cada vistoria.</CardDescription></CardHeader>
        <CardContent>{details.length === 0 ? <EmptyState title="Nenhuma vistoria detalhada" description="Não há respostas detalhadas no recorte atual para exibir os campos customizados." /> : <Table><TableHeader><TableRow><TableHead>Vistoria / ativo</TableHead><TableHead>Concluída em</TableHead>{customFields.map((field) => <TableHead key={field.code}><span>{field.label}</span><span className="block font-mono text-[10px] font-normal text-muted-foreground">{field.source?.auto_updated_by_question ?? field.aliases[0]}</span></TableHead>)}</TableRow></TableHeader><TableBody>{details.map((detail) => <TableRow key={detail.checklist.id}><TableCell><Link to="/checklists/$id" params={{ id: detail.checklist.id }} className="font-mono font-medium hover:underline">{detail.checklist.vehicle_plate ?? detail.vehicles.find((vehicle) => vehicle.role === "primary")?.plate ?? detail.checklist.id}</Link><span className="block text-xs text-muted-foreground">{detail.checklist.unit_name ?? "Unidade não identificada"}</span></TableCell><TableCell><time dateTime={detail.checklist.completed_at}>{formatDateTime(detail.checklist.completed_at)}</time></TableCell>{customFields.map((field) => { const item = customFieldItem(detail, field); return <TableCell key={field.code}><span className={item ? "font-medium" : "text-muted-foreground"}>{displayItemValue(item)}</span>{item ? <span className="block text-xs text-muted-foreground">Pergunta: {item.item_code}</span> : null}</TableCell>; })}</TableRow>)}</TableBody></Table>}</CardContent>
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

    <Dialog open={fieldDialogOpen} onOpenChange={(open) => { setFieldDialogOpen(open); if (!open) resetFieldForm(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Novo campo</DialogTitle>
          <DialogDescription>Cadastre um campo personalizado para a operação.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="field-code">Código *</Label>
            <Input id="field-code" value={fieldCode} onChange={(event) => setFieldCode(event.target.value)} placeholder="Ex: horimetro_motor" className="mt-2" />
          </div>
          <div>
            <Label htmlFor="field-label">Rótulo *</Label>
            <Input id="field-label" value={fieldLabel} onChange={(event) => setFieldLabel(event.target.value)} placeholder="Ex: Horímetro do Motor" className="mt-2" />
          </div>
          <div>
            <Label htmlFor="field-entity">Entidade</Label>
            <Select value={fieldEntity} onValueChange={(val) => setFieldEntity(val as CustomFieldDef["entity"])}>
              <SelectTrigger id="field-entity" className="mt-2 w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="vehicle">Veículo (vehicle)</SelectItem>
                <SelectItem value="checklist">Vistoria (checklist)</SelectItem>
                <SelectItem value="service_order">Ordem de Serviço (service_order)</SelectItem>
                <SelectItem value="driver">Motorista (driver)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="field-group">Grupo</Label>
            <Input id="field-group" value={fieldGroupName} onChange={(event) => setFieldGroupName(event.target.value)} placeholder="Ex: Telemetria" className="mt-2" />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="field-type">Tipo</Label>
            <Select value={fieldType} onValueChange={(val) => setFieldType(val as CustomFieldDef["field_type"])}>
              <SelectTrigger id="field-type" className="mt-2 w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="TEXT">Texto (TEXT)</SelectItem>
                <SelectItem value="NUMERIC">Numérico inteiro (NUMERIC)</SelectItem>
                <SelectItem value="DECIMAL">Decimal (DECIMAL)</SelectItem>
                <SelectItem value="CURRENCY">Moeda (CURRENCY)</SelectItem>
                <SelectItem value="DATETIME">Data e hora (DATETIME)</SelectItem>
                <SelectItem value="SINGLE_CHOICE">Escolha única (SINGLE_CHOICE)</SelectItem>
                <SelectItem value="MULTIPLE_CHOICE">Múltipla escolha (MULTIPLE_CHOICE)</SelectItem>
                <SelectItem value="BOOLEAN">Booleano (BOOLEAN)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center space-x-2 sm:col-span-2">
            <Checkbox id="field-required" checked={fieldRequired} onCheckedChange={(checked) => setFieldRequired(checked === true)} />
            <Label htmlFor="field-required" className="cursor-pointer text-sm font-medium leading-none">Obrigatório</Label>
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="field-options">Opções (separadas por vírgula)</Label>
            <Input id="field-options" value={fieldOptions} onChange={(event) => setFieldOptions(event.target.value)} placeholder="Opção 1, Opção 2, Opção 3" className="mt-2" />
            <p className="mt-1 text-xs text-muted-foreground">Relevante para SINGLE_CHOICE e MULTIPLE_CHOICE.</p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => { setFieldDialogOpen(false); resetFieldForm(); }}>Cancelar</Button>
          <Button disabled={!fieldCode.trim() || !fieldLabel.trim() || createField.isPending} onClick={submitField}>
            <CheckCircle2 aria-hidden="true" />{createField.isPending ? "Salvando..." : "Salvar campo"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}
