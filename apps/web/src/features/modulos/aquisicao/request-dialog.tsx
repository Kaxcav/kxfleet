import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CheckCircle2, Plus, Trash2 } from "lucide-react";
import {
  Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label,
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "ui";
import { api } from "../../../lib/api";
import { opsApi } from "../../../lib/ops-api";
import { acquisitionApi, type AcqOrigin, type AcqPriority } from "../../../lib/ops/acquisition-api";
import { VehiclePicker } from "../../cadastros/form-links/vehicle-picker";
import { unwrap, useBusinessContext, type Vehicle } from "../../shared/api";
import { UserError } from "../../shared/errors";
import { notify } from "../../shared/notify";
import { formatCurrency } from "../module-utils";
import { buildRequestInput, parseDecimal, PRIORITY_LABELS, validatePartQuantity, type DraftItem, type RequestDraft } from "./acquisition-logic";
import { useRefreshAcquisition } from "./use-acquisition";

const ORIGINS: { id: AcqOrigin; title: string; text: string }[] = [
  { id: "os", title: "Para uma O.S.", text: "Cotar peças de uma O.S. existente" },
  { id: "replenishment", title: "Reposição", text: "Cotar peças para repor estoque" },
  { id: "later", title: "Vincular depois", text: "Cotar agora e ligar a uma O.S. mais tarde" },
];
const FREE = "free";
const EMPTY: RequestDraft = { origin: "", title: "", serviceOrderId: "", serviceOrderVehicleId: "", vehicleId: "", unitId: "", priority: "normal", items: [] };

export function RequestDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange(open: boolean): void; onCreated(id: string): void }) {
  const { tenantId } = useBusinessContext();
  const [draft, setDraft] = useState<RequestDraft>(EMPTY);
  const [vehicle, setVehicle] = useState<Vehicle | undefined>();
  const [partId, setPartId] = useState(FREE);
  const [freeName, setFreeName] = useState("");
  const [qty, setQty] = useState("1");
  const [qtyAttempted, setQtyAttempted] = useState(false);
  const [nameError, setNameError] = useState("");
  const [price, setPrice] = useState("");
  const refresh = useRefreshAcquisition("");
  const qtyCheck = validatePartQuantity(qty);
  const showQtyError = !qtyCheck.ok && (qty.trim() !== "" || qtyAttempted);

  const openOrders = useQuery({
    queryKey: ["acq-open-orders", tenantId, vehicle?.id ?? ""],
    enabled: open && draft.origin === "os",
    queryFn: () => acquisitionApi.openServiceOrders({ vehicle_id: vehicle?.id }),
  });
  const units = useQuery({ queryKey: ["acq-units", tenantId], enabled: open && draft.origin === "replenishment", staleTime: 60_000, queryFn: () => unwrap(api.GET("/units", { params: { query: { limit: 100 } } })) });
  const catalog = useQuery({ queryKey: ["acq-catalog", tenantId], enabled: open, staleTime: 60_000, queryFn: () => opsApi.listPartsAndRequests() });
  const parts = catalog.data?.catalog ?? [];

  const create = useMutation({
    mutationFn: () => {
      const built = buildRequestInput({ ...draft, vehicleId: vehicle?.id ?? "" });
      if (!built.ok) throw new UserError(built.error);
      return acquisitionApi.create(built.input);
    },
    onSuccess: (created) => {
      refresh();
      notify.success(`Orçamento ${created.code} criado.`);
      reset();
      onOpenChange(false);
      onCreated(created.id);
    },
    onError: (error) => notify.error(error, "Não foi possível criar o orçamento."),
  });

  function reset() { setDraft(EMPTY); setVehicle(undefined); setPartId(FREE); setFreeName(""); setQty("1"); setQtyAttempted(false); setNameError(""); setPrice(""); }
  const patch = (value: Partial<RequestDraft>) => setDraft((previous) => ({ ...previous, ...value }));

  function addItem() {
    if (!qtyCheck.ok) { setQtyAttempted(true); return; }
    const part = parts.find((candidate) => candidate.id === partId);
    const name = part ? part.name : freeName.trim();
    if (name === "") { setNameError("Escolha uma peça do catálogo ou escreva o nome da peça."); return; }
    const item: DraftItem = { key: `${Date.now()}-${draft.items.length}`, part_id: part?.id ?? "", sku: part?.sku ?? "", name, quantity: qtyCheck.quantity, reference_price: parseDecimal(price) };
    patch({ items: [...draft.items, item] });
    setPartId(FREE); setFreeName(""); setQty("1"); setQtyAttempted(false); setNameError(""); setPrice("");
  }

  const check = buildRequestInput({ ...draft, vehicleId: vehicle?.id ?? "" });
  return <Dialog open={open} onOpenChange={(next) => { if (!next) reset(); onOpenChange(next); }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader><DialogTitle>Solicitar orçamento</DialogTitle><DialogDescription>Crie um novo orçamento de cotação para uma O.S. ou para reposição de estoque.</DialogDescription></DialogHeader>
      <fieldset className="grid gap-2 sm:grid-cols-3"><legend className="sr-only">Para quê é o orçamento</legend>
        {ORIGINS.map((option) => <label key={option.id} className={`cursor-pointer rounded-lg border p-3 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring ${draft.origin === option.id ? "border-primary bg-accent" : ""}`}>
          <input type="radio" name="acq-origin" className="sr-only" checked={draft.origin === option.id} onChange={() => patch({ origin: option.id, serviceOrderId: "", serviceOrderVehicleId: "" })} />
          <strong className="block">{option.title}</strong><span className="text-xs text-muted-foreground">{option.text}</span>
        </label>)}
      </fieldset>

      {draft.origin !== "" ? <div className="grid gap-4">
        {draft.origin === "replenishment" ? <div><Label htmlFor="acq-new-unit">Filial</Label>
          <Select value={draft.unitId} onValueChange={(value) => patch({ unitId: value })}><SelectTrigger id="acq-new-unit" className="mt-2 w-full"><SelectValue placeholder={units.isPending ? "Carregando…" : "Escolha a filial"} /></SelectTrigger>
            <SelectContent>{(units.data?.items ?? []).map((unit) => <SelectItem key={unit.id} value={unit.id}>{unit.name}</SelectItem>)}</SelectContent></Select>
          {units.error ? <p role="alert" className="mt-2 text-sm text-destructive">Não foi possível carregar as filiais.</p> : null}</div> : <div>
          <p className="mb-1 text-sm font-medium">Selecionar ativo</p>
          <VehiclePicker selected={vehicle} onSelect={(next) => { setVehicle(next); patch({ serviceOrderId: "", serviceOrderVehicleId: "" }); }} />
        </div>}

        {draft.origin === "os" ? <div><Label htmlFor="acq-new-os">O.S. em andamento</Label>
          <Select value={draft.serviceOrderId} onValueChange={(value) => patch({ serviceOrderId: value, serviceOrderVehicleId: openOrders.data?.items.find((order) => order.id === value)?.vehicle_id ?? "" })}>
            <SelectTrigger id="acq-new-os" className="mt-2 w-full"><SelectValue placeholder={openOrders.isPending ? "Carregando…" : "Escolha a O.S."} /></SelectTrigger>
            <SelectContent>{(openOrders.data?.items ?? []).map((order) => <SelectItem key={order.id} value={order.id}>{order.code} · {order.vehicle_plate}{order.title ? ` · ${order.title}` : ""}</SelectItem>)}</SelectContent></Select>
          {openOrders.error ? <p role="alert" className="mt-2 text-sm text-destructive">Não foi possível carregar as O.S. em andamento.</p> : null}
          {openOrders.data && openOrders.data.items.length === 0 ? <p role="status" className="mt-2 text-sm text-muted-foreground">Nenhuma O.S. em andamento{vehicle ? " para este ativo" : ""}.</p> : null}</div> : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <div><Label htmlFor="acq-new-title">Título (opcional)</Label><Input id="acq-new-title" className="mt-2" value={draft.title} onChange={(event) => patch({ title: event.target.value })} /></div>
          <div><Label htmlFor="acq-new-priority">Criticidade (opcional)</Label>
            <Select value={draft.priority} onValueChange={(value) => patch({ priority: value as AcqPriority })}><SelectTrigger id="acq-new-priority" className="mt-2 w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{(Object.keys(PRIORITY_LABELS) as AcqPriority[]).map((value) => <SelectItem key={value} value={value}>{PRIORITY_LABELS[value]}</SelectItem>)}</SelectContent></Select></div>
        </div>

        <div className="rounded-lg border p-3">
          <p className="text-sm font-medium">Adicionar peça ao orçamento</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
            <div><Label htmlFor="acq-new-part">Peça</Label>
              <Select value={partId} onValueChange={(value) => { setPartId(value); setNameError(""); }}><SelectTrigger id="acq-new-part" className="mt-2 w-full"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value={FREE}>Outra peça (escrever o nome)</SelectItem>{parts.map((part) => <SelectItem key={part.id} value={part.id}>{part.sku} · {part.name}</SelectItem>)}</SelectContent></Select></div>
            <div><Label htmlFor="acq-new-qty">Qtd</Label><Input id="acq-new-qty" inputMode="numeric" className="mt-2 font-mono" aria-invalid={showQtyError || undefined} aria-describedby={showQtyError ? "acq-new-qty-error" : undefined} value={qty} onChange={(event) => { setQty(event.target.value); if (qtyAttempted) setQtyAttempted(false); }} />
              {showQtyError ? <p id="acq-new-qty-error" role="alert" className="mt-1 text-xs text-destructive">{qtyCheck.error}</p> : null}</div>
            <div><Label htmlFor="acq-new-price">Preço de referência (opcional)</Label><Input id="acq-new-price" inputMode="decimal" placeholder="0,00" className="mt-2 font-mono" value={price} onChange={(event) => setPrice(event.target.value)} /></div>
          </div>
          {partId === FREE ? <div className="mt-3"><Label htmlFor="acq-new-name">Nome da peça</Label><Input id="acq-new-name" className="mt-2" aria-invalid={nameError !== "" || undefined} aria-describedby={nameError !== "" ? "acq-new-name-error" : undefined} value={freeName} onChange={(event) => { setFreeName(event.target.value); if (nameError) setNameError(""); }} />
            {nameError ? <p id="acq-new-name-error" role="alert" className="mt-1 text-xs text-destructive">{nameError}</p> : null}</div> : null}
          {catalog.error ? <p role="alert" className="mt-2 text-sm text-muted-foreground">O catálogo de peças não carregou; você ainda pode escrever o nome da peça.</p> : null}
          <Button type="button" variant="outline" size="sm" className="mt-3" onClick={addItem}><Plus aria-hidden="true" />Adicionar peça ao orçamento</Button>
          {draft.items.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">Nenhuma peça adicionada ainda.</p> : <ul className="mt-3 divide-y rounded-md border" aria-label="Peças do orçamento">
            {draft.items.map((item) => <li key={item.key} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
              <span><strong>{item.name}</strong>{item.sku ? <span className="ml-2 font-mono text-xs text-muted-foreground">{item.sku}</span> : null}<span className="ml-2 text-muted-foreground">Qtd {item.quantity}{item.reference_price > 0 ? ` · ref. ${formatCurrency(item.reference_price)}` : ""}</span></span>
              <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remover ${item.name}`} onClick={() => patch({ items: draft.items.filter((candidate) => candidate.key !== item.key) })}><Trash2 aria-hidden="true" /></Button>
            </li>)}
          </ul>}
        </div>
      </div> : null}

      <DialogFooter>
        {!check.ok && draft.origin !== "" ? <p role="status" className="mr-auto self-center text-xs text-muted-foreground">{check.error}</p> : null}
        <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
        <Button disabled={!check.ok || create.isPending} onClick={() => create.mutate()}><CheckCircle2 aria-hidden="true" />{create.isPending ? "Criando…" : "Criar Orçamento"}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
