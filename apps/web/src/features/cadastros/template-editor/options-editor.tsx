import { Plus, Trash2 } from "lucide-react";
import { Button, Input, Label, Switch } from "ui";
import { JumpSelect } from "./jump-select";
import { applyPatch } from "./schema";
import { slugify, supportsOptionJump } from "./item-type-meta";
import type { ItemType, JumpTarget, OptionDef } from "./types";

interface OptionsEditorProps {
  itemId: string;
  itemType: ItemType;
  options: OptionDef[];
  targets: JumpTarget[];
  disabled: boolean;
  onChange(options: OptionDef[]): void;
}

function uniqueCode(base: string, others: string[]): string {
  if (!base || !others.includes(base)) return base;
  let n = 2;
  while (others.includes(`${base}_${n}`)) n += 1;
  return `${base}_${n}`;
}

export function OptionsEditor({ itemId, itemType, options, targets, disabled, onChange }: OptionsEditorProps) {
  const patchAt = (index: number, patch: Partial<OptionDef>) => onChange(options.map((option, i) => (i === index ? applyPatch(option, patch, { keepEmpty: ["code", "label"], dropFalse: true }) : option)));
  const changeLabel = (index: number, label: string) => {
    const current = options[index];
    if (!current) return;
    // O código acompanha o rótulo enquanto não foi editado à mão.
    const followsLabel = current.code === "" || current.code === slugify(current.label);
    const others = options.filter((_, i) => i !== index).map((option) => option.code);
    patchAt(index, followsLabel ? { label, code: uniqueCode(slugify(label), others) } : { label });
  };
  const add = () => onChange([...options, { code: "", label: "" }]);
  return <fieldset className="rounded-md border p-3">
    <legend className="px-1 text-sm font-medium">Opções de resposta</legend>
    {options.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma opção ainda.</p> : null}
    <div className="space-y-3">
      {options.map((option, index) => {
        const base = `${itemId}-opt-${index}`;
        return <div key={index} className="grid items-end gap-3 rounded-md border bg-muted/30 p-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto_1fr_auto]">
          <div><Label htmlFor={`${base}-label`} className="text-xs">Rótulo</Label><Input id={`${base}-label`} className="mt-1 h-8" disabled={disabled} value={option.label} onChange={(event) => changeLabel(index, event.target.value)} placeholder="Ex.: Aprovado" /></div>
          <div><Label htmlFor={`${base}-code`} className="text-xs">Código</Label><Input id={`${base}-code`} className="mt-1 h-8 font-mono text-xs" disabled={disabled} value={option.code} onChange={(event) => patchAt(index, { code: event.target.value })} placeholder="aprovado" /></div>
          <label className="flex items-center gap-2 pb-1 text-xs"><Switch checked={option.attention === true} disabled={disabled} onCheckedChange={(checked) => patchAt(index, { attention: checked })} />Marcar com atenção</label>
          {supportsOptionJump(itemType) ? <JumpSelect id={`${base}-jump`} label="Ir para" compact value={option.next_item_code} targets={targets} disabled={disabled} onChange={(next_item_code) => patchAt(index, { next_item_code })} /> : <span />}
          <Button type="button" variant="ghost" size="icon" aria-label={`Remover opção ${option.label || option.code || index + 1}`} disabled={disabled} onClick={() => onChange(options.filter((_, i) => i !== index))}><Trash2 aria-hidden="true" /></Button>
        </div>;
      })}
    </div>
    <Button type="button" size="sm" variant="outline" className="mt-3" disabled={disabled} onClick={add}><Plus aria-hidden="true" />Adicionar opção</Button>
  </fieldset>;
}
