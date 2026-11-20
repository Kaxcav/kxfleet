/** Detalhe da O.S.: cabeçalho, edição, apontamentos por situação, histórico, cancelamento e folha para imprimir. */
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Archive, ArchiveRestore, Printer, Save, XCircle } from "lucide-react";
import {
  Alert, AlertDescription, AlertTitle, Badge, Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogHeader,
  DialogTitle, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton, StatusBadge,
} from "ui";
import { api } from "../../../lib/api";
import {
  opsApi, type AppointmentStatus, type Complexity, type Criticality, type ServiceOrderAppointment, type ServiceOrderDetail,
  type ServiceOrderItem, type ServiceOrderPatch,
} from "../../../lib/ops-api";
import { setupApi } from "../../../lib/ops/setup-api";
import { unwrap, useBusinessContext } from "../../shared/api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { notify } from "../../shared/notify";
import { ErrorState, formatDate, formatDateTime } from "../../shared/states";
import { useActiveTenantName, useActiveUsers, useInvalidateOrders, useOsAccess, useOsCategories, useOsLevels } from "./os-data";
import {
  APPOINTMENT_ACTIVE_STATUSES, APPOINTMENT_BADGE_LABELS, appointmentDates, buildNcOriginSummary, COMPLEXITY_LABELS, COMPLEXITY_OPTIONS,
  auctionPanel, categoryErrorText, criticalityLabel, CRITICALITY_OPTIONS, formatElapsed, groupAppointments, historyKindLabel, historyValueLabel, KIND_LABELS, LINK_QUESTION,
  NC_EMPTY_DRIVER_REPORT, ncDisplayLabel, newAppointmentLabel, NO_COMPLEXITY_LABEL, NO_CRITICALITY_LABEL, orderDetailMetrics, orderIsClosed,
  orderMarks, ORIGIN_LABELS, osErrorMessage, SOS_HELP, STEP_LABELS, validateAppointmentDraft,
} from "./os-logic";
import { buildPrintSheet, renderPrintHtml } from "./os-print";
import { appointmentStatusStyle } from "./os-status-colors";
import { WorkshopSection } from "./os-workshop-section";
import { levelDisplay, workshopHistoryValue } from "./os-workshop-logic";

const NONE = "none";
const textareaClass = "border-input placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 flex w-full rounded-md border bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50";

