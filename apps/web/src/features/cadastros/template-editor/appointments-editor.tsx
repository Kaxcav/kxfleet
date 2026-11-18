import { Plus, Trash2 } from "lucide-react";
import { Button, Input, Label, Switch } from "ui";
import { applyPatch } from "./schema";
import { slugify } from "./item-type-meta";
import type { AppointmentDef } from "./types";

interface AppointmentsEditorProps {
  itemId: string;
  appointments: AppointmentDef[];
  disabled: boolean;
  onChange(appointments: AppointmentDef[]): void;
}

export function AppointmentsEditor({ itemId, appointments, disabled, onChange }: AppointmentsEditorProps) {
  const patchAt = (index: number, patch: Partial<AppointmentDef>) => onChange(appointments.map((item, i) => (i === index ? applyPatch(item, patch, { keepEmpty: ["code", "label"], dropFalse: true }) : item)));
  const changeLabel = (index: number, label: string) => {
    const current = appointments[index];
    if (!current) return;
    const followsLabel = current.code === "" || current.code === slugify(current.label);
    patchAt(index, followsLabel ? { label, code: slugify(label) } : { label });
  };
  return <fieldset className="rounded-md border p-3">
    <legend className="px-1 text-sm font-medium">Apontamentos da O.S.</legend>
    {appointments.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum apontamento ainda.</p> : null}
    <div className="space-y-3">
      {appointments.map((appointment, index) => {
        const base = `${itemId}-apt-${index}`;
        return <div key={index} className="grid items-end gap-3 rounded-md border bg-muted/30 p-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto_auto]">
          <div><Label htmlFor={`${base}-label`} className="text-xs">Rótulo</Label><Input id={`${base}-label`} className="mt-1 h-8" disabled={disabled} value={appointment.label} onChange={(event) => changeLabel(index, event.target.value)} placeholder="Ex.: Vazamento de óleo" /></div>
          <div><Label htmlFor={`${base}-code`} className="text-xs">Código</Label><Input id={`${base}-code`} className="mt-1 h-8 font-mono text-xs" disabled={disabled} value={appointment.code} onChange={(event) => patchAt(index, { code: event.target.value })} placeholder="vazamento_oleo" /></div>
          <label className="flex items-center gap-2 pb-1 text-xs"><Switch checked={appointment.critical === true} disabled={disabled} onCheckedChange={(checked) => patchAt(index, { critical: checked })} />Crítico</label>
          <Button type="button" variant="ghost" size="icon" aria-label={`Remover apontamento ${appointment.label || appointment.code || index + 1}`} disabled={disabled} onClick={() => onChange(appointments.filter((_, i) => i !== index))}><Trash2 aria-hidden="true" /></Button>
        </div>;
      })}
    </div>
    <Button type="button" size="sm" variant="outline" className="mt-3" disabled={disabled} onClick={() => onChange([...appointments, { code: "", label: "" }])}><Plus aria-hidden="true" />Adicionar apontamento</Button>
  </fieldset>;
}
