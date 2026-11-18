import { Lock, ShieldAlert } from "lucide-react";
import { Badge, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch } from "ui";
import { LGPD_CATEGORIES, type LgpdClassification } from "../../../lib/enterprise-lgpd";
import type { ItemCallbacks, ItemDef } from "./types";

interface LgpdBlockProps {
  itemId: string;
  def: ItemDef;
  disabled: boolean;
  callbacks: Pick<ItemCallbacks, "updateItem">;
}

export function LgpdBlock({ itemId, def, disabled, callbacks }: LgpdBlockProps) {
  const confidential = def.confidential === true;
  const classification = (def.classification as LgpdClassification | undefined) ?? "OPERATIONAL_SECRET";
  return <div className="flex flex-col gap-2 rounded-md border border-status-fail/30 bg-status-fail/10 p-3">
    <div className="flex items-center justify-between">
      <label htmlFor={`${itemId}-confidential`} className="flex items-center gap-2 font-semibold text-status-fail"><Lock className="size-4" aria-hidden="true" />Campo Sigiloso (Proteção LGPD)</label>
      <Switch id={`${itemId}-confidential`} checked={confidential} disabled={disabled} onCheckedChange={(checked) => callbacks.updateItem(itemId, checked ? { confidential: true, classification } : { confidential: undefined, classification: undefined })} />
    </div>
    {confidential ? <div className="mt-2 space-y-3">
      <Badge variant="outline" className="border-status-fail/30 bg-status-fail/10 text-xs text-status-fail"><ShieldAlert className="mr-1 size-3" aria-hidden="true" /> Cofre AES-256-GCM (k1) • Excluído de Exportações PDF/XLSX/CSV</Badge>
      <div>
        <Label htmlFor={`${itemId}-lgpd`} className="text-xs">Classificação Legal LGPD</Label>
        <Select value={classification} disabled={disabled} onValueChange={(value) => callbacks.updateItem(itemId, { classification: value as LgpdClassification })}>
          <SelectTrigger id={`${itemId}-lgpd`} className="mt-1 h-8 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>{Object.entries(LGPD_CATEGORIES).map(([key, category]) => <SelectItem key={key} value={key} className="text-xs">{category.label}</SelectItem>)}</SelectContent>
        </Select>
      </div>
    </div> : null}
  </div>;
}