function HeaderCell({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt className="text-xs font-semibold tracking-wide text-muted-foreground">{label}</dt><dd className="mt-1 text-sm">{children}</dd></div>;
}

function StatusPill({ status }: { status: AppointmentStatus }) {
  return <span className="inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium" style={appointmentStatusStyle(status)}>{APPOINTMENT_BADGE_LABELS[status]}</span>;
}

export interface OsDetailDialogProps { osId: string | undefined; onClose(): void; onOpenOrder(id: string): void }

export function OsDetailDialog({ osId, onClose, onOpenOrder }: OsDetailDialogProps) {
  const { tenantId } = useBusinessContext();
  const query = useQuery({
    queryKey: ["os-detail", tenantId, osId],
    enabled: Boolean(osId),
    queryFn: () => opsApi.getServiceOrder(osId ?? ""),
  });
  return <Dialog open={Boolean(osId)} onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-5xl">
      <DialogHeader>
        <DialogTitle>{query.data ? `O.S. ${query.data.order.code}` : "Detalhar O.S"}</DialogTitle>
        <DialogDescription>{query.data ? query.data.order.title : "Dados, apontamentos e histórico da ordem de serviço."}</DialogDescription>
      </DialogHeader>
      {query.isPending ? <div className="space-y-3" role="status" aria-label="Carregando a O.S."><Skeleton className="h-20 w-full" /><Skeleton className="h-40 w-full" /></div> : null}
      {query.error ? <ErrorState title="Não foi possível abrir a O.S." error={query.error} onRetry={() => void query.refetch()} /> : null}
      {query.data ? <OsDetailBody key={query.data.order.id} detail={query.data} onOpenOrder={onOpenOrder} /> : null}
    </DialogContent>
  </Dialog>;
}

function OsDetailBody({ detail, onOpenOrder }: { detail: ServiceOrderDetail; onOpenOrder(id: string): void }) {
  const { order, appointments, checklist, children, open_order: openOrder, history } = detail;
  const { canOperate } = useOsAccess();
  const invalidate = useInvalidateOrders();
  const tenantName = useActiveTenantName();
  const [cancelOpen, setCancelOpen] = useState(false);
  const cancelled = order.step === "cancelled";
  const closed = orderIsClosed(order);
  const canEdit = canOperate && !cancelled;
  const canEditAppointments = canOperate && !closed;
  const now = new Date();

  const patch = useMutation({
    mutationFn: (changes: ServiceOrderPatch) => opsApi.updateServiceOrder(order.id, changes),
    onSuccess: () => { notify.success(`Dados da O.S. ${order.code} atualizados.`); invalidate(); },
    onError: (error) => notify.errorText(osErrorMessage(error, "Não foi possível atualizar a O.S.")),
  });
  const cancel = useMutation({
    mutationFn: (reason: string) => opsApi.cancelServiceOrder(order.id, reason),
    onSuccess: () => { setCancelOpen(false); notify.success(`O.S. ${order.code} cancelada.`); invalidate(); },
    onError: (error) => notify.errorText(osErrorMessage(error, "Não foi possível cancelar a O.S.")),
  });
  const decide = useMutation({
    mutationFn: (action: "link" | "keep") => opsApi.decideServiceOrderLink(order.id, action),
    onSuccess: (_item, action) => {
      invalidate();
      if (action === "link" && openOrder) {
        notify.success(`Apontamentos vinculados à O.S. ${openOrder.code}.`);
        onOpenOrder(openOrder.id);
      } else {
        notify.success(`A O.S. ${order.code} foi mantida como nova O.S.`);
      }
    },
    onError: (error) => notify.errorText(osErrorMessage(error, "Não foi possível registrar a escolha.")),
  });

  const print = async () => {
    let model: string | undefined;
    try {
      const vehicle = await unwrap(api.GET("/vehicles/{id}", { params: { path: { id: order.vehicle_id } } }));
      model = [vehicle.brand, vehicle.model].filter(Boolean).join(" ") || undefined;
    } catch {
      model = undefined; // sem o modelo a folha sai com o campo em branco
    }
    const sheet = buildPrintSheet(order, appointments, { client: tenantName, model, formatDate });
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      notify.errorText("O navegador bloqueou a janela de impressão. Libere pop-ups para este site e tente de novo.");
      return;
    }
    printWindow.document.open();
    printWindow.document.write(renderPrintHtml(sheet));
    printWindow.document.close();
    printWindow.focus();
    printWindow.print();
  };

  return <div className="space-y-6">
    <OrderHeader order={order} />

    {cancelled ? <Alert variant="destructive"><AlertTitle>Ordem de Serviço Cancelada</AlertTitle><AlertDescription>{order.cancel_reason ? `Motivo: ${order.cancel_reason}. ` : ""}{order.cancelled_at ? `Cancelada em ${formatDateTime(order.cancelled_at)}.` : ""}{order.merged_into_id ? " Os apontamentos foram vinculados a outra O.S." : ""}</AlertDescription></Alert> : null}

    {openOrder ? <section aria-label="Vínculo pendente" className="rounded-lg border border-status-warn p-4">
      <h3 className="text-sm font-semibold">{LINK_QUESTION}</h3>
      <div className="mt-3 overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="text-xs text-muted-foreground"><th className="pr-4 font-medium">O.S #</th><th className="pr-4 font-medium">Tipo</th><th className="pr-4 font-medium">Categorias</th><th className="pr-4 font-medium">Aberta em</th><th className="pr-4 font-medium">Tempo decorrido</th><th className="font-medium">Apontamentos</th></tr></thead><tbody><tr><td className="pr-4 font-mono">{openOrder.code}</td><td className="pr-4">{KIND_LABELS[openOrder.kind]}</td><td className="pr-4">{openOrder.categories.length > 0 ? openOrder.categories.join(", ") : openOrder.category}</td><td className="pr-4">{formatDateTime(openOrder.started_at)}</td><td className="pr-4">{formatElapsed(openOrder.started_at, now)}</td><td>{openOrder.appointments_total}</td></tr></tbody></table></div>
      {canOperate ? <div className="mt-4 flex flex-wrap gap-2"><Button disabled={decide.isPending} onClick={() => decide.mutate("link")}>Vincular a O.S existente</Button><Button variant="outline" disabled={decide.isPending} onClick={() => decide.mutate("keep")}>Criar nova O.S</Button></div> : <p className="mt-3 text-xs text-muted-foreground">Um gestor ou administrador precisa escolher o que fazer com esta O.S.</p>}
    </section> : null}

    {!closed ? <AuctionSection order={order} /> : null}

    {canEdit ? <EditSection order={order} pending={patch.isPending} onPatch={(changes) => patch.mutate(changes)} /> : null}

    <section aria-label="Apontamentos">
      <h3 className="text-sm font-semibold tracking-wide">APONTAMENTOS</h3>
      <AppointmentGroups appointments={appointments} editable={canEditAppointments} />
      {canEditAppointments ? <NewAppointment order={order} /> : null}
    </section>

    <WorkshopSection order={order} />

    {order.nc_id ? <SourceNcSection ncId={order.nc_id} /> : null}

    {checklist ? <section aria-label="Checklist que gerou a O.S.">
      <h3 className="text-sm font-semibold tracking-wide">CHECKLIST QUE GEROU A O.S.</h3>
      <p className="mt-2 text-sm">{checklist.template_name}{checklist.completed_at ? ` · ${formatDateTime(checklist.completed_at)}` : ""}</p>
      <Button variant="link" className="px-0" asChild><Link to="/checklists/$id" params={{ id: checklist.id }}>Ver as respostas do checklist</Link></Button>
    </section> : null}

    <NotesSection key={order.note ?? ""} order={order} editable={canEdit} pending={patch.isPending} onSave={(note) => patch.mutate({ note: note.trim() === "" ? null : note.trim() })} />

    {children.length > 0 ? <section aria-label="O.S. filhas"><h3 className="text-sm font-semibold tracking-wide">O.S. FILHAS</h3><ul className="mt-2 flex flex-wrap gap-2">{children.map((child) => <li key={child.id}><Button size="sm" variant="outline" onClick={() => onOpenOrder(child.id)}><span className="font-mono">{child.code}</span><span className="ml-2 text-muted-foreground">{child.category}</span></Button></li>)}</ul></section> : null}

    <section aria-label="Histórico da O.S.">
      <h3 className="text-sm font-semibold tracking-wide">TEMPO EM CADA ETAPA E HISTÓRICO</h3>
      {history.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Sem histórico de etapas.</p> : <ol className="mt-2 space-y-2">{history.map((entry) => {
        const from = workshopHistoryValue(entry.kind, entry.from) ?? historyValueLabel(entry.from);
        const to = workshopHistoryValue(entry.kind, entry.to) ?? historyValueLabel(entry.to);
        return <li key={entry.id} className="rounded-md border p-2 text-sm"><div className="flex flex-wrap items-center justify-between gap-2"><strong>{historyKindLabel(entry.kind)}</strong><time className="text-xs text-muted-foreground" dateTime={entry.created_at}>{formatDateTime(entry.created_at)}</time></div>{from || to ? <p className="mt-1 text-xs text-muted-foreground">{from ? `${from} → ` : ""}{to ?? ""}</p> : null}{entry.detail ? <p className="mt-1 text-xs">{entry.detail}</p> : null}{entry.actor_name ? <p className="mt-1 text-xs text-muted-foreground">Por {entry.actor_name}</p> : null}</li>;
      })}</ol>}
    </section>

    <div className="flex flex-wrap gap-2 border-t pt-4">
      <Button variant="outline" onClick={() => void print()}><Printer aria-hidden="true" />Imprimir O.S. para preenchimento</Button>
      {canOperate && !closed ? <Button variant="destructive" onClick={() => setCancelOpen(true)}><XCircle aria-hidden="true" />Cancelar O.S.</Button> : null}
    </div>

    <ConfirmDialog open={cancelOpen} onOpenChange={setCancelOpen} variant="reason" title={`Cancelar a O.S. ${order.code}?`} description="A O.S. sai do andamento e não pode mais mudar de etapa. O motivo fica registrado no histórico." reasonLabel="Motivo do cancelamento *" confirmLabel="Cancelar O.S." pending={cancel.isPending} onConfirm={(reason) => cancel.mutate(reason)} />
  </div>;
}

