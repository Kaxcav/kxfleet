import { Lock } from "lucide-react";
import { Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch } from "ui";
import type { LgpdClassification } from "../../../lib/enterprise-lgpd";
import type { ItemCallbacks, ItemDef } from "./types";

interface LgpdBlockProps {
  itemId: string;
  def: ItemDef;
  disabled: boolean;
  callbacks: Pick<ItemCallbacks, "updateItem">;
}

/** Tipos de dado protegido em linguagem comum (o valor gravado segue sendo a classificação da API). */
export const DATA_KINDS: { value: LgpdClassification; label: string }[] = [
  { value: "PII_ART5", label: "Dado pessoal (CPF, CNH, telefone, endereço)" },
  { value: "SENSITIVE_ART11", label: "Dado de saúde ou outro dado pessoal sensível" },
  { value: "OPERATIONAL_SECRET", label: "Outro dado interno da empresa" },
];

export function LgpdBlock({ itemId, def, disabled, callbacks }: LgpdBlockProps) {
  const confidential = def.confidential === true;
  const classification = (def.classification as LgpdClassification | undefined) ?? "OPERATIONAL_SECRET";
  return <div className="flex flex-col gap-2 rounded-md border border-status-fail/30 bg-status-fail/10 p-3">
    <div className="flex items-center justify-between">
      <label htmlFor={`${itemId}-confidential`} className="flex items-center gap-2 font-semibold text-status-fail"><Lock className="size-4" aria-hidden="true" />Dado protegido</label>
      <Switch id={`${itemId}-confidential`} checked={confidential} disabled={disabled} onCheckedChange={(checked) => callbacks.updateItem(itemId, checked ? { confidential: true, classification } : { confidential: undefined, classification: undefined })} />
    </div>
    {confidential ? <div className="mt-2 space-y-3">
      <p className="text-xs text-status-fail">Só quem tiver permissão vê este dado, e ele não sai nas exportações.</p>
      <div>
        <Label htmlFor={`${itemId}-lgpd`} className="text-xs">Tipo de dado</Label>
        <Select value={classification} disabled={disabled} onValueChange={(value) => callbacks.updateItem(itemId, { classification: value as LgpdClassification })}>
          <SelectTrigger id={`${itemId}-lgpd`} className="mt-1 h-8 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>{DATA_KINDS.map((kind) => <SelectItem key={kind.value} value={kind.value} className="text-xs">{kind.label}</SelectItem>)}</SelectContent>
        </Select>
      </div>
    </div> : null}
  </div>;
}
