/** "Nova O.S.": dados, classificação, responsáveis e apontamentos; pergunta antes de criar se o ativo já tem O.S. corretiva aberta. */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Plus, Trash2 } from "lucide-react";
import {
  Alert, AlertDescription, AlertTitle, Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
  Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "ui";
import {
  opsApi, type AppointmentInput, type Complexity, type Criticality, type ServiceCenter, type ServiceOrderCreateInput, type ServiceOrderItem,
} from "../../../lib/ops-api";
import { useBusinessContext, type Nonconformity, type Vehicle } from "../../shared/api";
import { humanizeCode } from "../../shared/labels";
import { notify } from "../../shared/notify";
import { formatDecimal } from "../module-utils";
import { invalidateOrders, useActiveUsers, useOsCategories } from "./os-data";
import {
  centerDistanceLabel, COMPLEXITY_OPTIONS, CRITICALITY_OPTIONS, findOpenCorrective, formatElapsed, KIND_OPTIONS, LINK_QUESTION,
  NO_COMPLEXITY_LABEL, NO_CRITICALITY_LABEL, osErrorMessage, SOS_HELP, validateAppointmentDraft,
} from "./os-logic";
import { notifyOrderCreated } from "./os-notify";

/** Valor do seletor para "sem oficina": a O.S. interna não precisa de oficina. */
const NO_WORKSHOP = "sem-oficina";

const NONE = "none";
const textareaClass = "border-input placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 flex w-full rounded-md border bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50";

interface AppointmentDraft { key: number; name: string; description: string; category: string; critical: boolean }
interface PendingLink { existing: ServiceOrderItem; payload: ServiceOrderCreateInput; appointments: AppointmentInput[] }

export interface NewOrderDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  /** O.S. pai, quando é uma O.S. filha. */
  parent?: ServiceOrderItem;
  vehicles: Vehicle[];
  centers: ServiceCenter[];
  ncs: Nonconformity[];
  onOpenOrder(id: string): void;
}

export function NewOrderDialog(props: NewOrderDialogProps) {
  // O formulário nasce limpo a cada abertura: o conteúdo só existe enquanto a janela está aberta.
  return <Dialog open={props.open} onOpenChange={props.onOpenChange}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">{props.open ? <NewOrderForm {...props} /> : null}</DialogContent>
  </Dialog>;
}

