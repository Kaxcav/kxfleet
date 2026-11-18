import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { Alert, AlertDescription, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "ui";
import { stockApi, type StockLookups, type StockRequest, type StockRequestKind } from "../../../lib/ops/stock-api";
import { notify } from "../../shared/notify";
import { parseQuantity } from "./stock-logic";
import { useStockKeys } from "./stock-queries";

export type OpenKind = "replenishment" | StockRequestKind;

interface Line { key: number; partId: string; quantity: string }

interface Props {
  kind: Exclude<OpenKind, "replenishment">;
  lookups: StockLookups;
  onClose(): void;
  onCreated(request: StockRequest): void;
}

/** Abrir Solicitação: peças para uma O.S. ou Movimentação (transferir entre unidades). */
export function OpenRequestDialog({ kind, lookups, onClose, onCreated }: Props) {
  const keys = useStockKeys();
  const [serviceOrderId, setServiceOrderId] = useState("");
  const [unitId, setUnitId] = useState("");
  const [destUnitId, setDestUnitId] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<Line[]>([{ key: 1, partId: "", quantity: "1" }]);
  const [nextKey, setNextKey] = useState(2);

  const create = useMutation({
    mutationFn: () => stockApi.createRequest({
      kind,
      unit_id: unitId || undefined,
      dest_unit_id: kind === "transfer" ? destUnitId : undefined,
      service_order_id: kind === "service_order" ? serviceOrderId : undefined,
      notes: notes.trim(),
      items: lines.filter((l) => l.partId).map((l) => ({ part_id: l.partId, quantity: parseQuantity(l.quantity) })),
    }),
    onSuccess: (request) => { void keys.refreshAll(); notify.success(`Solicitação ${request.code} aberta.`); onCreated(request); },
    onError: (error) => notify.error(error, "Não foi possível abrir a solicitação."),
  });

  const chosenOrder = lookups.service_orders.find((o) => o.id === serviceOrderId);
  const setLine = (key: number, patch: Partial<Line>) => setLines((cur) => cur.map((l) => l.key === key ? { ...l, ...patch } : l));
  const filled = lines.filter((l) => l.partId);
  const valid = filled.length > 0 && filled.every((l) => parseQuantity(l.quantity) > 0)
    && (kind === "service_order" ? Boolean(serviceOrderId) && Boolean(unitId || chosenOrder?.unit_id) : Boolean(unitId) && Boolean(destUnitId) && unitId !== destUnitId);
  const title = kind === "service_order" ? "Solicitar peças para uma O.S." : "Movimentação: transferir entre unidades";

  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{kind === "service_order" ? "Escolha a O.S. e as peças que a oficina precisa. O almoxarife faz a triagem e separa." : "Escolha de onde as peças saem e para onde vão. Só vira saldo no destino quando o recebimento for confirmado."}</DialogDescription></DialogHeader>

      {lookups.units.length === 0 ? <Alert><AlertDescription>Não há unidades cadastradas. Cadastre uma unidade antes de abrir solicitações.</AlertDescription></Alert> : null}

      <div className="grid gap-4 sm:grid-cols-2">
        {kind === "service_order" ? <div className="sm:col-span-2">
          <Label htmlFor="req-os">O.S.</Label>
          <Select value={serviceOrderId} onValueChange={(v) => { setServiceOrderId(v); setUnitId(lookups.service_orders.find((o) => o.id === v)?.unit_id ?? ""); }}>
            <SelectTrigger id="req-os" className="mt-2 w-full"><SelectValue placeholder={lookups.service_orders.length === 0 ? "Nenhuma O.S. aberta" : "Escolha a O.S."} /></SelectTrigger>
            <SelectContent>{lookups.service_orders.map((o) => <SelectItem key={o.id} value={o.id}>{o.code} · {o.vehicle_plate} · {o.title}</SelectItem>)}</SelectContent>
          </Select>
        </div> : null}
        <div>
          <Label htmlFor="req-unit">{kind === "transfer" ? "Unidade de origem" : "Unidade que separa as peças"}</Label>
          <Select value={unitId} onValueChange={setUnitId}>
            <SelectTrigger id="req-unit" className="mt-2 w-full"><SelectValue placeholder="Escolha a unidade" /></SelectTrigger>
            <SelectContent>{lookups.units.map((u) => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        {kind === "transfer" ? <div>
          <Label htmlFor="req-dest">Unidade de destino</Label>
          <Select value={destUnitId} onValueChange={setDestUnitId}>
            <SelectTrigger id="req-dest" className="mt-2 w-full"><SelectValue placeholder="Escolha o destino" /></SelectTrigger>
            <SelectContent>{lookups.units.filter((u) => u.id !== unitId).map((u) => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}</SelectContent>
          </Select>
        </div> : null}
      </div>

      <fieldset className="space-y-3">
        <legend className="text-sm font-medium">Peças</legend>
        {lines.map((line, index) => <div key={line.key} className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <Label htmlFor={`req-part-${line.key}`} className="sr-only">Peça {index + 1}</Label>
            <Select value={line.partId} onValueChange={(v) => setLine(line.key, { partId: v })}>
              <SelectTrigger id={`req-part-${line.key}`} className="w-full"><SelectValue placeholder={lookups.parts.length === 0 ? "Nenhuma peça cadastrada" : "Escolha a peça"} /></SelectTrigger>
              <SelectContent>{lookups.parts.map((p) => <SelectItem key={p.id} value={p.id}>{p.name} ({p.sku})</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="w-24"><Label htmlFor={`req-qty-${line.key}`} className="sr-only">Quantidade da peça {index + 1}</Label><Input id={`req-qty-${line.key}`} type="number" min={1} value={line.quantity} onChange={(e) => setLine(line.key, { quantity: e.target.value })} /></div>
          <Button type="button" variant="outline" size="icon" aria-label={`Remover a peça ${index + 1}`} disabled={lines.length === 1} onClick={() => setLines((cur) => cur.filter((l) => l.key !== line.key))}><Trash2 aria-hidden="true" /></Button>
        </div>)}
        <Button type="button" variant="outline" onClick={() => { setLines((cur) => [...cur, { key: nextKey, partId: "", quantity: "1" }]); setNextKey(nextKey + 1); }}><Plus aria-hidden="true" />Adicionar peça</Button>
      </fieldset>

      <div><Label htmlFor="req-notes">Observação (opcional)</Label><Input id="req-notes" className="mt-2" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} /></div>

      <DialogFooter>
        <Button variant="outline" onClick={onClose}>Cancelar</Button>
        <Button disabled={!valid || create.isPending} onClick={() => create.mutate()}>{create.isPending ? "Abrindo..." : "Abrir solicitação"}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
