import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearch } from "@tanstack/react-router";
import { CheckCircle2, Clock3, ExternalLink, FilterX, GitBranch, LockOpen, MapPin, MessageSquare, Plus, Search, Star, Wrench, X } from "lucide-react";
import {
  Alert, AlertDescription, AlertTitle, Badge, Button, Card, CardContent, CardDescription,
  CardHeader, CardTitle, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader,
  DialogTitle, EmptyState, Input, KpiTile, Label, Progress, Select, SelectContent, SelectItem,
  SelectTrigger, SelectValue,
} from "ui";
import { api } from "../../lib/api";
import { bootstrapQueryOptions } from "../../lib/auth";
import { BR_STATES, validateBrPhone, validateCnpj, validateUf } from "../../lib/br-validators";
import { workshopApi } from "../../lib/ops/workshop-api";
import { opsApi, type ServiceCenter, type ServiceOrderItem, type ServiceOrderSort } from "../../lib/ops-api";
import { invalidateBusiness, unwrap, useBusinessContext, type Nonconformity, type Vehicle } from "../shared/api";
import { ConfirmDialog } from "../shared/confirm-dialog";
import { friendlyError, UserError } from "../shared/errors";
import { FilterSelect } from "../shared/filters";
import { humanizeCode, plural } from "../shared/labels";
import { notify } from "../shared/notify";
import { ErrorState, formatDateTime, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { formatCurrency, formatDecimal, formatHours } from "./module-utils";
import { TOUR } from "../treinamento/tour-ids";
import { invalidateOrders, useActiveUsers, useDebouncedValue, useOsAccess, useOsDetailRoute } from "./os/os-data";
import { AdvanceButton } from "./os/os-advance-button";
import { OsDetailDialog } from "./os/os-detail";
import { NewOrderDialog } from "./os/os-form-dialog";
import { emailsProblem, MAX_CONTACT_EMAILS, normalizeEmails } from "./os/os-workshop-logic";
import {
  appointmentCountLabel, averageOpenAgeHours, centerDistanceLabel, centerHasRating, criticalityLabel, CRITICALITY_OPTIONS, DEFAULT_SERVICE_FILTERS,
  elapsedHours, hasActiveServiceFilters, KIND_LABELS, KIND_OPTIONS, orderIsClosed, orderMarks, ORIGIN_OPTIONS, osErrorMessage, SORT_OPTIONS,
  STEP_LABELS, toServiceOrderFilters, type ServiceFilterState,
} from "./os/os-logic";

type ServiceStep = ServiceOrderItem["step"];
interface BaseData { ncs: Nonconformity[]; vehicles: Vehicle[] }

type PendingConfirm = { type: "release"; order: ServiceOrderItem };

const NO_UF = "none";

const stages: { id: "open" | "in_progress" | "waiting_parts" | "waiting_approval" | "completed"; label: string }[] = [
  { id: "open", label: "Aberta" },
  { id: "in_progress", label: "Em Progresso" },
  { id: "waiting_parts", label: "Aguardando peças" },
  { id: "waiting_approval", label: "Aguardando aprovação" },
  { id: "completed", label: "Concluída" },
];
const nextSteps: Partial<Record<ServiceStep, ServiceStep>> = { open: "in_progress", in_progress: "waiting_parts", waiting_parts: "completed", waiting_approval: "completed" };

/** As colunas são as mesmas situações do Kanban; cancelada fica na última coluna, com a marca Cancelada. */
function boardStep(step: ServiceStep): (typeof stages)[number]["id"] {
  return step === "cancelled" ? "completed" : step;
}

function RatingStars({ rating }: { rating: number }) {
  return <span className="inline-flex items-center gap-0.5" aria-label={`${formatDecimal(rating, 1)} de 5 estrelas`}>{Array.from({ length: 5 }, (_, index) => <Star key={index} className={`size-4 ${index < Math.round(rating) ? "fill-current text-status-ok" : "text-muted-foreground"}`} aria-hidden="true" />)}<span className="ml-1 font-mono text-xs tabular-nums">{formatDecimal(rating, 1)}</span></span>;
}

export function ServicosPage() {
  const search = useSearch({ strict: false });
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const { canOperate } = useOsAccess();
  const detail = useOsDetailRoute();
  const bootstrap = useQuery(bootstrapQueryOptions(search.tenant));
  const users = useActiveUsers();
  const [filters, setFilters] = useState<ServiceFilterState>(DEFAULT_SERVICE_FILTERS);
  const debouncedQuery = useDebouncedValue(filters.q, 300);
  const apiFilters = toServiceOrderFilters({ ...filters, q: debouncedQuery }, search.unit);
  const [createFor, setCreateFor] = useState<{ parent?: ServiceOrderItem } | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [chatOrderId, setChatOrderId] = useState<string | undefined>();
  const [centerDialogOpen, setCenterDialogOpen] = useState(false);
  const [centerName, setCenterName] = useState("");
  const [centerCnpj, setCenterCnpj] = useState("");
  const [centerCity, setCenterCity] = useState("");
  const [centerState, setCenterState] = useState("");
  const [centerPhone, setCenterPhone] = useState("");
  const [centerSegments, setCenterSegments] = useState("");
  const [centerBoxes, setCenterBoxes] = useState(1);
  const [centerEmails, setCenterEmails] = useState<string[]>([""]);
  const [centerWhatsapp, setCenterWhatsapp] = useState("");
  const patchFilters = (changes: Partial<ServiceFilterState>) => setFilters((current) => ({ ...current, ...changes }));

  const resetCenterForm = () => {
    setCenterName("");
    setCenterCnpj("");
    setCenterCity("");
    setCenterState("");
    setCenterPhone("");
    setCenterSegments("");
    setCenterBoxes(1);
    setCenterEmails([""]);
    setCenterWhatsapp("");
  };

  const createCenter = useMutation({
    mutationFn: async (payload: Partial<ServiceCenter> & { contacts?: { contact_emails: string[]; whatsapp: string } }) => {
      const { contacts, ...body } = payload;
      const created = await opsApi.createServiceCenter(body);
      if (contacts && (contacts.contact_emails.length > 0 || contacts.whatsapp)) {
        try {
          await workshopApi.updateCenterContacts(created.id, contacts);
        } catch (error) {
          throw new UserError(`A oficina ${created.name} foi cadastrada, mas os contatos não foram salvos. ${osErrorMessage(error, "")} Abra a O.S. e informe os contatos ao gerar o link.`);
        }
      }
      return created;
    },
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ["servicos", tenantId, search.unit] });
      setCenterDialogOpen(false);
      resetCenterForm();
      notify.success(`Oficina ${created.name} cadastrada.`);
    },
    onError: (error) => notify.errorText(osErrorMessage(error, "Não foi possível cadastrar a oficina.")),
  });

  const submitCenter = () => {
    if (!centerName.trim()) {
      notify.errorText("Informe o nome da oficina.");
      return;
    }
    const cnpjProblem = validateCnpj(centerCnpj);
    if (cnpjProblem) {
      notify.errorText(cnpjProblem);
      return;
    }
    const phoneProblem = validateBrPhone(centerPhone);
    if (phoneProblem) {
      notify.errorText(phoneProblem);
      return;
    }
    const ufProblem = validateUf(centerState);
    if (ufProblem) {
      notify.errorText(ufProblem);
      return;
    }
    const whatsappProblem = validateBrPhone(centerWhatsapp);
    if (whatsappProblem) {
      notify.errorText(whatsappProblem);
      return;
    }
    const segments = centerSegments
      .split(",")
      .map((segment) => segment.trim())
      .filter(Boolean);
    const problem = emailsProblem(centerEmails);
    if (problem) {
      notify.errorText(problem);
      return;
    }
    createCenter.mutate({
      contacts: { contact_emails: normalizeEmails(centerEmails), whatsapp: centerWhatsapp.trim() },
      name: centerName.trim(),
      cnpj: centerCnpj.trim(),
      city: centerCity.trim(),
      state: centerState.trim().toUpperCase(),
      phone: centerPhone.trim(),
      segments: segments.length > 0 ? segments : ["Geral"],
      capacity_boxes: centerBoxes,
    });
  };
  const baseQuery = useQuery<BaseData>({
    queryKey: ["servicos", tenantId, search.unit, "base"],
    queryFn: async () => {
      const [ncs, vehicles] = await Promise.all([
        unwrap(api.GET("/nonconformities", { params: { query: { unit_id: search.unit, status: "in_progress", limit: 100 } } })),
        unwrap(api.GET("/vehicles", { params: { query: { unit_id: search.unit, limit: 100 } } })),
      ]);
      return { ncs: ncs.items, vehicles: vehicles.items };
    },
  });
  const ordersQuery = useQuery({
    queryKey: ["servicos", tenantId, search.unit, "orders", apiFilters],
    queryFn: () => opsApi.listServiceOrders(apiFilters),
    placeholderData: keepPreviousData,
  });
  const advanceOrder = useMutation({
    mutationFn: ({ id, step }: { id: string; step: ServiceStep }) => opsApi.advanceServiceOrder(id, step),
    onSuccess: (updated) => {
      invalidateOrders(queryClient);
      notify.success(`${updated.code} avançou para ${STEP_LABELS[updated.step]}.`);
    },
    onError: (error) => notify.errorText(osErrorMessage(error, "Não foi possível avançar a O.S.")),
  });
  const release = useMutation({
    mutationFn: async (order: ServiceOrderItem) => {
      const nc = baseQuery.data?.ncs.find((item) => item.id === order.nc_id);
      if (!nc) throw new UserError("Só é possível liberar o ativo por aqui quando a O.S. corretiva está ligada a uma não conformidade em andamento.");
      await unwrap(api.PATCH("/nonconformities/{id}", { params: { path: { id: nc.id } }, body: { status: "resolved", note: `Manutenção concluída pela ${order.code}.` } }));
      const vehicle = baseQuery.data?.vehicles.find((item) => item.id === order.vehicle_id);
      try {
        if (vehicle?.status === "blocked") await unwrap(api.POST("/vehicles/{id}/unblock", { params: { path: { id: vehicle.id } } }));
        if (vehicle?.status === "maintenance") await unwrap(api.PATCH("/vehicles/{id}", { params: { path: { id: vehicle.id } }, body: { status: "active" } }));
      } catch (error) {
        throw new UserError(`A não conformidade foi resolvida, mas o ativo não foi liberado. ${friendlyError(error)} Abra a ficha do ativo para concluir a liberação.`);
      }
      return { status: vehicle?.status, plate: order.vehicle_plate };
    },
    onSuccess: ({ status, plate }) => notify.success(status === "blocked" || status === "maintenance" ? `Não conformidade resolvida e ativo ${plate} liberado para a operação.` : `Não conformidade resolvida. O ativo ${plate} já estava liberado.`),
    onError: (error) => notify.error(error, "Não foi possível resolver e liberar."),
    onSettled: () => invalidateBusiness(queryClient),
  });

  const header = <ModuleHeader slug="servicos" title="Serviços" description="Ordens de Serviço (O.S.) corretivas e preventivas e liberação dos ativos." />;
  if (baseQuery.isPending || ordersQuery.isPending) return <>{header}<PageSkeleton cards={4} /></>;
  if (baseQuery.error) return <>{header}<ErrorState error={baseQuery.error} onRetry={() => void baseQuery.refetch()} /></>;
  if (ordersQuery.error) return <>{header}<ErrorState error={ordersQuery.error} onRetry={() => void ordersQuery.refetch()} /></>;

  const { ncs, vehicles } = baseQuery.data;
  const orders = ordersQuery.data.items;
  const centers = ordersQuery.data.service_centers;
  const filtersActive = hasActiveServiceFilters(filters);
  const activeCorrective = orders.filter((order) => order.kind === "corrective" && !orderIsClosed(order));
  const preventive = orders.filter((order) => order.kind === "preventive" && !orderIsClosed(order));
  const now = new Date(ordersQuery.dataUpdatedAt);
  const averageAge = averageOpenAgeHours(orders, now);
  const blocked = vehicles.filter((vehicle) => vehicle.status === "blocked" || vehicle.status === "maintenance").length;
  const chatOrder = orders.find((order) => order.id === chatOrderId);
  const units = (bootstrap.data?.units ?? []).map((unit) => ({ value: unit.id, label: unit.name }));
  const personOptions = (users.data ?? []).map((person) => ({ value: person.id, label: person.name }));
  const canCreate = canOperate && vehicles.length > 0;

  return <div>
    <ModuleHeader slug="servicos" title="Serviços" description="Ordens de Serviço (O.S.) por etapa, com O.S. pai e O.S. filha, oficinas credenciadas e liberação dos ativos." actions={canOperate ? <div className="flex flex-wrap gap-2" data-tour={TOUR.servicosAcoes}><Button onClick={() => setCenterDialogOpen(true)}><Plus aria-hidden="true" />Nova oficina</Button><Button onClick={() => setCreateFor({})} disabled={!canCreate}><Plus aria-hidden="true" />Nova O.S.</Button></div> : undefined} />
    <section aria-label="Resumo de serviços" data-tour={TOUR.servicosResumo} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTile label="O.S. corretivas em andamento" value={activeCorrective.length} intent="neutral" />
      <KpiTile label="Preventivas em andamento" value={preventive.length} intent="neutral" />
      <KpiTile label="Idade média das corretivas abertas" value={averageAge === undefined ? "--" : formatHours(averageAge)} intent="neutral" />
      <KpiTile label="Ativos indisponíveis" value={blocked} intent={blocked > 0 ? "fail" : "ok"} />
    </section>
    <p className="mt-2 text-xs text-muted-foreground">A idade média conta, para cada O.S. corretiva ainda aberta, o tempo desde a abertura até agora. Não é o tempo de reparo das O.S. concluídas.{filtersActive ? " Os números acima consideram só as O.S. que passam pelos filtros." : ""}</p>

    <Card className="mt-6">
      <CardHeader><CardTitle className="flex items-center gap-2"><Wrench className="size-5" aria-hidden="true" />Quadro de Ordens de Serviço (O.S.)</CardTitle><CardDescription>As colunas seguem as mesmas situações do Kanban: Aberta, Em Progresso, Aguardando peças, Aguardando aprovação e Concluída. Uma O.S. filha nasce de outra O.S. (por exemplo, uma peça extra encontrada na oficina) e fica ligada à O.S. pai. O.S. cancelada fica na última coluna, com a marca Cancelada.</CardDescription></CardHeader>
      <CardContent>
        <div className="mb-4 space-y-3" role="search" aria-label="Filtros das O.S.">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-56"><Label htmlFor="service-search" className="sr-only">Buscar por código ou placa</Label><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><Input id="service-search" type="search" className="bg-card pl-9" placeholder="Código ou placa" value={filters.q} onChange={(event) => patchFilters({ q: event.target.value })} /></div>
            <div className="min-w-56"><Label htmlFor="service-sort" className="sr-only">Ordenar por</Label><Select value={filters.sort} onValueChange={(value) => patchFilters({ sort: value as ServiceOrderSort })}><SelectTrigger id="service-sort" aria-label="Ordenar por" className="bg-card"><SelectValue /></SelectTrigger><SelectContent>{SORT_OPTIONS.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent></Select></div>
            <FilterSelect id="service-criticality" label="Filtrar por criticidade" value={filters.criticality} allLabel="Criticidade" options={CRITICALITY_OPTIONS} onChange={(value) => patchFilters({ criticality: value as ServiceFilterState["criticality"] })} />
            <FilterSelect id="service-kind" label="Filtrar por tipo" value={filters.kind} allLabel="Tipo" options={KIND_OPTIONS} onChange={(value) => patchFilters({ kind: value as ServiceFilterState["kind"] })} />
            <FilterSelect id="service-origin" label="Filtrar por origem" value={filters.origin} allLabel="Origem" options={ORIGIN_OPTIONS} onChange={(value) => patchFilters({ origin: value as ServiceFilterState["origin"] })} />
            <FilterSelect id="service-responsible" label="Filtrar por responsável" value={filters.responsibleId} allLabel="Responsável" options={personOptions} onChange={(value) => patchFilters({ responsibleId: value })} />
            <FilterSelect id="service-executor" label="Filtrar por executor" value={filters.executorId} allLabel="Executor" options={personOptions} onChange={(value) => patchFilters({ executorId: value })} />
            <FilterSelect id="service-unit" label="Filtrar por filial" value={filters.unitId} allLabel="Filial" options={units} onChange={(value) => patchFilters({ unitId: value })} />
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2"><Checkbox id="service-overdue" checked={filters.overdue} onCheckedChange={(checked) => patchFilters({ overdue: checked === true })} /><Label htmlFor="service-overdue">Mostrar apenas atrasados</Label></div>
            <div className="flex items-center gap-2"><Checkbox id="service-sos" checked={filters.sos} onCheckedChange={(checked) => patchFilters({ sos: checked === true })} /><Label htmlFor="service-sos">Mostrar apenas SOS</Label></div>
            {filtersActive ? <Button variant="ghost" size="sm" onClick={() => setFilters(DEFAULT_SERVICE_FILTERS)}><FilterX aria-hidden="true" />Limpar filtros</Button> : null}
            {users.error ? <span className="text-xs text-muted-foreground">A lista de pessoas não carregou; os filtros de Responsável e Executor ficam sem opções.</span> : null}
          </div>
        </div>
        {orders.length === 0 ? <EmptyState icon={CheckCircle2} title="Nenhuma O.S. neste quadro" description={filtersActive ? "Nenhuma O.S. combina com os filtros escolhidos. Mude ou limpe os filtros para ver as demais." : "Ainda não há ordens de serviço neste recorte. Use “Nova O.S.” para abrir a primeira."} action={filtersActive ? <Button onClick={() => setFilters(DEFAULT_SERVICE_FILTERS)}>Limpar filtros</Button> : canCreate ? <Button onClick={() => setCreateFor({})}><Plus aria-hidden="true" />Nova O.S.</Button> : undefined} /> : <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-5">{stages.map((stage) => {
          const stageOrders = orders.filter((order) => boardStep(order.step) === stage.id);
          return <section key={stage.id} aria-label={`O.S. em ${stage.label}`} className="rounded-lg border bg-muted/20 p-3"><div className="mb-3 flex items-center justify-between gap-2"><h3 className="font-medium">{stage.label}</h3><Badge variant="secondary">{stageOrders.length}</Badge></div>{stageOrders.length === 0 ? <p className="py-8 text-center text-xs text-muted-foreground">Nenhuma O.S. nesta etapa.</p> : <div className="space-y-3">{stageOrders.map((order) => {
            const targetStep = nextSteps[order.step];
            const parent = orders.find((candidate) => candidate.id === order.parent_id);
            const nc = ncs.find((item) => item.id === order.nc_id);
            const hours = elapsedHours(order.started_at, now);
            const marks = orderMarks(order);
            const closed = orderIsClosed(order);
            return <article key={order.id} className="rounded-md border bg-card p-3">
              <div className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs font-semibold">{order.code}</span><Badge variant={order.kind === "corrective" ? "destructive" : "secondary"}>{KIND_LABELS[order.kind]}</Badge>{marks.map((mark) => <Badge key={mark.key} variant={mark.key === "app" ? "outline" : "destructive"} title={mark.title}>{mark.label}</Badge>)}{order.parent_id ? <Badge variant="outline"><GitBranch aria-hidden="true" />O.S. filha</Badge> : order.children_count > 0 ? <Badge variant="outline"><GitBranch aria-hidden="true" />O.S. pai · {plural(order.children_count, "filha")}</Badge> : null}</div>
              <h4 className="mt-3 text-sm font-semibold">{order.title}</h4><p className="mt-1 text-xs text-muted-foreground">{[order.categories.length > 0 ? order.categories.join(", ") : order.category, order.workshop_name].filter(Boolean).join(" · ")}</p>
              {parent ? <p className="mt-2 text-xs text-muted-foreground">Filha da O.S. pai <span className="font-mono">{parent.code}</span></p> : null}
              <div className="mt-3 flex items-center justify-between gap-2"><Link to="/veiculos/$id" params={{ id: order.vehicle_id }} className="font-mono text-sm font-medium hover:underline">{order.vehicle_plate}</Link>{!closed ? <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Clock3 className="size-3.5" aria-hidden="true" />{formatHours(hours)}</span> : null}</div><p className="mt-1 text-xs text-muted-foreground">{order.unit_name}{order.odometer_km > 0 ? ` · ${new Intl.NumberFormat("pt-BR").format(order.odometer_km)} km` : ""}</p>
              {nc ? <Link to="/checklists/$id" params={{ id: nc.checklist_id }} className="mt-2 inline-block text-xs hover:underline">Não conformidade: {humanizeCode(nc.item_code)}</Link> : null}
              <dl className="mt-3 space-y-1 text-xs">
                <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Criticidade</dt><dd>{criticalityLabel(order.criticality)}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Responsável</dt><dd className="text-right">{order.responsible_name || "Não definido"}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Executor</dt><dd className="text-right">{order.executor_name || "Não definido"}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Apontamentos</dt><dd>{appointmentCountLabel(order.appointments_open, order.appointments_total)}</dd></div>
                {order.estimated_cost > 0 ? <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Previsto</dt><dd className="font-mono">{formatCurrency(order.estimated_cost)}</dd></div> : null}
                {order.actual_cost > 0 ? <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Realizado</dt><dd className="font-mono">{formatCurrency(order.actual_cost)}</dd></div> : null}
              </dl>
              <div className="mt-3 flex flex-wrap gap-2"><Button size="xs" variant="outline" onClick={() => detail.open(order.id)}>Detalhar O.S</Button><Button size="xs" variant="outline" onClick={() => setChatOrderId(order.id)}><MessageSquare aria-hidden="true" />Conversa ({order.chat_messages.length})</Button>{!closed ? <Button size="xs" variant="outline" onClick={() => detail.open(order.id)}><ExternalLink aria-hidden="true" />Link da oficina</Button> : null}{canOperate && !order.parent_id && !closed ? <Button size="xs" variant="ghost" onClick={() => setCreateFor({ parent: order })}><GitBranch aria-hidden="true" />Criar O.S. filha</Button> : null}</div>
              {canOperate && targetStep ? <AdvanceButton order={order} label={`Avançar para ${STEP_LABELS[targetStep]}`} pending={advanceOrder.isPending} onAdvance={() => advanceOrder.mutate({ id: order.id, step: targetStep })} /> : null}
              {canOperate && order.step === "completed" && nc ? <Button size="sm" variant="outline" className="mt-3 w-full" disabled={release.isPending} onClick={() => setPendingConfirm({ type: "release", order })}><LockOpen aria-hidden="true" />Resolver e liberar ativo</Button> : null}
            </article>;
          })}</div>}</section>;
        })}</div>}
      </CardContent>
    </Card>

    <Card className="mt-6"><CardHeader><CardTitle className="flex items-center gap-2"><MapPin className="size-5" aria-hidden="true" />Oficinas credenciadas</CardTitle><CardDescription>Serviços que atendem e boxes ocupados de cada oficina aprovada. A nota é a média das avaliações das O.S. finalizadas; sem avaliação, não aparece nota.</CardDescription></CardHeader><CardContent>{centers.length === 0 ? <EmptyState title="Nenhuma oficina credenciada" description={canOperate ? "Cadastre a primeira oficina em “Nova oficina” para poder abrir O.S." : "Nenhuma oficina foi cadastrada ainda."} /> : <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-5">{centers.map((center) => {
      const occupation = center.capacity_boxes > 0 ? Math.min(100, (center.active_orders / center.capacity_boxes) * 100) : 0;
      const distance = centerDistanceLabel(center, formatDecimal);
      return <article key={center.id} className="rounded-lg border p-4"><div className="flex items-start justify-between gap-2"><Wrench className="size-5 text-muted-foreground" aria-hidden="true" />{center.homologated ? <Badge variant="secondary">Aprovada</Badge> : <Badge variant="destructive">Não aprovada</Badge>}</div><h3 className="mt-3 font-semibold">{center.name}</h3>{center.cnpj ? <p className="mt-1 text-xs text-muted-foreground">CNPJ {center.cnpj}</p> : null}<div className="mt-4 rounded-md border p-3"><p className="flex items-center gap-2 text-sm"><MapPin className="size-4 text-muted-foreground" aria-hidden="true" />{[center.city && center.state ? `${center.city}/${center.state}` : center.city || center.state, distance].filter(Boolean).join(" · ") || "Local não informado"}</p>{centerHasRating(center) ? <div className="mt-3"><RatingStars rating={center.rating} /></div> : null}</div><div className="mt-3 flex flex-wrap gap-1.5">{center.segments.map((segment) => <Badge key={segment} variant="outline">{segment}</Badge>)}</div><div className="mt-4"><div className="mb-2 flex justify-between gap-2 text-xs"><span className="text-muted-foreground">Boxes ocupados</span><span className="font-mono tabular-nums">{center.active_orders}/{center.capacity_boxes}</span></div><Progress value={occupation} aria-label={`${center.name}: ${center.active_orders} de ${center.capacity_boxes} boxes ocupados`} /></div>{center.phone ? <p className="mt-3 text-xs text-muted-foreground">{center.phone}</p> : null}</article>;
    })}</div>}</CardContent></Card>

    {release.error ? <Alert variant="destructive" className="mt-4"><AlertTitle>Não foi possível liberar o ativo</AlertTitle><AlertDescription>{friendlyError(release.error)}</AlertDescription></Alert> : null}

    <NewOrderDialog open={createFor !== null} onOpenChange={(open) => { if (!open) setCreateFor(null); }} parent={createFor?.parent} vehicles={vehicles} centers={centers} ncs={ncs} onOpenOrder={detail.open} />
    <OsDetailDialog osId={detail.osId} onClose={detail.close} onOpenOrder={detail.open} />

    <Dialog open={Boolean(chatOrder)} onOpenChange={(open) => { if (!open) setChatOrderId(undefined); }}><DialogContent><DialogHeader><DialogTitle>Conversa da O.S.</DialogTitle><DialogDescription>{chatOrder?.code} · Mensagens trocadas com a oficina e a equipe interna.</DialogDescription></DialogHeader>{chatOrder?.chat_messages.length ? <ol className="max-h-96 space-y-4 overflow-y-auto">{chatOrder.chat_messages.map((message) => <li key={message.id} className="rounded-lg border p-3"><div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">{message.sender}</strong><Badge variant="outline">{message.role}</Badge></div><p className="mt-2 text-sm">{message.text}</p><time className="mt-2 block text-xs text-muted-foreground" dateTime={message.created_at}>{formatDateTime(message.created_at)}</time></li>)}</ol> : <EmptyState icon={MessageSquare} title="Nenhuma mensagem" description="Esta O.S. ainda não tem mensagens." />}</DialogContent></Dialog>

    <Dialog open={centerDialogOpen} onOpenChange={(open) => { setCenterDialogOpen(open); if (!open) resetCenterForm(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Nova oficina</DialogTitle>
          <DialogDescription>Cadastre uma oficina para ela receber Ordens de Serviço (O.S.).</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Label htmlFor="center-name">Nome (obrigatório)</Label>
            <Input id="center-name" value={centerName} onChange={(event) => setCenterName(event.target.value)} placeholder="Ex: Oficina Mecânica Central" className="mt-2" />
          </div>
          <div>
            <Label htmlFor="center-cnpj">CNPJ</Label>
            <Input id="center-cnpj" value={centerCnpj} onChange={(event) => setCenterCnpj(event.target.value)} placeholder="00.000.000/0000-00" className="mt-2" />
          </div>
          <div>
            <Label htmlFor="center-phone">Telefone</Label>
            <Input id="center-phone" value={centerPhone} onChange={(event) => setCenterPhone(event.target.value)} placeholder="(11) 99999-9999" className="mt-2" />
          </div>
          <div>
            <Label htmlFor="center-city">Cidade</Label>
            <Input id="center-city" value={centerCity} onChange={(event) => setCenterCity(event.target.value)} placeholder="Ex: São Paulo" className="mt-2" />
          </div>
          <div>
            <Label htmlFor="center-state">UF</Label>
            <Select value={centerState || NO_UF} onValueChange={(value) => setCenterState(value === NO_UF ? "" : value)}>
              <SelectTrigger id="center-state" className="mt-2">
                <SelectValue placeholder="Não informado" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_UF}>Não informado</SelectItem>
                {BR_STATES.map((uf) => <SelectItem key={uf} value={uf}>{uf}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="center-segments">Serviços que atende (separe por vírgula)</Label>
            <Input id="center-segments" value={centerSegments} onChange={(event) => setCenterSegments(event.target.value)} placeholder="Ex: Freios, Suspensão, Motor" className="mt-2" />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="center-whatsapp">WhatsApp</Label>
            <Input id="center-whatsapp" inputMode="tel" value={centerWhatsapp} onChange={(event) => setCenterWhatsapp(event.target.value)} placeholder="+55 (19) 99999-0000" className="mt-2" />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="center-email-0">Emails de contato</Label>
            <ul className="mt-2 space-y-2">{centerEmails.map((email, index) => <li key={index} className="flex items-center gap-2">
              <Input id={`center-email-${index}`} type="email" inputMode="email" aria-label={`E-mail de contato ${index + 1}`} value={email} onChange={(event) => setCenterEmails((current) => current.map((value, i) => i === index ? event.target.value : value))} placeholder="contato@oficina.com.br" />
              {centerEmails.length > 1 ? <Button type="button" size="icon" variant="ghost" aria-label={`Tirar o e-mail ${index + 1}`} onClick={() => setCenterEmails((current) => current.filter((_, i) => i !== index))}><X aria-hidden="true" /></Button> : null}
            </li>)}</ul>
            <Button type="button" size="sm" variant="outline" className="mt-2" disabled={centerEmails.length >= MAX_CONTACT_EMAILS} onClick={() => setCenterEmails((current) => [...current, ""])}><Plus aria-hidden="true" />Adicionar email</Button>
            <p className="mt-1 text-xs text-muted-foreground">Os e-mails e o WhatsApp são usados para enviar o link da O.S. à oficina.</p>
          </div>
          <div>
            <Label htmlFor="center-boxes">Boxes</Label>
            <Input id="center-boxes" type="number" min={1} value={centerBoxes} onChange={(event) => setCenterBoxes(Number.isFinite(event.target.valueAsNumber) ? Math.max(1, Math.trunc(event.target.valueAsNumber)) : 1)} className="mt-2" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => { setCenterDialogOpen(false); resetCenterForm(); }}>Cancelar</Button>
          <Button disabled={!centerName.trim() || createCenter.isPending} onClick={submitCenter}>
            <CheckCircle2 aria-hidden="true" />{createCenter.isPending ? "Salvando..." : "Salvar oficina"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    {pendingConfirm?.type === "release" ? <ConfirmDialog open onOpenChange={(open) => { if (!open) setPendingConfirm(null); }} title={`Resolver a não conformidade e liberar ${pendingConfirm.order.vehicle_plate}?`} description={`A não conformidade ligada à ${pendingConfirm.order.code} será marcada como resolvida e o ativo volta a poder rodar.`} confirmLabel="Resolver e liberar" tone="default" pending={release.isPending} onConfirm={() => release.mutate(pendingConfirm.order, { onSettled: () => setPendingConfirm(null) })} /> : null}
  </div>;
}
