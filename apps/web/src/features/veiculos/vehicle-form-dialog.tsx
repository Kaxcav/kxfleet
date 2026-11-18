import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { Save } from "lucide-react";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "ui";
import { api } from "../../lib/api";
import { bootstrapQueryOptions } from "../../lib/auth";
import { invalidateBusiness, unwrap, type Schema } from "../shared/api";
import { notify } from "../shared/notify";

type Vehicle = Schema["Vehicle"];
interface VehicleFormDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  vehicle?: Vehicle;
  onSaved?(vehicle: Vehicle): void;
}
interface VehicleFormState {
  plate: string;
  kind: Schema["VehicleKind"];
  unit_id: string;
  brand: string;
  model: string;
  year: string;
  fleet_number: string;
  status: Schema["VehicleStatus"];
  odometer_km: string;
}
const kindLabels: Record<Schema["VehicleKind"], string> = { tractor: "Cavalo", trailer: "Carreta", truck: "Caminhão", van: "Van", utility: "Utilitário", other: "Outro" };
const statusLabels: Record<Schema["VehicleStatus"], string> = { active: "Ativo", blocked: "Bloqueado", maintenance: "Em manutenção", inactive: "Inativo" };
function initialState(vehicle?: Vehicle): VehicleFormState {
  return { plate: vehicle?.plate ?? "", kind: vehicle?.kind ?? "truck", unit_id: vehicle?.unit_id ?? "", brand: vehicle?.brand ?? "", model: vehicle?.model ?? "", year: vehicle?.year?.toString() ?? "", fleet_number: vehicle?.fleet_number ?? "", status: vehicle?.status ?? "active", odometer_km: vehicle?.odometer_km?.toString() ?? "" };
}

