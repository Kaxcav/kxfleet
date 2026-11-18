import { useState } from "react";
import { Check, Plus, X } from "lucide-react";
import { Button, Input, Label } from "ui";
import { deriveAnswer, readAppointments, type AppointmentEntry } from "../answers";
import type { DraftAnswer, FormItem } from "../types";
import type { FieldProps } from "./field-types";
import { OptionButton } from "./option-button";
import { Textarea } from "./textarea";

function write(item: FormItem, entries: AppointmentEntry[], description: string | undefined): DraftAnswer {
  const draft: DraftAnswer = {
    answer: "ok", valueNumber: null, valueText: null,
    valueJson: { appointments: entries, ...(description !== undefined ? { description } : {}) },
  };
  return { ...draft, answer: deriveAnswer(item, draft) };
}

function Row({ entry, name, noteRequired, onOk, onNote, onRemove, noteId }: {
  entry: AppointmentEntry | undefined; name: string; noteRequired: boolean; noteId: string;
  onOk(ok: boolean): void; onNote(note: string): void; onRemove?: () => void;
}) {
  return <li className="rounded-xl border p-3">
    <div className="flex items-start justify-between gap-2"><p className="text-lg font-medium">{name}</p>
      {onRemove ? <Button type="button" variant="ghost" size="sm" className="h-10" onClick={onRemove}>Remover</Button> : null}</div>
    <div role="radiogroup" aria-label={name} className="mt-3 grid grid-cols-2 gap-3">
      <OptionButton tone="warn" selected={entry?.ok === false} onClick={() => onOk(false)}><X className="size-5" aria-hidden="true" />Não OK</OptionButton>
      <OptionButton selected={entry?.ok === true} onClick={() => onOk(true)}><Check className="size-5" aria-hidden="true" />OK</OptionButton>
    </div>
    {entry && !entry.ok ? <div className="mt-3">
      <Label htmlFor={noteId} className="text-base">Descreva o problema{noteRequired ? "" : " (opcional)"}</Label>
      <Textarea id={noteId} className="mt-2" rows={3} value={entry.note ?? ""} onChange={onNote} />
    </div> : null}
  </li>;
}

/** Apontamentos de O.S.: OK / Não OK por apontamento, descrição quando exigida e apontamento livre quando permitido. */
export function AppointmentsField({ item, answer, onChange }: FieldProps) {
  const value = readAppointments(answer);
  const configured = item.config?.appointments ?? [];
  const configuredCodes = new Set(configured.map((entry) => entry.code));
  const dynamic = value.appointments.filter((entry) => !configuredCodes.has(entry.code));
  const [newName, setNewName] = useState("");
  const noteRequired = item.config?.note_required_on_nok === true;
  const update = (entries: AppointmentEntry[]) => onChange(write(item, entries, value.description));
  const setEntry = (code: string, label: string | undefined, patch: Partial<AppointmentEntry>) => {
    const existing = value.appointments.find((entry) => entry.code === code);
    const next: AppointmentEntry = { code, ...(label ? { label } : {}), ok: true, ...existing, ...patch };
    update(existing ? value.appointments.map((entry) => (entry.code === code ? next : entry)) : [...value.appointments, next]);
  };
  const addDynamic = () => {
    const name = newName.trim();
    if (!name) return;
    const used = new Set(value.appointments.map((entry) => entry.code));
    let n = dynamic.length + 1;
    while (used.has(`dyn_${n}`)) n += 1;
    update([...value.appointments, { code: `dyn_${n}`, label: name, ok: false }]);
    setNewName("");
  };
  return <div className="space-y-4">
    <ul className="space-y-3">
      {configured.map((def) => {
        const entry = value.appointments.find((candidate) => candidate.code === def.code);
        return <Row key={def.code} entry={entry} name={def.label} noteRequired={noteRequired} noteId={`${item.code}-${def.code}-note`}
          onOk={(ok) => setEntry(def.code, undefined, { ok, ...(ok ? { note: undefined } : {}) })} onNote={(note) => setEntry(def.code, undefined, { note })} />;
      })}
      {dynamic.map((entry) => <Row key={entry.code} entry={entry} name={entry.label ?? entry.code} noteRequired={noteRequired} noteId={`${item.code}-${entry.code}-note`}
        onOk={(ok) => setEntry(entry.code, entry.label, { ok })} onNote={(note) => setEntry(entry.code, entry.label, { note })}
        onRemove={() => update(value.appointments.filter((candidate) => candidate.code !== entry.code))} />)}
    </ul>
    {item.config?.allow_dynamic_appointments ? <div>
      <Label htmlFor={`${item.code}-new`} className="text-base">Outro problema que não está na lista</Label>
      <div className="mt-2 flex gap-2">
        <Input id={`${item.code}-new`} value={newName} placeholder="Nome do problema" className="h-14 flex-1 text-base" onChange={(event) => setNewName(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addDynamic(); } }} />
        <Button type="button" variant="outline" className="h-14" disabled={!newName.trim()} onClick={addDynamic}><Plus aria-hidden="true" />Adicionar</Button>
      </div>
    </div> : null}
    {item.config?.description_enabled ? <div>
      <Label htmlFor={`${item.code}-desc`} className="text-base">Descrição geral <span className="font-normal text-muted-foreground">(opcional)</span></Label>
      <Textarea id={`${item.code}-desc`} className="mt-2" rows={3} value={value.description ?? ""} onChange={(text) => onChange(write(item, value.appointments, text))} />
    </div> : null}
  </div>;
}
