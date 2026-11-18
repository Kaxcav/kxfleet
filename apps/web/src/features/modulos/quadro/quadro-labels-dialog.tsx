/** "Configurar etiquetas": criar, editar e excluir as etiquetas coloridas do quadro. */
import { useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { Badge, Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Input, Label } from "ui";
import type { BoardLabel } from "../../../lib/ops/boards-api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { notify } from "../../shared/notify";
import type { QuadroActions } from "./quadro-data";
import { COLOR_PALETTE, isHexColor } from "./quadro-logic";

export function ColorPicker({ id, value, onChange, label }: { id: string; value: string; onChange(color: string): void; label: string }) {
  return <fieldset className="mt-2">
    <legend className="sr-only">{label}</legend>
    <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label={label}>
      {COLOR_PALETTE.map((color) => <button
        key={color.value} type="button" role="radio" aria-checked={value.toLowerCase() === color.value} aria-label={color.name} title={color.name}
        onClick={() => onChange(color.value)}
        className={`size-7 rounded-full border-2 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 ${value.toLowerCase() === color.value ? "border-foreground" : "border-transparent"}`}
        style={{ backgroundColor: color.value }}
      />)}
      <input id={id} type="color" aria-label={`${label} (escolher outra)`} value={isHexColor(value) ? value : COLOR_PALETTE[0]?.value} onChange={(event) => onChange(event.target.value)} className="size-8 cursor-pointer rounded-md border bg-transparent p-0.5" />
    </div>
  </fieldset>;
}

export function LabelsDialog({ open, onOpenChange, labels, actions }: { open: boolean; onOpenChange(open: boolean): void; labels: BoardLabel[]; actions: QuadroActions }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [color, setColor] = useState(COLOR_PALETTE[5]?.value ?? "");
  const [removing, setRemoving] = useState<BoardLabel | null>(null);
  const reset = () => { setEditing(null); setName(""); setColor(COLOR_PALETTE[5]?.value ?? ""); };
  const submit = () => {
    const text = name.trim();
    if (!text) { notify.errorText("Escreva o nome da etiqueta."); return; }
    if (editing) actions.updateLabel.mutate({ id: editing, patch: { name: text, color } }, { onSuccess: () => { notify.success("Etiqueta salva."); reset(); } });
    else actions.createLabel.mutate({ name: text, color }, { onSuccess: () => { notify.success("Etiqueta criada."); reset(); } });
  };
  return <>
    <Dialog open={open} onOpenChange={(next) => { if (!next) reset(); onOpenChange(next); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>Configurar etiquetas</DialogTitle><DialogDescription>As etiquetas servem para marcar e filtrar os cartões do quadro.</DialogDescription></DialogHeader>
        {labels.length === 0 ? <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">Nenhuma etiqueta criada ainda.</p> : null}
        <ul className="space-y-2">
          {labels.map((label) => <li key={label.id} className="flex items-center justify-between gap-2 rounded-md border p-2">
            <Badge variant="outline" style={{ color: label.color, borderColor: label.color }}>{label.name}</Badge>
            <div className="flex gap-1">
              <Button type="button" variant="ghost" size="icon-sm" aria-label={`Editar a etiqueta ${label.name}`} onClick={() => { setEditing(label.id); setName(label.name); setColor(label.color); }}><Pencil aria-hidden="true" /></Button>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={`Excluir a etiqueta ${label.name}`} onClick={() => setRemoving(label)}><Trash2 aria-hidden="true" /></Button>
            </div>
          </li>)}
        </ul>
        <form className="space-y-3 border-t pt-4" onSubmit={(event) => { event.preventDefault(); submit(); }}>
          <h3 className="text-sm font-semibold">{editing ? "Editar etiqueta" : "Nova etiqueta"}</h3>
          <div><Label htmlFor="label-name">Nome da etiqueta</Label><Input id="label-name" className="mt-2" value={name} maxLength={40} onChange={(event) => setName(event.target.value)} /></div>
          <div><Label htmlFor="label-color">Cor da etiqueta</Label><ColorPicker id="label-color" value={color} onChange={setColor} label="Cor da etiqueta" /></div>
          <div className="flex gap-2">
            <Button type="submit" disabled={actions.createLabel.isPending || actions.updateLabel.isPending}>{editing ? "Salvar etiqueta" : "Criar etiqueta"}</Button>
            {editing ? <Button type="button" variant="outline" onClick={reset}>Cancelar edição</Button> : null}
          </div>
        </form>
      </DialogContent>
    </Dialog>
    {removing ? <ConfirmDialog open onOpenChange={(next) => { if (!next) setRemoving(null); }} title={`Excluir a etiqueta ${removing.name}?`} description="Ela será retirada de todos os cartões em que estiver. Isso não pode ser desfeito." confirmLabel="Excluir etiqueta" pending={actions.deleteLabel.isPending} onConfirm={() => actions.deleteLabel.mutate(removing.id, { onSettled: () => setRemoving(null) })} /> : null}
  </>;
}
