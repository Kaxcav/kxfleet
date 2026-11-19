import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CheckCircle2 } from "lucide-react";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "ui";
import { api } from "../../../lib/api";
import { partsApi, type PartCatalogItem } from "../../../lib/ops/parts-api";
import { unwrap, type Vehicle } from "../../shared/api";
import { UserError } from "../../shared/errors";
import { notify } from "../../shared/notify";
import { ErrorState, PageSkeleton } from "../../shared/states";
import { VehiclePicker } from "../../shared/vehicle-picker";
import { formatCurrency } from "../module-utils";
import { partsKey } from "./pecas-data";
import { parsePartRequestQuantity, partErrorText, validatePartRequestQuantity } from "./pecas-logic";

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
  const [pickedVehicle, setPickedVehicle] = useState<Vehicle | undefined>();
  const [quantity, setQuantity] = useState("1");
  const [submitError, setSubmitError] = useState<string | undefined>();
  // o campo busca no servidor; até a pessoa escolher, vale o primeiro ativo da lista inicial
  const selectedVehicle = pickedVehicle ?? vehicles.data?.[0];
  const vehicleId = selectedVehicle?.id ?? "";
  const quantityError = validatePartRequestQuantity(quantity);
  const disabledReason = !partId ? "Selecione uma peça" : !vehicleId ? "Selecione um ativo" : quantityError;
  const create = useMutation({
    mutationFn: () => {
      const vehicle = selectedVehicle;
      if (!vehicle) throw new UserError("Escolha um ativo.");
      const qty = parsePartRequestQuantity(quantity);
      if (!Number.isInteger(qty) || qty < 1) throw new UserError(quantityError ?? "A quantidade mínima é 1.");
      return partsApi.createRequest({ part_id: partId, vehicle_id: vehicle.id, vehicle_plate: vehicle.plate, unit_id: vehicle.unit_id ?? undefined, quantity: qty });
    },
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: partsKey(tenantId) });
      onOpenChange(false);
      notify.success(`Pedido ${created.code} registrado para o ativo ${created.vehicle_plate}.`);
    },
    onError: (err) => {
      const msg = partErrorText(err, "Não foi possível registrar o pedido de peça.");
      setSubmitError(msg);
      notify.errorText(msg);
    },
  });
  const noVehicles = vehicles.data !== undefined && vehicles.data.length === 0;
  return <Dialog open onOpenChange={(next) => { if (!create.isPending) onOpenChange(next); }}>
    <DialogContent>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (quantityError) {
            setSubmitError(quantityError);
            return;
          }
          if (partId && vehicleId) create.mutate();
        }}
        className="space-y-4"
      >
        <DialogHeader><DialogTitle>Pedir peça</DialogTitle><DialogDescription>O pedido vai para a operação e fica ligado ao ativo escolhido.</DialogDescription></DialogHeader>
        {vehicles.isPending ? <PageSkeleton cards={1} /> : vehicles.error ? <ErrorState error={vehicles.error} onRetry={() => void vehicles.refetch()} />
          : noVehicles ? <p className="text-sm">Nenhum ativo cadastrado. <Link to="/veiculos" className="underline">Cadastre um ativo</Link> antes de pedir peças.</p>
          : <div className="space-y-4">
            <div><Label htmlFor="request-part">Peça</Label><Select value={partId} onValueChange={setPartId}><SelectTrigger id="request-part" className="mt-2 w-full"><SelectValue placeholder="Selecione uma peça" /></SelectTrigger><SelectContent>{catalog.map((part) => <SelectItem key={part.id} value={part.id}>{part.name} — {formatCurrency(part.unit_cost)}</SelectItem>)}</SelectContent></Select></div>
            <div><Label htmlFor="request-vehicle">Ativo</Label><VehiclePicker id="request-vehicle" className="mt-2" value={vehicleId} initialVehicles={vehicles.data ?? []} onChange={(_id, vehicle) => setPickedVehicle(vehicle)} /></div>
            <div>
              <Label htmlFor="request-quantity">Quantidade</Label>
              <Input
                id="request-quantity"
                type="number"
                inputMode="numeric"
                min={1}
                max={999}
                step={1}
                value={quantity}
                aria-invalid={quantityError !== undefined}
                onChange={(event) => {
                  setQuantity(event.target.value);
                  setSubmitError(undefined);
                }}
                className="mt-2"
              />
              {(quantityError ?? submitError) ? <p role="alert" className="mt-1.5 text-sm text-destructive">{quantityError ?? submitError}</p> : null}
            </div>
          </div>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={create.isPending}>Cancelar</Button>
          <span title={disabledReason}>
            <Button type="submit" disabled={Boolean(disabledReason) || create.isPending}><CheckCircle2 aria-hidden="true" />{create.isPending ? "Registrando..." : "Registrar pedido"}</Button>
          </span>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
