import { useRef } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button, Input, Label, Switch } from "ui";
import { AdvancedCode } from "./advanced-code";
import { autoCodeFor } from "./codes";
import { JumpSelect } from "./jump-select";
import { applyPatch } from "./schema";
import { supportsOptionJump } from "./item-type-meta";
import type { ItemType, JumpTarget, OptionDef } from "./types";

interface OptionsEditorProps {
  itemId: string;
  itemType: ItemType;
  options: OptionDef[];
  targets: JumpTarget[];
  disabled: boolean;
  onChange(options: OptionDef[]): void;
}

export function OptionsEditor({ itemId, itemType, options, targets, disabled, onChange }: OptionsEditorProps) {
  // Nomes internos que já vinham salvos nunca mudam por causa do nome na tela.
  const locked = useRef<Set<string>>(new Set(options.map((option) => option.code).filter(Boolean)));
  const patchAt = (index: number, patch: Partial<OptionDef>) => onChange(options.map((option, i) => (i === index ? applyPatch(option, patch, { keepEmpty: ["code", "label"], dropFalse: true }) : option)));
  const changeLabel = (index: number, label: string) => {
    const current = options[index];
    if (!current) return;
    // O nome interno acompanha o nome na tela enquanto não foi editado à mão.
    const others = options.filter((_, i) => i !== index).map((option) => option.code);
    const code = autoCodeFor({ code: current.code, previousLabel: current.label, nextLabel: label, others, locked: locked.current });
    patchAt(index, code === undefined ? { label } : { label, code });
  };
  const add = () => onChange([...options, { code: "", label: "" }]);
  return <fieldset className="rounded-md border p-3">
    <legend className="px-1 text-sm font-medium">Opções de resposta</legend>
    {options.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma opção ainda.</p> : null}
    <div className="space-y-3">
      {options.map((option, index) => {
        const base = `${itemId}-opt-${index}`;
        return <div key={index} className="rounded-md border bg-muted/30 p-3">
          <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_auto_1fr_auto]">
            <div><Label htmlFor={`${base}-label`} className="text-xs">Nome na tela</Label><Input id={`${base}-label`} className="mt-1 h-8" disabled={disabled} value={option.label} onChange={(event) => changeLabel(index, event.target.value)} placeholder="Ex.: Aprovado" /></div>
            <label className="flex items-center gap-2 pb-1 text-xs"><Switch checked={option.attention === true} disabled={disabled} onCheckedChange={(checked) => patchAt(index, { attention: checked })} />Marcar com atenção</label>
            {supportsOptionJump(itemType) ? <JumpSelect id={`${base}-jump`} label="Ir para" compact value={option.next_item_code} targets={targets} disabled={disabled} onChange={(next_item_code) => patchAt(index, { next_item_code })} /> : <span />}
            <Button type="button" variant="ghost" size="icon" aria-label={`Remover opção ${option.label || option.code || index + 1}`} disabled={disabled} onClick={() => onChange(options.filter((_, i) => i !== index))}><Trash2 aria-hidden="true" /></Button>
          </div>
          <AdvancedCode compact id={`${base}-code`} value={option.code} disabled={disabled} placeholder="aprovado" onChange={(code) => patchAt(index, { code })} />
        </div>;
      })}
    </div>
    <Button type="button" size="sm" variant="outline" className="mt-3" disabled={disabled} onClick={add}><Plus aria-hidden="true" />Adicionar opção</Button>
  </fieldset>;
}