function VehicleForm({ vehicle, onClose, onSaved }: { vehicle?: Vehicle; onClose(): void; onSaved?(vehicle: Vehicle): void }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<VehicleFormState>(() => initialState(vehicle));
  const [validation, setValidation] = useState("");
  const save = useMutation({
    mutationFn: () => {
      const shared = {
        plate: form.plate.trim().toUpperCase(), kind: form.kind, unit_id: form.unit_id || undefined,
        brand: form.brand.trim() || undefined, model: form.model.trim() || undefined,
        year: form.year ? Number(form.year) : undefined, fleet_number: form.fleet_number.trim() || undefined,
      };
      if (vehicle) return unwrap(api.PATCH("/vehicles/{id}", { params: { path: { id: vehicle.id } }, body: { ...shared, unit_id: form.unit_id || null, status: form.status, odometer_km: form.odometer_km ? Number(form.odometer_km) : undefined } }));
      return unwrap(api.POST("/vehicles", { body: shared }));
    },
    onSuccess: (saved) => {
      notify.success(vehicle ? `Ativo ${saved.plate} atualizado.` : `Ativo ${saved.plate} cadastrado.`);
      invalidateBusiness(queryClient);
      onSaved?.(saved);
      onClose();
    },
    onError: (error) => notify.error(error, vehicle ? "Não foi possível atualizar o ativo." : "Não foi possível cadastrar o ativo."),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(form.plate)) { setValidation("Placa inválida. Digite 3 letras e 4 números ou letras, como ABC1D23 ou ABC1234."); return; }
    setValidation("");
    save.mutate();
  };
  return <form className="space-y-4" onSubmit={submit}>
    {validation ? <p className="text-sm text-status-fail" role="alert">{validation}</p> : null}
    <div className="grid gap-4 sm:grid-cols-2"><div><Label htmlFor="vehicle-plate">ID (Ex. Placa)</Label><Input id="vehicle-plate" className="mt-2 font-mono uppercase" required minLength={7} maxLength={7} value={form.plate} onChange={(event) => setForm((current) => ({ ...current, plate: event.target.value.toUpperCase() }))} placeholder="ABC1D23" /></div><div><Label htmlFor="vehicle-fleet">Nº da frota</Label><Input id="vehicle-fleet" className="mt-2" value={form.fleet_number} onChange={(event) => setForm((current) => ({ ...current, fleet_number: event.target.value }))} /></div></div>
    <div className="grid gap-4 sm:grid-cols-2"><div><Label htmlFor="vehicle-kind">Tipo de ativo</Label><Select value={form.kind} onValueChange={(kind) => setForm((current) => ({ ...current, kind: kind as Schema["VehicleKind"] }))}><SelectTrigger id="vehicle-kind" className="mt-2"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(kindLabels).map(([kind, label]) => <SelectItem key={kind} value={kind}>{label}</SelectItem>)}</SelectContent></Select></div><div><Label htmlFor="vehicle-unit">Filial</Label><Select value={form.unit_id || "none"} onValueChange={(unitId) => setForm((current) => ({ ...current, unit_id: unitId === "none" ? "" : unitId }))}><SelectTrigger id="vehicle-unit" className="mt-2"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">Sem filial</SelectItem><UnitOptions /></SelectContent></Select></div></div>
    <div className="grid gap-4 sm:grid-cols-2"><div><Label htmlFor="vehicle-brand">Marca</Label><Input id="vehicle-brand" className="mt-2" value={form.brand} onChange={(event) => setForm((current) => ({ ...current, brand: event.target.value }))} /></div><div><Label htmlFor="vehicle-model">Modelo</Label><Input id="vehicle-model" className="mt-2" value={form.model} onChange={(event) => setForm((current) => ({ ...current, model: event.target.value }))} /></div></div>
    <div className="grid gap-4 sm:grid-cols-2"><div><Label htmlFor="vehicle-year">Ano</Label><Input id="vehicle-year" className="mt-2" type="number" min={1950} max={2100} value={form.year} onChange={(event) => setForm((current) => ({ ...current, year: event.target.value }))} /></div>{vehicle ? <div><Label htmlFor="vehicle-odometer">Odômetro (km)</Label><Input id="vehicle-odometer" className="mt-2" type="number" min={0} value={form.odometer_km} onChange={(event) => setForm((current) => ({ ...current, odometer_km: event.target.value }))} /></div> : null}</div>
    {vehicle ? <div><Label htmlFor="vehicle-form-status">Situação</Label><Select value={form.status} onValueChange={(status) => setForm((current) => ({ ...current, status: status as Schema["VehicleStatus"] }))}><SelectTrigger id="vehicle-form-status" className="mt-2"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(statusLabels).map(([status, label]) => <SelectItem key={status} value={status}>{label}</SelectItem>)}</SelectContent></Select></div> : null}
    <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancelar</Button><Button type="submit" disabled={save.isPending}><Save aria-hidden="true" />{save.isPending ? "Salvando…" : "Salvar ativo"}</Button></DialogFooter>
  </form>;
}

function UnitOptions() {
  const search = useSearch({ strict: false });
  const bootstrap = useQuery(bootstrapQueryOptions(search.tenant));
  return <>{bootstrap.data?.units.map((unit) => <SelectItem key={unit.id} value={unit.id}>{unit.name}</SelectItem>)}</>;
}

export function VehicleFormDialog({ open, onOpenChange, vehicle, onSaved }: VehicleFormDialogProps) {
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"><DialogHeader><DialogTitle>{vehicle ? "Editar ativo" : "Novo ativo"}</DialogTitle><DialogDescription>{vehicle ? "Atualize a identificação, a filial e os dados do ativo." : "Cadastre a placa, o tipo de ativo e a filial. O código QR é gerado automaticamente."}</DialogDescription></DialogHeader><VehicleForm key={`${vehicle?.id ?? "new"}-${open}`} vehicle={vehicle} onClose={() => onOpenChange(false)} onSaved={onSaved} /></DialogContent></Dialog>;
}
