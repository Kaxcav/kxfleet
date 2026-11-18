import { Trash2 } from "lucide-react";
import { Button, Checkbox, Input, Label } from "ui";
import { newRow, rowGross, type RowDraft } from "./logic";
import { formatCents } from "./money";
import type { Limits } from "./types";

interface Props {
  idPrefix: string;
  parts: RowDraft[];
  services: RowDraft[];
  limits: Limits;
  disabled?: boolean;
  onChange(next: { parts: RowDraft[]; services: RowDraft[] }): void;
}

const FIELD = "mt-1 h-12 text-base";

function RowCard({ id, kind, row, index, limits, disabled, onPatch, onRemove }: {
  id: string; kind: "part" | "service"; row: RowDraft; index: number; limits: Limits; disabled?: boolean;
  onPatch(change: Partial<RowDraft>): void; onRemove(): void;
}) {
  const noun = kind === "part" ? "Peça" : "Serviço";
  return <li className="rounded-xl border bg-background p-3">
    <div className="flex items-center justify-between gap-2">
      <p className="text-base font-semibold">{noun} {index + 1}</p>
      <Button type="button" variant="ghost" className="h-11" disabled={disabled} onClick={onRemove} aria-label={`Remover ${noun.toLowerCase()} ${index + 1}`}><Trash2 aria-hidden="true" />Remover</Button>
    </div>
    <div className="mt-2 grid gap-3">
      <div><Label htmlFor={`${id}-d`} className="text-base">{kind === "part" ? "Peça" : "Serviço"}</Label>
        <Input id={`${id}-d`} className={FIELD} disabled={disabled} maxLength={limits.description} value={row.description} onChange={(event) => onPatch({ description: event.target.value })} /></div>
      {kind === "part" ? <div><Label htmlFor={`${id}-b`} className="text-base">Marca</Label>
        <Input id={`${id}-b`} className={FIELD} disabled={disabled} maxLength={limits.brand} value={row.brand} onChange={(event) => onPatch({ brand: event.target.value })} /></div> : null}
      <div className="grid grid-cols-2 gap-3">
        {kind === "part" ? <div><Label htmlFor={`${id}-q`} className="text-base">Qtd</Label>
          <Input id={`${id}-q`} className={FIELD} inputMode="numeric" disabled={disabled} value={row.quantity} onChange={(event) => onPatch({ quantity: event.target.value.replace(/\D/g, "").slice(0, 4) })} /></div> : null}
        <div className={kind === "part" ? "" : "col-span-2"}><Label htmlFor={`${id}-v`} className="text-base">Valor unit.</Label>
          <Input id={`${id}-v`} className={FIELD} inputMode="decimal" placeholder="0,00" disabled={disabled || row.noCharge} value={row.noCharge ? "" : row.unitPrice} onChange={(event) => onPatch({ unitPrice: event.target.value.replace(/[^\d.,]/g, "") })} /></div>
      </div>
      <Label className="flex min-h-11 items-center gap-3 text-base font-normal">
        <Checkbox className="size-6" checked={row.noCharge} disabled={disabled} onCheckedChange={(checked) => onPatch({ noCharge: checked === true, unitPrice: checked === true ? "" : row.unitPrice })} />Sem custo
      </Label>
      <p className="text-base">Total: <strong className="font-mono">{row.noCharge ? "Sem custo" : formatCents(rowGross(row, kind))}</strong></p>
    </div>
  </li>;
}

/** Peças e serviços de um problema: `+ Peça` / `+ Serviço`, com Peça, Marca, Qtd, Valor unit., Total e Sem custo. */
export function RowsEditor({ idPrefix, parts, services, limits, disabled, onChange }: Props) {
  const patchList = (list: RowDraft[], key: string, change: Partial<RowDraft>) => list.map((row) => (row.key === key ? { ...row, ...change } : row));
  return <div className="space-y-3">
    {parts.length > 0 ? <ul className="space-y-3" aria-label="Peças">{parts.map((row, index) => <RowCard key={row.key} id={`${idPrefix}-p${row.key}`} kind="part" row={row} index={index} limits={limits} disabled={disabled}
      onPatch={(change) => onChange({ parts: patchList(parts, row.key, change), services })} onRemove={() => onChange({ parts: parts.filter((other) => other.key !== row.key), services })} />)}</ul> : null}
    {services.length > 0 ? <ul className="space-y-3" aria-label="Serviços">{services.map((row, index) => <RowCard key={row.key} id={`${idPrefix}-s${row.key}`} kind="service" row={row} index={index} limits={limits} disabled={disabled}
      onPatch={(change) => onChange({ parts, services: patchList(services, row.key, change) })} onRemove={() => onChange({ parts, services: services.filter((other) => other.key !== row.key) })} />)}</ul> : null}
    <div className="grid grid-cols-2 gap-3">
      <Button type="button" variant="outline" className="h-14 text-base" disabled={disabled || parts.length >= limits.items_per_kind} onClick={() => onChange({ parts: [...parts, newRow()], services })}>+ Peça</Button>
      <Button type="button" variant="outline" className="h-14 text-base" disabled={disabled || services.length >= limits.items_per_kind} onClick={() => onChange({ parts, services: [...services, newRow()] })}>+ Serviço</Button>
    </div>
  </div>;
}
