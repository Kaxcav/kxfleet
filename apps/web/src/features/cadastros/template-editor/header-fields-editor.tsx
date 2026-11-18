import { Plus, Trash2 } from "lucide-react";
import { Button, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch } from "ui";
import { slugify } from "./item-type-meta";
import { newHeaderField, patchHeaderField, type HeaderFieldDef } from "./settings";

interface HeaderFieldsEditorProps {
  idPrefix: string;
  fields: HeaderFieldDef[];
  disabled: boolean;
  onChange(fields: HeaderFieldDef[]): void;
}

/** Campos de cabeçalho: respondidos antes do primeiro item (texto livre ou lista). */
export function HeaderFieldsEditor({ idPrefix, fields, disabled, onChange }: HeaderFieldsEditorProps) {
  const patchAt = (index: number, patch: Partial<HeaderFieldDef>) => onChange(fields.map((field, i) => (i === index ? patchHeaderField(field, patch) : field)));
  const changeLabel = (index: number, label: string) => {
    const current = fields[index];
    if (!current) return;
    // O código acompanha o rótulo enquanto não foi editado à mão.
    const follows = current.code === "" || current.code === slugify(current.label);
    patchAt(index, follows ? { label, code: slugify(label) } : { label });
  };
  return <fieldset className="rounded-md border p-3">
    <legend className="px-1 text-sm font-medium">Campos de cabeçalho</legend>
    <p className="mb-3 text-xs text-muted-foreground">Perguntas feitas antes do primeiro item da vistoria (ex.: motorista, número do contrato).</p>
    {fields.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum campo de cabeçalho.</p> : null}
    <div className="space-y-3">
      {fields.map((field, index) => {
        const base = `${idPrefix}-${index}`;
        const choice = field.choice_list === true;
        const options = field.options ?? [];
        return <div key={index} className="rounded-md border bg-muted/30 p-3">
          <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_12rem_auto_auto]">
            <div><Label htmlFor={`${base}-label`} className="text-xs">Rótulo</Label><Input id={`${base}-label`} className="mt-1 h-8" disabled={disabled} value={field.label} onChange={(event) => changeLabel(index, event.target.value)} placeholder="Ex.: Número do contrato" /></div>
            <div><Label htmlFor={`${base}-code`} className="text-xs">Código</Label><Input id={`${base}-code`} className="mt-1 h-8 font-mono text-xs" disabled={disabled} value={field.code} onChange={(event) => patchAt(index, { code: event.target.value })} placeholder="numero_contrato" /></div>
            <div>
              <Label htmlFor={`${base}-kind`} className="text-xs">Tipo de resposta</Label>
              <Select value={choice ? "list" : "text"} disabled={disabled} onValueChange={(value) => patchAt(index, value === "list" ? { choice_list: true, options: options.length > 0 ? options : [""] } : { choice_list: undefined, options: undefined })}>
                <SelectTrigger id={`${base}-kind`} className="mt-1 h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="text">Texto livre</SelectItem><SelectItem value="list">Lista de opções</SelectItem></SelectContent>
              </Select>
            </div>
            <label className="flex items-center gap-2 pb-1 text-xs"><Switch checked={field.required !== false} disabled={disabled} onCheckedChange={(required) => patchAt(index, { required: required ? undefined : false })} />Obrigatório</label>
            <Button type="button" variant="ghost" size="icon" aria-label={`Remover campo de cabeçalho ${field.label || field.code || index + 1}`} disabled={disabled} onClick={() => onChange(fields.filter((_, i) => i !== index))}><Trash2 aria-hidden="true" /></Button>
          </div>
          {choice ? <div className="mt-3 space-y-2">
            {options.map((option, optionIndex) => <div key={optionIndex} className="flex items-center gap-2">
              <Label htmlFor={`${base}-opt-${optionIndex}`} className="sr-only">Opção {optionIndex + 1}</Label>
              <Input id={`${base}-opt-${optionIndex}`} className="h-8" disabled={disabled} value={option} placeholder={`Opção ${optionIndex + 1}`} onChange={(event) => patchAt(index, { options: options.map((value, i) => (i === optionIndex ? event.target.value : value)) })} />
              <Button type="button" variant="ghost" size="icon" aria-label={`Remover opção ${option || optionIndex + 1} de ${field.label || field.code || "campo"}`} disabled={disabled} onClick={() => patchAt(index, { options: options.filter((_, i) => i !== optionIndex) })}><Trash2 aria-hidden="true" /></Button>
            </div>)}
            <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => patchAt(index, { options: [...options, ""] })}><Plus aria-hidden="true" />Adicionar opção</Button>
          </div> : null}
        </div>;
      })}
    </div>
    <Button type="button" size="sm" variant="outline" className="mt-3" disabled={disabled} onClick={() => onChange([...fields, newHeaderField()])}><Plus aria-hidden="true" />Adicionar campo</Button>
  </fieldset>;
}