/** Leilão da O.S. (regra da categoria): enquanto ninguém aceitou, quem é candidato vê o botão Aceitar e vira o executor. */
function AuctionSection({ order }: { order: ServiceOrderItem }) {
  const { tenantId } = useBusinessContext();
  const queryClient = useQueryClient();
  const invalidate = useInvalidateOrders();
  const auction = useQuery({
    queryKey: ["os-auction", tenantId, order.id],
    queryFn: () => setupApi.auction(order.id),
    retry: false, // sem acesso ao leilão (perfil sem permissão) a seção simplesmente não aparece
  });
  const accept = useMutation({
    mutationFn: () => setupApi.acceptAuction(order.id),
    onSuccess: () => { notify.success(`Você aceitou a O.S. ${order.code} e agora é o executor.`); void queryClient.invalidateQueries({ queryKey: ["os-auction"] }); invalidate(); },
    onError: (error) => { notify.errorText(osErrorMessage(error, "Não foi possível aceitar a O.S.")); void queryClient.invalidateQueries({ queryKey: ["os-auction"] }); invalidate(); },
  });
  const panel = auctionPanel(auction.data);
  if (!panel.visible) return null;
  return <section aria-label="Leilão da O.S." className="rounded-lg border border-status-warn p-4">
    <h3 className="text-sm font-semibold tracking-wide">LEILÃO DA O.S.</h3>
    <p className="mt-2 text-sm">Esta O.S. está aberta para aceite: a primeira pessoa que aceitar vira o executor.{panel.candidateNames ? ` Podem aceitar: ${panel.candidateNames}.` : ""}</p>
    {panel.canAccept
      ? <Button className="mt-3" disabled={accept.isPending} onClick={() => accept.mutate()}>{accept.isPending ? "Aceitando..." : "Aceitar"}</Button>
      : <p className="mt-3 text-xs text-muted-foreground">Só quem está na lista acima pode aceitar.</p>}
  </section>;
}

