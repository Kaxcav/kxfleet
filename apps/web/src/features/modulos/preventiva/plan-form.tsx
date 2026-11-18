import { useId, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Plus, Trash2, X } from "lucide-react";
import { Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Switch } from "ui";
import { preventiveApi, type CatalogPart, type IntervalUnit, type Plan, type VehicleKind } from "../../../lib/ops/preventive-api";
import { notify } from "../../shared/notify";
import {
  buildPlanBody, emptyCategory, emptyItem, emptyPlanForm, errorText, freeUnits, INTERVAL_COLORS, normalize, planToForm, UNIT_LABELS,
  validatePlanForm, VEHICLE_KIND_LABELS, type CategoryForm, type ItemForm, type PlanForm,
} from "./logic";
import { Field, FormErrors, PLANS_KEY, selectClass, textareaClass } from "./shared";

function PartPicker({ chosen, onPick }: { chosen: string[]; onPick(part: CatalogPart): void }) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const catalog = useQuery({ queryKey: ["preventiva-catalogo-pecas"], queryFn: preventiveApi.listCatalogParts, enabled: open, staleTime: 60_000 });
  const matches = (catalog.data ?? [])
    .filter((part) => !chosen.includes(part.id) && (term === "" || normalize(`${part.sku} ${part.name}`).includes(normalize(term))))
    .slice(0, 8);
  return (
    <div className="space-y-2">
      <Button type="button" size="xs" variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}><Plus aria-hidden="true" />Peça</Button>
      {open ? (
        <div className="space-y-2 rounded-md border p-2">
          <Input aria-label="Buscar peça no catálogo" placeholder="Buscar peça no catálogo" value={term} onChange={(event) => setTerm(event.target.value)} />
          {catalog.isPending ? <p role="status" className="text-sm text-muted-foreground">Carregando o catálogo…</p> : null}
          {catalog.isError ? <p role="alert" className="text-sm text-destructive">Não foi possível carregar o catálogo de peças.</p> : null}
          {catalog.data && catalog.data.length === 0 ? <p className="text-sm text-muted-foreground">O catálogo de peças está vazio. Cadastre peças no módulo Peças.</p> : null}
          {catalog.data && catalog.data.length > 0 && matches.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma peça encontrada.</p> : null}
          <ul className="space-y-1">
            {matches.map((part) => (
              <li key={part.id}>
                <Button type="button" size="sm" variant="ghost" className="w-full justify-start" onClick={() => { onPick(part); setOpen(false); setTerm(""); }}>
                  {part.sku} — {part.name}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function ItemEditor({ item, index, onChange, onRemove }: { item: ItemForm; index: number; onChange(next: ItemForm): void; onRemove(): void }) {
  const id = useId();
  return (
    <div className="space-y-3 rounded-md border bg-background p-3">
      <div className="grid gap-3 md:grid-cols-[8rem_1fr]">
        <Field label="Código" htmlFor={`${id}-c`}><Input id={`${id}-c`} value={item.code} onChange={(event) => onChange({ ...item, code: event.target.value })} /></Field>
        <Field label="Apontamento" htmlFor={`${id}-n`}><Input id={`${id}-n`} value={item.name} onChange={(event) => onChange({ ...item, name: event.target.value })} /></Field>
      </div>
      <Field label="Descrição do apontamento" htmlFor={`${id}-d`}>
        <textarea id={`${id}-d`} className={textareaClass} value={item.description} onChange={(event) => onChange({ ...item, description: event.target.value })} />
      </Field>
      <div>
        <p className="mb-1 text-sm font-medium">Peça(s)</p>
        {item.parts.length > 0 ? (
          <ul className="mb-2 flex flex-wrap gap-2">
            {item.parts.map((part) => (
              <li key={part.part_id} className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs">
                {part.sku ? `${part.sku} — ` : ""}{part.name ?? "Peça"}
                <button type="button" aria-label={`Remover peça ${part.name ?? ""}`} className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => onChange({ ...item, parts: item.parts.filter((other) => other.part_id !== part.part_id) })}><X className="size-3" aria-hidden="true" /></button>
              </li>
            ))}
          </ul>
        ) : null}
        <PartPicker chosen={item.parts.map((part) => part.part_id)} onPick={(part) => onChange({ ...item, parts: [...item.parts, { part_id: part.id, name: part.name, sku: part.sku }] })} />
      </div>
      <div className="flex flex-wrap items-center gap-6">
        <label className="flex items-center gap-2 text-sm"><Checkbox checked={item.critical} onCheckedChange={(value) => onChange({ ...item, critical: value === true })} />Crítico</label>
        <label className="flex items-center gap-2 text-sm"><Checkbox checked={item.mandatory} onCheckedChange={(value) => onChange({ ...item, mandatory: value === true })} />Obrigatório</label>
        <Button type="button" size="sm" variant="ghost" className="ml-auto" onClick={onRemove}><Trash2 aria-hidden="true" />Remover apontamento {index + 1}</Button>
      </div>
    </div>
  );
}

function CategoryEditor({ category, onChange, onCopy, onRemove }: { category: CategoryForm; onChange(next: CategoryForm): void; onCopy(): void; onRemove(): void }) {
  const id = useId();
  return (
    <div className="space-y-3 rounded-lg border bg-muted/30 p-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-48 flex-1"><Field label="Nome da categoria" htmlFor={`${id}-n`}><Input id={`${id}-n`} value={category.name} onChange={(event) => onChange({ ...category, name: event.target.value })} /></Field></div>
        <Button type="button" size="sm" variant="outline" onClick={onCopy}><Copy aria-hidden="true" />Copiar</Button>
        <Button type="button" size="sm" variant="outline" onClick={onRemove}><Trash2 aria-hidden="true" />Excluir categoria</Button>
      </div>
      {category.items.map((item, index) => (
        <ItemEditor key={index} item={item} index={index}
          onChange={(next) => onChange({ ...category, items: category.items.map((other, position) => (position === index ? next : other)) })}
          onRemove={() => onChange({ ...category, items: category.items.filter((_, position) => position !== index) })} />
      ))}
      <Button type="button" size="sm" variant="outline" onClick={() => onChange({ ...category, items: [...category.items, emptyItem()] })}><Plus aria-hidden="true" />Adicionar apontamento</Button>
    </div>
  );
}

function PlanFormBody({ plan, onClose }: { plan: Plan | null; onClose(): void }) {
  const queryClient = useQueryClient();
  const id = useId();
  const [form, setForm] = useState<PlanForm>(() => (plan ? planToForm(plan) : emptyPlanForm()));
  const [errors, setErrors] = useState<string[]>([]);
  const save = useMutation({
    mutationFn: () => {
      const body = buildPlanBody(form);
      return plan ? preventiveApi.updatePlan(plan.id, body) : preventiveApi.createPlan(body);
    },
    onSuccess: (saved) => {
      notify.success(plan ? `Plano ${saved.name} atualizado.` : `Plano ${saved.name} criado.`);
      void queryClient.invalidateQueries({ queryKey: [PLANS_KEY] });
      void queryClient.invalidateQueries({ queryKey: ["preventiva-visao"] });
      onClose();
    },
    onError: (error) => setErrors([errorText(error, "Não foi possível salvar o plano.")]),
  });
  const patch = (next: Partial<PlanForm>) => { setForm((current) => ({ ...current, ...next })); setErrors([]); };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const found = validatePlanForm(form);
    setErrors(found);
    if (found.length === 0) save.mutate();
  };
  return (
    <form onSubmit={submit} className="space-y-5">
      <DialogHeader>
        <DialogTitle>{plan ? "Editar Plano de Preventiva" : "Novo Plano de Preventiva"}</DialogTitle>
        <DialogDescription>Defina quando a preventiva vence e o que precisa ser feito.</DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Nome do plano" htmlFor={`${id}-nome`}><Input id={`${id}-nome`} value={form.name} onChange={(event) => patch({ name: event.target.value })} /></Field>
        <Field label="Tipo de ativo" htmlFor={`${id}-tipo`}>
          <select id={`${id}-tipo`} className={selectClass} value={form.vehicle_kind} onChange={(event) => patch({ vehicle_kind: event.target.value as VehicleKind })}>
            {(Object.keys(VEHICLE_KIND_LABELS) as VehicleKind[]).map((kind) => <option key={kind} value={kind}>{VEHICLE_KIND_LABELS[kind]}</option>)}
          </select>
        </Field>
        <Field label="Descrição" htmlFor={`${id}-desc`}>
          <textarea id={`${id}-desc`} className={textareaClass} value={form.description} onChange={(event) => patch({ description: event.target.value })} />
        </Field>
        <Field label="Modelo de ativo (opcional)" htmlFor={`${id}-modelo`} hint="Deixe em branco para valer para todos os modelos.">
          <Input id={`${id}-modelo`} value={form.brand_model} onChange={(event) => patch({ brand_model: event.target.value })} />
        </Field>
      </div>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">Intervalo</legend>
        {form.intervals.map((interval, index) => (
          <div key={index} className="flex flex-wrap items-end gap-2">
            <Field label="Valor" htmlFor={`${id}-v${index}`}>
              <Input id={`${id}-v${index}`} inputMode="decimal" className="w-32" value={interval.value}
                onChange={(event) => patch({ intervals: form.intervals.map((other, position) => (position === index ? { ...other, value: event.target.value } : other)) })} />
            </Field>
            <Field label="Unidade" htmlFor={`${id}-u${index}`}>
              <select id={`${id}-u${index}`} className={`${selectClass} w-32`} value={interval.unit}
                onChange={(event) => patch({ intervals: form.intervals.map((other, position) => (position === index ? { ...other, unit: event.target.value as IntervalUnit } : other)) })}>
                {[interval.unit, ...freeUnits(form.intervals, index)].map((unit) => <option key={unit} value={unit}>{UNIT_LABELS[unit]}</option>)}
              </select>
            </Field>
            <Button type="button" size="sm" variant="ghost" onClick={() => patch({ intervals: form.intervals.filter((_, position) => position !== index) })}>
              <Trash2 aria-hidden="true" />Remover intervalo
            </Button>
          </div>
        ))}
        {freeUnits(form.intervals).length > 0 ? (
          <Button type="button" size="sm" variant="outline" onClick={() => patch({ intervals: [...form.intervals, { unit: freeUnits(form.intervals)[0] ?? "km", value: "" }] })}>
            <Plus aria-hidden="true" />Adicionar outro intervalo
          </Button>
        ) : null}
        <div className="flex flex-wrap items-center gap-6">
          <label className="flex items-center gap-2 text-sm"><Switch checked={form.recurrent} onCheckedChange={(value) => patch({ recurrent: value })} />Recorrente</label>
          <div role="radiogroup" aria-label="Cor do intervalo" className="flex items-center gap-2">
            <span className="text-sm">Cor do intervalo</span>
            <button type="button" role="radio" aria-checked={form.interval_color === ""} onClick={() => patch({ interval_color: "" })}
              className={`rounded-md border px-2 py-0.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring ${form.interval_color === "" ? "ring-2 ring-primary" : ""}`}>Sem cor</button>
            {INTERVAL_COLORS.map((color) => (
              <button key={color} type="button" role="radio" aria-checked={form.interval_color === color} aria-label={`Cor ${color}`} onClick={() => patch({ interval_color: color })}
                className={`size-6 rounded-full border outline-none focus-visible:ring-2 focus-visible:ring-ring ${form.interval_color === color ? "ring-2 ring-primary ring-offset-2" : ""}`} style={{ backgroundColor: color }} />
            ))}
          </div>
        </div>
      </fieldset>

      <section className="space-y-3" aria-label="Categorias">
        <h3 className="text-sm font-semibold">Categorias</h3>
        {form.categories.map((category, index) => (
          <CategoryEditor key={index} category={category}
            onChange={(next) => patch({ categories: form.categories.map((other, position) => (position === index ? next : other)) })}
            onCopy={() => patch({ categories: [...form.categories.slice(0, index + 1), { name: category.name ? `${category.name} (cópia)` : "", items: category.items.map((item) => ({ ...item, id: undefined, parts: item.parts.map((part) => ({ ...part })) })) }, ...form.categories.slice(index + 1)] })}
            onRemove={() => patch({ categories: form.categories.filter((_, position) => position !== index) })} />
        ))}
        <Button type="button" size="sm" variant="outline" onClick={() => patch({ categories: [...form.categories, emptyCategory()] })}><Plus aria-hidden="true" />Adicionar categoria</Button>
      </section>

      <FormErrors errors={errors} />
      <DialogFooter className="gap-2 sm:gap-2">
        <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>Cancelar</Button>
        <Button type="submit" disabled={save.isPending}>{save.isPending ? "Salvando…" : "Salvar alterações"}</Button>
      </DialogFooter>
    </form>
  );
}

/** `plan` = null abre o formulário de plano novo. */
export function PlanFormDialog({ open, plan, onClose }: { open: boolean; plan: Plan | null; onClose(): void }) {
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
        {open ? <PlanFormBody plan={plan} onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}
