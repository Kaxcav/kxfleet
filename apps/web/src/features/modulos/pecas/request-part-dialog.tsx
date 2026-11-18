import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CheckCircle2 } from "lucide-react";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "ui";
import { api } from "../../../lib/api";
import { partsApi, type PartCatalogItem } from "../../../lib/ops/parts-api";
import { unwrap } from "../../shared/api";
import { notify } from "../../shared/notify";
import { ErrorState, PageSkeleton } from "../../shared/states";
import { formatCurrency } from "../module-utils";
import { partsKey } from "./pecas-data";

/** Pedir peça: o fluxo de sempre (peça, ativo, quantidade). */
export function RequestPartDialog(props: {
  open: boolean; onOpenChange(open: boolean): void; catalog: PartCatalogItem[]; initialPartId?: string; tenantId: string;
}) {
  return props.open ? <RequestInner {...props} /> : null;
}

function RequestInner({ onOpenChange, catalog, initialPartId, tenantId }: {
  open: boolean; onOpenChange(open: boolean): void; catalog: PartCatalogItem[]; initialPartId?: string; tenantId: string;
}) {
  const queryClient = useQueryClient();
  const vehicles = useQuery({
    queryKey: ["pecas", tenantId, "ativos"],
    queryFn: async () => (await unwrap(api.GET("/vehicles", { params: { query: { limit: 100 } } }))).items,
  });
  const [partId, setPartId] = useState(initialPartId ?? catalog[0]?.id ?? "");
  const [pickedVehicle, setVehicleId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const vehicleId = vehicles.data?.some((v) => v.id === pickedVehicle) ? pickedVehicle : (vehicles.data?.[0]?.id ?? "");
  const create = useMutation({
    mutationFn: () => {
      const vehicle = vehicles.data?.find((item) => item.id === vehicleId);
      if (!vehicle) throw new Error("Escolha um ativo.");
      return partsApi.createRequest({ part_id: partId, vehicle_id: vehicle.id, vehicle_plate: vehicle.plate, unit_id: vehicle.unit_id ?? undefined, quantity });
    },
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: partsKey(tenantId) });
      onOpenChange(false);
      notify.success(`Pedido ${created.code} registrado para o ativo ${created.vehicle_plate}.`);
    },
    onError: (err) => notify.error(err, "Não foi possível registrar o pedido de peça."),
  });
  const noVehicles = vehicles.data !== undefined && vehicles.data.length === 0;
  return <Dialog open onOpenChange={(next) => { if (!create.isPending) onOpenChange(next); }}>
    <DialogContent>
      <form onSubmit={(event) => { event.preventDefault(); if (partId && vehicleId && quantity >= 1) create.mutate(); }} className="space-y-4">
        <DialogHeader><DialogTitle>Pedir peça</DialogTitle><DialogDescription>O pedido vai para a operação e fica ligado ao ativo escolhido.</DialogDescription></DialogHeader>
        {vehicles.isPending ? <PageSkeleton cards={1} /> : vehicles.error ? <ErrorState error={vehicles.error} onRetry={() => void vehicles.refetch()} />
          : noVehicles ? <p className="text-sm">Nenhum ativo cadastrado. <Link to="/veiculos" className="underline">Cadastre um ativo</Link> antes de pedir peças.</p>
          : <div className="space-y-4">
            <div><Label htmlFor="request-part">Peça</Label><Select value={partId} onValueChange={setPartId}><SelectTrigger id="request-part" className="mt-2 w-full"><SelectValue placeholder="Selecione uma peça" /></SelectTrigger><SelectContent>{catalog.map((part) => <SelectItem key={part.id} value={part.id}>{part.name} — {formatCurrency(part.unit_cost)}</SelectItem>)}</SelectContent></Select></div>
            <div><Label htmlFor="request-vehicle">Ativo</Label><Select value={vehicleId} onValueChange={setVehicleId}><SelectTrigger id="request-vehicle" className="mt-2 w-full"><SelectValue placeholder="Selecione um ativo" /></SelectTrigger><SelectContent>{(vehicles.data ?? []).map((vehicle) => <SelectItem key={vehicle.id} value={vehicle.id}>{vehicle.plate}{vehicle.fleet_number ? ` · ${vehicle.fleet_number}` : ""}</SelectItem>)}</SelectContent></Select></div>
            <div><Label htmlFor="request-quantity">Quantidade</Label><Input id="request-quantity" type="number" min={1} max={999} value={quantity} onChange={(event) => setQuantity(Number.isFinite(event.target.valueAsNumber) ? Math.max(1, Math.trunc(event.target.valueAsNumber)) : 1)} className="mt-2" /></div>
          </div>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={create.isPending}>Cancelar</Button>
          <Button type="submit" disabled={!partId || !vehicleId || quantity < 1 || create.isPending}><CheckCircle2 aria-hidden="true" />{create.isPending ? "Registrando..." : "Registrar pedido"}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