function LevelText({ label, color }: { label: string; color?: string }) {
  return <span className="inline-flex items-center gap-1.5">{color ? <span className="inline-block size-2.5 rounded-full border" style={{ backgroundColor: color }} aria-hidden="true" /> : null}{label}</span>;
}

function OrderHeader({ order }: { order: ServiceOrderItem }) {
  const marks = orderMarks(order);
  const metrics = orderDetailMetrics(order);
  const levels = useOsLevels().data;
  const criticality = levelDisplay(levels?.criticalities, order.criticality, criticalityLabel(order.criticality));
  const complexity = levelDisplay(levels?.complexities, order.complexity, order.complexity ? COMPLEXITY_LABELS[order.complexity] : NO_COMPLEXITY_LABEL);
  return <dl className="grid grid-cols-2 gap-4 rounded-lg border bg-muted/20 p-4 md:grid-cols-3 xl:grid-cols-5">
    <HeaderCell label="CÓDIGO"><span className="font-mono font-semibold">{order.code}</span></HeaderCell>
    <HeaderCell label="ATIVO"><Link to="/veiculos/$id" params={{ id: order.vehicle_id }} className="font-mono font-medium hover:underline">{order.vehicle_plate}</Link></HeaderCell>
    <HeaderCell label="TIPO">{KIND_LABELS[order.kind]} · {ORIGIN_LABELS[order.origin]}</HeaderCell>
    <HeaderCell label="CRITICIDADE"><LevelText {...criticality} /></HeaderCell>
    <HeaderCell label="COMPLEXIDADE"><LevelText {...complexity} /></HeaderCell>
    <HeaderCell label="STATUS"><span className="flex flex-wrap items-center gap-1"><Badge variant="secondary">{STEP_LABELS[order.step]}</Badge>{marks.map((mark) => <Badge key={mark.key} variant={mark.key === "app" ? "outline" : "destructive"} title={mark.title}>{mark.label}</Badge>)}</span></HeaderCell>
    <HeaderCell label="ABERTA EM"><time dateTime={order.started_at}>{formatDateTime(order.started_at)}</time></HeaderCell>
    <HeaderCell label="RESPONSÁVEIS"><span className="block">Responsável: {order.responsible_name || "Não definido"}</span><span className="block">Executor: {order.executor_name || "Não definido"}</span></HeaderCell>
    <HeaderCell label="CATEGORIAS">{order.categories.length > 0 ? <span className="flex flex-wrap gap-1">{order.categories.map((category) => <Badge key={category} variant="outline">{category}</Badge>)}</span> : "Sem categoria"}</HeaderCell>
    {metrics.map((metric) => <HeaderCell key={metric.key} label={metric.label}><span className="font-mono tabular-nums">{metric.value}</span></HeaderCell>)}
  </dl>;
}

