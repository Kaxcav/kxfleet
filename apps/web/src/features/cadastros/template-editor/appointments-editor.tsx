import { useRef } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button, Input, Label, Switch } from "ui";
import { AdvancedCode } from "./advanced-code";
import { autoCodeFor } from "./codes";
import { applyPatch } from "./schema";
import type { AppointmentDef } from "./types";

interface AppointmentsEditorProps {
  itemId: string;
  appointments: AppointmentDef[];
  disabled: boolean;
  onChange(appointments: AppointmentDef[]): void;
}

export function AppointmentsEditor({ itemId, appointments, disabled, onChange }: AppointmentsEditorProps) {
  // Nomes internos que já vinham salvos nunca mudam por causa do nome na tela.
  const locked = useRef<Set<string>>(new Set(appointments.map((appointment) => appointment.code).filter(Boolean)));
  const patchAt = (index: number, patch: Partial<AppointmentDef>) => onChange(appointments.map((item, i) => (i === index ? applyPatch(item, patch, { keepEmpty: ["code", "label"], dropFalse: true }) : item)));
  const changeLabel = (index: number, label: string) => {
    const current = appointments[index];
    if (!current) return;
    const others = appointments.filter((_, i) => i !== index).map((appointment) => appointment.code);
    const code = autoCodeFor({ code: current.code, previousLabel: current.label, nextLabel: label, others, locked: locked.current });
    patchAt(index, code === undefined ? { label } : { label, code });
  };
  return <fieldset className="rounded-md border p-3">
    <legend className="px-1 text-sm font-medium">Apontamentos da O.S.</legend>
    {appointments.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum apontamento ainda.</p> : null}
    <div className="space-y-3">
      {appointments.map((appointment, index) => {
        const base = `${itemId}-apt-${index}`;
        return <div key={index} className="rounded-md border bg-muted/30 p-3">
          <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto_auto]">
            <div><Label htmlFor={`${base}-label`} className="text-xs">Nome na tela</Label><Input id={`${base}-label`} className="mt-1 h-8" disabled={disabled} value={appointment.label} onChange={(event) => changeLabel(index, event.target.value)} placeholder="Ex.: Vazamento de óleo" /></div>
            <label className="flex items-center gap-2 pb-1 text-xs"><Switch checked={appointment.critical === true} disabled={disabled} onCheckedChange={(checked) => patchAt(index, { critical: checked })} />Crítico</label>
            <Button type="button" variant="ghost" size="icon" aria-label={`Remover apontamento ${appointment.label || appointment.code || index + 1}`} disabled={disabled} onClick={() => onChange(appointments.filter((_, i) => i !== index))}><Trash2 aria-hidden="true" /></Button>
          </div>
          <AdvancedCode compact id={`${base}-code`} value={appointment.code} disabled={disabled} placeholder="vazamento_oleo" onChange={(code) => patchAt(index, { code })} />
        </div>;
      })}
    </div>
    <Button type="button" size="sm" variant="outline" className="mt-3" disabled={disabled} onClick={() => onChange([...appointments, { code: "", label: "" }])}><Plus aria-hidden="true" />Adicionar apontamento</Button>
  </fieldset>;
}