function NewOrderForm({ onOpenChange, parent, vehicles, centers, ncs, onOpenOrder }: NewOrderDialogProps) {
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  // Todas as O.S. da empresa, sem os filtros da tela, para escolher a O.S. pai.
  const allOrders = useQuery({ queryKey: ["servicos", tenantId, "candidatas-pai"], staleTime: 30_000, queryFn: () => opsApi.listServiceOrders({}) });
  const parentCandidates = [...(parent ? [parent] : []), ...(allOrders.data?.items ?? []).filter((order) => order.id !== parent?.id)];
  const categories = useOsCategories();
  const users = useActiveUsers();
  const people = users.data ?? [];
  const firstVehicle = vehicles.find((item) => item.id === parent?.vehicle_id) ?? vehicles[0];
  const [title, setTitle] = useState(parent ? `Serviço complementar — ${parent.category}` : "");
  const [kind, setKind] = useState<ServiceOrderItem["kind"]>(parent?.kind ?? "corrective");
  const [vehicleId, setVehicleId] = useState(firstVehicle?.id ?? "");
  const [workshopId, setWorkshopId] = useState(parent?.workshop_id ?? "");
  const [parentId, setParentId] = useState(parent?.id ?? NONE);
  const [ncId, setNcId] = useState(parent?.nc_id ?? NONE);
  const [odometer, setOdometer] = useState(parent?.odometer_km ?? firstVehicle?.odometer_km ?? 0);
  const [estimatedCost, setEstimatedCost] = useState(0);
  const [slaHours, setSlaHours] = useState("");
  const [criticality, setCriticality] = useState<Criticality | typeof NONE>(NONE);
  const [complexity, setComplexity] = useState<Complexity | typeof NONE>(NONE);
  const [responsibleId, setResponsibleId] = useState(NONE);
  const [executorId, setExecutorId] = useState(NONE);
  const [sos, setSos] = useState(false);
  const [note, setNote] = useState("");
  const [drafts, setDrafts] = useState<AppointmentDraft[]>([]);
  const [nextKey, setNextKey] = useState(1);
  const [pendingLink, setPendingLink] = useState<PendingLink | null>(null);

  const addDraft = () => { setDrafts((current) => [...current, { key: nextKey, name: "", description: "", category: "", critical: false }]); setNextKey((value) => value + 1); };
  const updateDraft = (key: number, changes: Partial<AppointmentDraft>) => setDrafts((current) => current.map((draft) => draft.key === key ? { ...draft, ...changes } : draft));
  const categoryOptions = categories.data ?? [];

  const create = useMutation({
    mutationFn: async ({ payload, resolved }: { payload: ServiceOrderCreateInput; resolved: boolean }) => {
      const created = await opsApi.createServiceOrder(payload);
      // A pessoa já respondeu à pergunta: a O.S. nova não fica com o aviso de vínculo pendente.
      let pendingCleared = true;
      if (resolved && created.pending_link_to) {
        try { await opsApi.decideServiceOrderLink(created.id, "keep"); } catch { pendingCleared = false; }
      }
      return { created, pendingCleared };
    },
    onSuccess: ({ created, pendingCleared }) => {
      invalidateOrders(queryClient);
      onOpenChange(false);
      notifyOrderCreated(`${created.code} criada para o ativo ${created.vehicle_plate}.`, () => onOpenOrder(created.id));
      if (!pendingCleared) notify.warning(`A ${created.code} foi criada, mas a escolha “Criar nova O.S” não foi registrada. Abra a O.S. para responder de novo.`);
    },
    onError: (error) => notify.errorText(osErrorMessage(error, "Não foi possível criar a O.S.")),
  });

  const link = useMutation({
    mutationFn: async ({ existing, appointments }: PendingLink) => {
      let added = 0;
      try {
        for (const input of appointments) { await opsApi.addServiceOrderAppointment(existing.id, input); added += 1; }
      } catch (error) {
        throw new Error(`${added} de ${appointments.length} apontamentos foram adicionados à ${existing.code} antes do erro. ${osErrorMessage(error, "Tente de novo.")}`);
      }
      return { existing, added };
    },
    onSuccess: ({ existing, added }) => {
      invalidateOrders(queryClient);
      onOpenChange(false);
      notifyOrderCreated(`${added === 1 ? "1 apontamento foi adicionado" : `${added} apontamentos foram adicionados`} à O.S. ${existing.code}.`, () => onOpenOrder(existing.id));
    },
    onError: (error) => { invalidateOrders(queryClient); notify.errorText(error instanceof Error ? error.message : "Não foi possível vincular os apontamentos."); },
  });

  const [checking, setChecking] = useState(false);

  const submit = async () => {
    const vehicle = vehicles.find((item) => item.id === vehicleId);
    const workshop = centers.find((center) => center.id === workshopId);
    const parentOrder = parentCandidates.find((order) => order.id === parentId);
    const nc = ncs.find((item) => item.id === ncId);
    if (!title.trim() || !vehicle) { notify.errorText("Informe o serviço e o ativo."); return; }
    for (const draft of drafts) {
      const problem = validateAppointmentDraft(draft);
      if (problem) { notify.errorText(`${problem} (apontamento ${drafts.indexOf(draft) + 1})`); return; }
    }
    const appointments: AppointmentInput[] = drafts.map((draft) => ({ name: draft.name.trim(), description: draft.description.trim() || undefined, category: draft.category, critical: draft.critical }));
    const hours = Number(slaHours);
    const payload: ServiceOrderCreateInput = {
      title: title.trim(), kind, vehicle_id: vehicle.id, vehicle_plate: vehicle.plate,
      unit_id: vehicle.unit_id ?? parentOrder?.unit_id ?? nc?.unit_id ?? "", parent_id: parentOrder?.id, nc_id: nc?.id,
      workshop_id: workshop?.id ?? "", workshop_name: workshop?.name ?? "", odometer_km: odometer, estimated_cost: estimatedCost,
      sla_hours: Number.isInteger(hours) && hours > 0 ? hours : undefined,
      criticality: criticality === NONE ? null : criticality, complexity: complexity === NONE ? null : complexity,
      responsible_id: responsibleId === NONE ? undefined : responsibleId, executor_id: executorId === NONE ? undefined : executorId,
      sos, note: note.trim() || undefined, appointments,
    };
    if (kind === "corrective" && !parentOrder) {
      setChecking(true);
      try {
        const fresh = await opsApi.listServiceOrders({ vehicle_id: vehicle.id });
        const existing = findOpenCorrective(fresh.items, vehicle.id);
        if (existing) { setPendingLink({ existing, payload, appointments }); return; }
      } catch (error) {
        notify.errorText(osErrorMessage(error, "Não foi possível conferir se o ativo já tem O.S. aberta."));
        return;
      } finally {
        setChecking(false);
      }
    }
    create.mutate({ payload, resolved: false });
  };

  const busy = create.isPending || link.isPending || checking;
  if (pendingLink) {
    const { existing } = pendingLink;
    return <>
      <DialogHeader><DialogTitle>O.S em aberto para este veículo</DialogTitle><DialogDescription>{LINK_QUESTION}</DialogDescription></DialogHeader>
      <div className="overflow-x-auto rounded-lg border p-3"><table className="w-full text-left text-sm"><thead><tr className="text-xs text-muted-foreground"><th className="pr-4 font-medium">O.S #</th><th className="pr-4 font-medium">Tipo</th><th className="pr-4 font-medium">Categorias</th><th className="pr-4 font-medium">Aberta em</th><th className="pr-4 font-medium">Tempo decorrido</th><th className="font-medium">Apontamentos</th></tr></thead><tbody><tr><td className="pr-4 font-mono">{existing.code}</td><td className="pr-4">Corretiva</td><td className="pr-4">{existing.categories.length > 0 ? existing.categories.join(", ") : existing.category}</td><td className="pr-4">{new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(existing.started_at))}</td><td className="pr-4">{formatElapsed(existing.started_at, new Date())}</td><td>{existing.appointments_total}</td></tr></tbody></table></div>
      {pendingLink.appointments.length === 0 ? <p className="text-xs text-muted-foreground">Para vincular, adicione ao menos um apontamento; sem apontamentos só dá para criar uma nova O.S.</p> : null}
      <DialogFooter>
        <Button variant="outline" disabled={busy} onClick={() => setPendingLink(null)}>Voltar</Button>
        <Button variant="outline" disabled={busy} onClick={() => create.mutate({ payload: pendingLink.payload, resolved: true })}>Criar nova O.S</Button>
        <Button disabled={busy || pendingLink.appointments.length === 0} onClick={() => link.mutate(pendingLink)}>{link.isPending ? "Vinculando..." : "Vincular a O.S existente"}</Button>
      </DialogFooter>
    </>;
  }

  return <>
    <DialogHeader><DialogTitle>{parent ? "Nova O.S. filha" : "Nova Ordem de Serviço (O.S.)"}</DialogTitle><DialogDescription>Escolha o ativo, a não conformidade e a oficina. A O.S. nasce na etapa Aberta.</DialogDescription></DialogHeader>
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2"><Label htmlFor="service-title">Serviço</Label><Input id="service-title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Descreva o serviço a executar" className="mt-2" /></div>
      <div><Label htmlFor="service-type">Tipo</Label><Select value={kind} onValueChange={(value) => setKind(value as ServiceOrderItem["kind"])}><SelectTrigger id="service-type" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent>{KIND_OPTIONS.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent></Select></div>
      <div><Label htmlFor="service-vehicle">Ativo</Label><Select value={vehicleId} onValueChange={(value) => { setVehicleId(value); setOdometer(vehicles.find((vehicle) => vehicle.id === value)?.odometer_km ?? 0); }}><SelectTrigger id="service-vehicle" className="mt-2 w-full"><SelectValue placeholder="Selecione o ativo" /></SelectTrigger><SelectContent>{vehicles.map((vehicle) => <SelectItem key={vehicle.id} value={vehicle.id}>{vehicle.plate}{vehicle.fleet_number ? ` · ${vehicle.fleet_number}` : ""}</SelectItem>)}</SelectContent></Select></div>
      <div><Label htmlFor="service-workshop">Oficina (opcional)</Label><Select value={workshopId || NO_WORKSHOP} onValueChange={(value) => setWorkshopId(value === NO_WORKSHOP ? "" : value)}><SelectTrigger id="service-workshop" className="mt-2 w-full"><SelectValue placeholder="Selecione a oficina" /></SelectTrigger><SelectContent><SelectItem value={NO_WORKSHOP}>Sem oficina (O.S. interna)</SelectItem>{centers.map((center) => { const distance = centerDistanceLabel(center, formatDecimal); return <SelectItem key={center.id} value={center.id}>{center.name}{distance ? ` · ${distance}` : ""}</SelectItem>; })}</SelectContent></Select></div>
      <div><Label htmlFor="service-parent">O.S. pai</Label><Select value={parentId} onValueChange={setParentId}><SelectTrigger id="service-parent" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value={NONE}>Sem O.S. pai</SelectItem>{parentCandidates.filter((order) => !order.parent_id && order.step !== "completed" && order.step !== "cancelled").map((order) => <SelectItem key={order.id} value={order.id}>{order.code} · {order.vehicle_plate}</SelectItem>)}</SelectContent></Select></div>
      <div><Label htmlFor="service-nc">Não conformidade</Label><Select value={ncId} onValueChange={setNcId}><SelectTrigger id="service-nc" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value={NONE}>Sem não conformidade ligada</SelectItem>{ncs.map((nc) => <SelectItem key={nc.id} value={nc.id}>{nc.vehicle_plate ?? nc.vehicle_id} · {humanizeCode(nc.item_code)}</SelectItem>)}</SelectContent></Select></div>
      <div><Label htmlFor="service-criticality">Criticidade</Label><Select value={criticality} onValueChange={(value) => setCriticality(value as Criticality | typeof NONE)}><SelectTrigger id="service-criticality" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value={NONE}>{NO_CRITICALITY_LABEL}</SelectItem>{CRITICALITY_OPTIONS.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent></Select></div>
      <div><Label htmlFor="service-complexity">Complexidade</Label><Select value={complexity} onValueChange={(value) => setComplexity(value as Complexity | typeof NONE)}><SelectTrigger id="service-complexity" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value={NONE}>{NO_COMPLEXITY_LABEL}</SelectItem>{COMPLEXITY_OPTIONS.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent></Select></div>
      <div><Label htmlFor="service-responsible">Responsável</Label><Select value={responsibleId} onValueChange={setResponsibleId} disabled={users.isPending}><SelectTrigger id="service-responsible" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value={NONE}>Não definido</SelectItem>{people.map((person) => <SelectItem key={person.id} value={person.id}>{person.name}</SelectItem>)}</SelectContent></Select></div>
      <div><Label htmlFor="service-executor">Executor</Label><Select value={executorId} onValueChange={setExecutorId} disabled={users.isPending}><SelectTrigger id="service-executor" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value={NONE}>Não definido</SelectItem>{people.map((person) => <SelectItem key={person.id} value={person.id}>{person.name}</SelectItem>)}</SelectContent></Select></div>
      {users.error ? <p className="text-xs text-status-fail sm:col-span-2" role="alert">Não foi possível carregar a lista de pessoas para Responsável e Executor. A O.S. pode ser criada sem eles. <Button type="button" variant="link" size="xs" onClick={() => void users.refetch()}>Tentar novamente</Button></p> : null}
      <div><Label htmlFor="service-odometer">Odômetro (km)</Label><Input id="service-odometer" type="number" min={0} value={odometer} onChange={(event) => setOdometer(Number.isFinite(event.target.valueAsNumber) ? Math.max(0, Math.trunc(event.target.valueAsNumber)) : 0)} className="mt-2" /></div>
      <div><Label htmlFor="service-sla">Prazo (horas)</Label><Input id="service-sla" type="number" min={1} value={slaHours} placeholder="Padrão do sistema" onChange={(event) => setSlaHours(event.target.value)} className="mt-2" /></div>
      <div><Label htmlFor="service-cost">Custo estimado (R$)</Label><Input id="service-cost" type="number" min={0} step="0.01" value={estimatedCost} onChange={(event) => setEstimatedCost(Number.isFinite(event.target.valueAsNumber) ? Math.max(0, event.target.valueAsNumber) : 0)} className="mt-2" /></div>
      <div className="flex items-start gap-2 self-end"><Checkbox id="service-sos" checked={sos} onCheckedChange={(checked) => setSos(checked === true)} aria-describedby="service-sos-help" /><div><Label htmlFor="service-sos">Marcar como SOS</Label><p id="service-sos-help" className="text-xs text-muted-foreground">{SOS_HELP}</p></div></div>
      <div className="sm:col-span-2"><Label htmlFor="service-note">Observações</Label><textarea id="service-note" rows={2} className={`${textareaClass} mt-2`} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Escrever observação…" /></div>
    </div>

    <section aria-label="Apontamentos da nova O.S." className="mt-2">
      <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold">Apontamentos</h3><Button type="button" size="sm" variant="outline" onClick={addDraft}><Plus aria-hidden="true" />Novo apontamento</Button></div>
      {drafts.length === 0 ? <p className="mt-2 text-xs text-muted-foreground">Sem apontamentos por enquanto. Você pode adicioná-los agora ou depois, no detalhe da O.S.</p> : <ul className="mt-3 space-y-3">{drafts.map((draft, index) => <li key={draft.key} className="rounded-lg border p-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div><Label htmlFor={`draft-name-${draft.key}`}>Nome do Apontamento *</Label><Input id={`draft-name-${draft.key}`} className="mt-2" value={draft.name} placeholder="Ex: Vazamento de óleo" onChange={(event) => updateDraft(draft.key, { name: event.target.value })} /></div>
          <div><Label htmlFor={`draft-category-${draft.key}`}>Categoria *</Label>
            <Select value={draft.category || undefined} onValueChange={(value) => updateDraft(draft.key, { category: value })} disabled={categories.isPending || categoryOptions.length === 0}>
              <SelectTrigger id={`draft-category-${draft.key}`} className="mt-2 w-full"><SelectValue placeholder={categories.isPending ? "Carregando..." : "Selecione a categoria"} /></SelectTrigger>
              <SelectContent>{categoryOptions.map((option) => <SelectItem key={option.id} value={option.label}>{option.label}</SelectItem>)}</SelectContent>
            </Select></div>
          <div className="sm:col-span-2"><Label htmlFor={`draft-description-${draft.key}`}>Descrição</Label><textarea id={`draft-description-${draft.key}`} rows={2} className={`${textareaClass} mt-2`} value={draft.description} placeholder="Descreva o problema identificado..." onChange={(event) => updateDraft(draft.key, { description: event.target.value })} /></div>
        </div>
        <div className="mt-2 flex items-center justify-between gap-2"><div className="flex items-center gap-2"><Checkbox id={`draft-critical-${draft.key}`} checked={draft.critical} onCheckedChange={(checked) => updateDraft(draft.key, { critical: checked === true })} /><Label htmlFor={`draft-critical-${draft.key}`}>Apontamento crítico</Label></div><Button type="button" size="icon" variant="ghost" aria-label={`Remover o apontamento ${index + 1}`} onClick={() => setDrafts((current) => current.filter((item) => item.key !== draft.key))}><Trash2 aria-hidden="true" /></Button></div>
      </li>)}</ul>}
      {categories.error ? <Alert variant="destructive" className="mt-3"><AlertTitle>Não foi possível carregar as categorias</AlertTitle><AlertDescription>{osErrorMessage(categories.error)} <Button type="button" variant="link" onClick={() => void categories.refetch()}>Tentar novamente</Button></AlertDescription></Alert> : null}
      {!categories.isPending && !categories.error && categoryOptions.length === 0 && drafts.length > 0 ? <p className="mt-2 text-xs text-muted-foreground">A empresa ainda não tem categorias de não conformidade cadastradas.</p> : null}
    </section>

    <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button><Button disabled={!title.trim() || !vehicleId || busy} onClick={() => void submit()}><CheckCircle2 aria-hidden="true" />{busy ? "Criando..." : "Criar O.S."}</Button></DialogFooter>
  </>;
}