function PersonSelect({ id, label, value, currentName, people, onChange, disabled }: {
  id: string; label: string; value: string | undefined; currentName: string | undefined;
  people: { id: string; name: string }[]; onChange(value: string | null): void; disabled: boolean;
}) {
  const known = people.some((person) => person.id === value);
  return <div><Label htmlFor={id}>{label}</Label>
    <Select value={value ?? NONE} disabled={disabled} onValueChange={(next) => onChange(next === NONE ? null : next)}>
      <SelectTrigger id={id} className="mt-2 w-full"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>Não definido</SelectItem>
        {value && !known ? <SelectItem value={value}>{currentName || "Usuário atual"}</SelectItem> : null}
        {people.map((person) => <SelectItem key={person.id} value={person.id}>{person.name}</SelectItem>)}
      </SelectContent>
    </Select></div>;
}

function EditSection({ order, pending, onPatch }: { order: ServiceOrderItem; pending: boolean; onPatch(changes: ServiceOrderPatch): void }) {
  const users = useActiveUsers();
  const people = users.data ?? [];
  const levels = useOsLevels().data;
  const criticalityOptions = CRITICALITY_OPTIONS.map((option) => ({ value: option.value, label: levelDisplay(levels?.criticalities, option.value, option.label).label }));
  const complexityOptions = COMPLEXITY_OPTIONS.map((option) => ({ value: option.value, label: levelDisplay(levels?.complexities, option.value, option.label).label }));
  return <section aria-label="Classificação e responsáveis" className="rounded-lg border p-4">
    <h3 className="text-sm font-semibold tracking-wide">CLASSIFICAÇÃO E RESPONSÁVEIS</h3>
    <div className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <div><Label htmlFor="os-criticality">Criticidade</Label>
        <Select value={order.criticality ?? NONE} disabled={pending} onValueChange={(value) => onPatch({ criticality: value === NONE ? null : value as Criticality })}>
          <SelectTrigger id="os-criticality" className="mt-2 w-full"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={NONE}>{NO_CRITICALITY_LABEL}</SelectItem>{criticalityOptions.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
        </Select></div>
      <div><Label htmlFor="os-complexity">Complexidade</Label>
        <Select value={order.complexity ?? NONE} disabled={pending} onValueChange={(value) => onPatch({ complexity: value === NONE ? null : value as Complexity })}>
          <SelectTrigger id="os-complexity" className="mt-2 w-full"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={NONE}>{NO_COMPLEXITY_LABEL}</SelectItem>{complexityOptions.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
        </Select></div>
      <PersonSelect id="os-responsible" label="Responsável" value={order.responsible_id} currentName={order.responsible_name} people={people} disabled={pending || users.isPending} onChange={(value) => onPatch({ responsible_id: value })} />
      <PersonSelect id="os-executor" label="Executor" value={order.executor_id} currentName={order.executor_name} people={people} disabled={pending || users.isPending} onChange={(value) => onPatch({ executor_id: value })} />
    </div>
    {users.error ? <p className="mt-2 text-xs text-status-fail" role="alert">Não foi possível carregar a lista de pessoas. {osErrorMessage(users.error, "")} <Button variant="link" size="xs" onClick={() => void users.refetch()}>Tentar novamente</Button></p> : null}
    <div className="mt-4 flex items-start gap-2">
      <Checkbox id="os-sos" checked={order.sos} disabled={pending} onCheckedChange={(checked) => onPatch({ sos: checked === true })} aria-describedby="os-sos-help" />
      <div><Label htmlFor="os-sos">Marcar como SOS</Label><p id="os-sos-help" className="text-xs text-muted-foreground">{SOS_HELP}</p></div>
    </div>
  </section>;
}

function AppointmentGroups({ appointments, editable }: { appointments: ServiceOrderAppointment[]; editable: boolean }) {
  const groups = groupAppointments(appointments);
  if (appointments.length === 0) return <p className="mt-2 text-sm text-muted-foreground">Esta O.S. ainda não tem apontamentos.</p>;
  return <div className="mt-3 space-y-4">{groups.map((group) => <div key={group.id}>
    <h4 className="text-sm font-medium">{group.label} <span className="font-mono text-muted-foreground">({group.count})</span></h4>
    {group.items.length === 0 ? <p className="mt-1 text-xs text-muted-foreground">Nenhum apontamento.</p> : <ul className="mt-2 space-y-3">{group.items.map((item) => <AppointmentRow key={item.id} item={item} editable={editable} />)}</ul>}
  </div>)}</div>;
}

function AppointmentRow({ item, editable }: { item: ServiceOrderAppointment; editable: boolean }) {
  const invalidate = useInvalidateOrders();
  const [resolution, setResolution] = useState(item.resolution ?? "");
  const archived = item.status === "archived";
  const update = useMutation({
    mutationFn: (changes: Parameters<typeof opsApi.updateAppointment>[1]) => opsApi.updateAppointment(item.id, changes),
    onSuccess: () => { notify.success(`Apontamento “${item.name}” atualizado.`); invalidate(); },
    onError: (error) => notify.errorText(osErrorMessage(error, "Não foi possível atualizar o apontamento.")),
  });
  const resolutionChanged = resolution.trim() !== (item.resolution ?? "").trim();
  return <li className="rounded-lg border p-3">
    <div className="flex flex-wrap items-center gap-2">
      <strong className="text-sm">{item.name}</strong>
      <StatusPill status={item.status} />
      {item.critical ? <Badge variant="destructive">Apontamento crítico</Badge> : null}
      {item.complementary ? <Badge variant="outline">Complementar</Badge> : null}
      <Badge variant="secondary">{item.category}</Badge>
    </div>
    {item.description ? <p className="mt-2 text-sm text-muted-foreground">{item.description}</p> : null}
    <p className="mt-2 text-xs text-muted-foreground">{appointmentDates(item).map((date) => <span key={date.label} className="mr-3">{date.label} <time dateTime={date.iso}>{formatDateTime(date.iso)}</time></span>)}</p>
    {editable ? <div className="mt-3 grid gap-3 md:grid-cols-[14rem_1fr]">
      {archived ? <div><Button size="sm" variant="outline" disabled={update.isPending} onClick={() => update.mutate({ status: item.previous_status ?? "unresolved" })}><ArchiveRestore aria-hidden="true" />Desarquivar</Button></div> : <div>
        <Label htmlFor={`ap-status-${item.id}`}>Mudar situação</Label>
        <Select value={item.status} disabled={update.isPending} onValueChange={(status) => { if (status !== item.status) update.mutate({ status: status as AppointmentStatus }); }}>
          <SelectTrigger id={`ap-status-${item.id}`} className="mt-2 w-full"><SelectValue /></SelectTrigger>
          <SelectContent>{APPOINTMENT_ACTIVE_STATUSES.map((status) => <SelectItem key={status} value={status}>{APPOINTMENT_BADGE_LABELS[status]}</SelectItem>)}</SelectContent>
        </Select>
        <Button size="sm" variant="ghost" className="mt-2" disabled={update.isPending} onClick={() => update.mutate({ status: "archived" })}><Archive aria-hidden="true" />Arquivar apontamento</Button>
      </div>}
      {!archived ? <div>
        <Label htmlFor={`ap-res-${item.id}`}>Resolução</Label>
        <textarea id={`ap-res-${item.id}`} rows={2} className={`${textareaClass} mt-2`} value={resolution} onChange={(event) => setResolution(event.target.value)} disabled={update.isPending} />
        <Button size="sm" variant="outline" className="mt-2" disabled={update.isPending || !resolutionChanged} onClick={() => update.mutate({ resolution: resolution.trim() })}><Save aria-hidden="true" />Salvar resolução</Button>
      </div> : null}
    </div> : item.resolution ? <p className="mt-2 text-sm"><strong>Resolução:</strong> {item.resolution}</p> : null}
  </li>;
}

function NewAppointment({ order }: { order: ServiceOrderItem }) {
  const invalidate = useInvalidateOrders();
  const categories = useOsCategories();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("");
  const [critical, setCritical] = useState(false);
  const [categoryError, setCategoryError] = useState<string | undefined>();
  const add = useMutation({
    mutationFn: () => opsApi.addServiceOrderAppointment(order.id, { name: name.trim(), description: description.trim() || undefined, category, critical }),
    onSuccess: () => {
      setCategoryError(undefined);
      notify.success(`Apontamento “${name.trim()}” adicionado à O.S. ${order.code}.`);
      setName(""); setDescription(""); setCategory(""); setCritical(false);
      invalidate();
    },
    // "Categoria inválida..." aparece junto do campo; os outros erros seguem no aviso geral.
    onError: (error) => {
      const text = categoryErrorText(error);
      setCategoryError(text);
      if (!text) notify.errorText(osErrorMessage(error, "Não foi possível adicionar o apontamento."));
    },
  });
  const submit = () => {
    const problem = validateAppointmentDraft({ name, category });
    if (problem) { notify.errorText(problem); return; }
    add.mutate();
  };
  const options = categories.data ?? [];
  const draftProblem = validateAppointmentDraft({ name, category });
  return <form className="mt-5 rounded-lg border p-4" onSubmit={(event) => { event.preventDefault(); submit(); }}>
    <h4 className="text-sm font-semibold">Novo apontamento</h4>
    <div className="mt-3 grid gap-4 sm:grid-cols-2">
      <div><Label htmlFor="ap-new-name">Nome do Apontamento *</Label><Input id="ap-new-name" className="mt-2" value={name} onChange={(event) => setName(event.target.value)} placeholder="Ex: Vazamento de óleo" /></div>
      <div><Label htmlFor="ap-new-category">Categoria *</Label>
        <Select value={category || undefined} onValueChange={(value) => { setCategory(value); setCategoryError(undefined); }} disabled={categories.isPending || options.length === 0}>
          <SelectTrigger id="ap-new-category" className="mt-2 w-full" aria-invalid={categoryError ? true : undefined} aria-describedby={categoryError ? "ap-new-category-error" : undefined}><SelectValue placeholder={categories.isPending ? "Carregando..." : "Selecione a categoria"} /></SelectTrigger>
          <SelectContent>{options.map((option) => <SelectItem key={option.id} value={option.label}>{option.label}</SelectItem>)}</SelectContent>
        </Select>
        {categoryError ? <p id="ap-new-category-error" className="mt-1 text-xs text-status-fail" role="alert">{categoryError}</p> : null}
        {categories.error ? <p className="mt-1 text-xs text-status-fail" role="alert">Não foi possível carregar as categorias. <Button type="button" variant="link" size="xs" onClick={() => void categories.refetch()}>Tentar novamente</Button></p> : null}
        {!categories.isPending && !categories.error && options.length === 0 ? <p className="mt-1 text-xs text-muted-foreground">A empresa ainda não tem categorias de não conformidade cadastradas.</p> : null}
      </div>
      <div className="sm:col-span-2"><Label htmlFor="ap-new-description">Descrição</Label><textarea id="ap-new-description" rows={2} className={`${textareaClass} mt-2`} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Descreva o problema identificado..." /></div>
    </div>
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2"><Checkbox id="ap-new-critical" checked={critical} onCheckedChange={(checked) => setCritical(checked === true)} /><Label htmlFor="ap-new-critical">Apontamento crítico</Label></div>
      <div className="flex flex-wrap items-center gap-3">
        {draftProblem ? <span id="ap-new-reason" className="text-xs text-muted-foreground" role="status">{draftProblem}</span> : null}
        <Button type="submit" disabled={add.isPending || Boolean(draftProblem)} aria-describedby={draftProblem ? "ap-new-reason" : undefined} title={draftProblem}>{add.isPending ? "Adicionando..." : newAppointmentLabel(order)}</Button>
      </div>
    </div>
  </form>;
}

function SourceNcSection({ ncId }: { ncId: string }) {
  const { tenantId } = useBusinessContext();
  const ncQuery = useQuery({
    queryKey: ["nonconformity", tenantId, ncId],
    queryFn: () => unwrap(api.GET("/nonconformities/{id}", { params: { path: { id: ncId } } })),
    staleTime: 30_000,
  });
  const checklistId = ncQuery.data?.checklist_id;
  const checklistQuery = useQuery({
    queryKey: ["checklist", tenantId, checklistId],
    enabled: Boolean(checklistId),
    queryFn: () => unwrap(api.GET("/checklists/{id}", { params: { path: { id: checklistId ?? "" } } })),
    staleTime: 30_000,
  });
  if (ncQuery.isPending) return <Skeleton className="h-16 w-full" />;
  if (!ncQuery.data) return null;
  const nc = ncQuery.data;
  const summary = buildNcOriginSummary(nc, checklistQuery.data?.items, checklistQuery.data?.template_schema);
  return <section aria-label="Não conformidade de origem" className="rounded-lg border p-4">
    <h3 className="text-sm font-semibold tracking-wide">NÃO CONFORMIDADE DE ORIGEM</h3>
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <strong className="text-sm">{ncDisplayLabel(nc)}</strong>
      <StatusBadge status={nc.severity} />
      <StatusBadge status={nc.status} />
    </div>
    {checklistQuery.isPending ? (
      <Skeleton className="mt-2 h-5 w-48" />
    ) : summary.driverReport ? (
      <p className="mt-2 whitespace-pre-wrap text-sm"><strong>Relato do motorista:</strong> {summary.driverReport}</p>
    ) : (
      <p className="mt-2 text-xs text-muted-foreground">{NC_EMPTY_DRIVER_REPORT}</p>
    )}
    {summary.resolutionNote ? <p className="mt-2 whitespace-pre-wrap text-sm"><strong>Como foi resolvida:</strong> {summary.resolutionNote}</p> : null}
    {nc.resolved_at ? <p className="mt-1 text-xs text-muted-foreground">Atualizada em {formatDateTime(nc.resolved_at)}</p> : null}
    <Button variant="link" className="mt-1 h-auto px-0" asChild><Link to="/checklists/$id" params={{ id: nc.checklist_id }}>Abrir checklist da não conformidade</Link></Button>
  </section>;
}

function NotesSection({ order, editable, pending, onSave }: { order: ServiceOrderItem; editable: boolean; pending: boolean; onSave(note: string): void }) {
  const [note, setNote] = useState(order.note ?? "");
  const changed = note.trim() !== (order.note ?? "").trim();
  return <section aria-label="Observações">
    <h3 className="text-sm font-semibold tracking-wide">OBSERVAÇÕES</h3>
    {editable ? <>
      <Label htmlFor="os-note" className="sr-only">Observações da O.S.</Label>
      <textarea id="os-note" rows={3} className={`${textareaClass} mt-2`} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Escrever observação…" disabled={pending} />
      <Button className="mt-2" size="sm" variant="outline" disabled={pending || !changed} onClick={() => onSave(note)}><Save aria-hidden="true" />Salvar observações</Button>
    </> : <p className="mt-2 whitespace-pre-wrap text-sm">{order.note || "Sem observações."}</p>}
  </section>;
}
