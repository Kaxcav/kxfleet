import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Checkbox, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "ui";
import { partsApi, type PartCatalogItem } from "../../../lib/ops/parts-api";
import { notify } from "../../shared/notify";
import { ErrorState } from "../../shared/states";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { partsKey } from "./pecas-data";
import {
  buildPartBody, canOfferPartDelete, canSaveColumns, describeUsage, emptyPartForm, PART_COLUMNS, partErrorText, partToForm,
  selectAllColumns, toggleColumn, validatePartForm, type ColumnId, type PartForm,
} from "./pecas-logic";

/** Adicionar Peça (part indefinido) ou Editar Peça. */
export function PartFormDialog(props: { open: boolean; onOpenChange(open: boolean): void; part?: PartCatalogItem; tenantId: string }) {
  return props.open ? <PartFormInner {...props} /> : null;
}

function PartFormInner({ onOpenChange, part, tenantId }: { onOpenChange(open: boolean): void; part?: PartCatalogItem; tenantId: string }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<PartForm>(() => (part ? partToForm(part) : emptyPartForm()));
  const [error, setError] = useState<string | undefined>();
  const save = useMutation({
    mutationFn: () => {
      const body = buildPartBody(form);
      return part ? partsApi.updatePart(part.id, body) : partsApi.createPart(body);
    },
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: partsKey(tenantId) });
      onOpenChange(false);
      notify.success(part ? `Peça ${saved.name} atualizada.` : `Peça ${saved.name} cadastrada.`);
    },
    onError: (err) => {
      const msg = partErrorText(err, "Não foi possível salvar a peça.");
      setError(msg);
      notify.errorText(msg);
    },
  });
  const set = <K extends keyof PartForm>(key: K, value: PartForm[K]) => {
    setError(undefined);
    setForm((current) => ({ ...current, [key]: value }));
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const problem = validatePartForm(form);
    setError(problem);
    if (!problem) save.mutate();
  };
  return (
    <Dialog open onOpenChange={(next) => { if (!save.isPending) onOpenChange(next); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <form onSubmit={submit} className="space-y-4" noValidate>
          <DialogHeader>
            <DialogTitle>{part ? "Editar Peça" : "Adicionar Peça"}</DialogTitle>
            <DialogDescription>{part ? "Mude os dados da peça do catálogo." : "Cadastre uma peça no catálogo da empresa."}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <div><Label htmlFor="pf-sku">Código (SKU) (obrigatório)</Label><Input id="pf-sku" className="mt-2" value={form.sku} onChange={(e) => set("sku", e.target.value)} /></div>
            <div><Label htmlFor="pf-name">Nome (obrigatório)</Label><Input id="pf-name" className="mt-2" value={form.name} onChange={(e) => set("name", e.target.value)} /></div>
            <div><Label htmlFor="pf-category">Categoria</Label><Input id="pf-category" className="mt-2" value={form.category} onChange={(e) => set("category", e.target.value)} /></div>
            <div><Label htmlFor="pf-brand">Marca</Label><Input id="pf-brand" className="mt-2" value={form.brand} onChange={(e) => set("brand", e.target.value)} /></div>
            <div><Label htmlFor="pf-cost">Custo unitário (R$)</Label><Input id="pf-cost" inputMode="decimal" className="mt-2" value={form.unit_cost} onChange={(e) => set("unit_cost", e.target.value)} /></div>
            <div><Label htmlFor="pf-sla">Prazo de entrega (horas)</Label><Input id="pf-sla" inputMode="numeric" className="mt-2" value={form.sla_hours} onChange={(e) => set("sla_hours", e.target.value)} /></div>
            <div><Label htmlFor="pf-supplier">Fornecedor</Label><Input id="pf-supplier" className="mt-2" value={form.supplier_name} onChange={(e) => set("supplier_name", e.target.value)} /></div>
            <div>
              <Label htmlFor="pf-abc">Curva da peça</Label>
              <Select value={form.abc_curve} onValueChange={(value) => set("abc_curve", value as PartForm["abc_curve"])}>
                <SelectTrigger id="pf-abc" className="mt-2 w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="A">Curva A (pesa mais no custo)</SelectItem>
                  <SelectItem value="B">Curva B</SelectItem>
                  <SelectItem value="C">Curva C</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="sm:col-span-2"><Label htmlFor="pf-nc">Código da categoria de problema</Label><Input id="pf-nc" className="mt-2" value={form.nc_category_code} onChange={(e) => set("nc_category_code", e.target.value)} /></div>
          </div>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={save.isPending}>Cancelar</Button>
            <Button type="submit" disabled={save.isPending}>{save.isPending ? "Salvando..." : "Salvar peça"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Configurar Colunas: "Campos de peças" | "Colunas escolhidas". */
export function ColumnsDialog(props: { open: boolean; onOpenChange(open: boolean): void; columns: readonly ColumnId[]; onSave(columns: ColumnId[]): void }) {
  return props.open ? <ColumnsInner {...props} /> : null;
}

function ColumnsInner({ onOpenChange, columns, onSave }: { open: boolean; onOpenChange(open: boolean): void; columns: readonly ColumnId[]; onSave(columns: ColumnId[]): void }) {
  const [draft, setDraft] = useState<ColumnId[]>(() => [...columns]);
  const labelOf = (id: ColumnId) => PART_COLUMNS.find((column) => column.id === id)?.label ?? id;
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <form onSubmit={(event) => { event.preventDefault(); if (canSaveColumns(draft)) { onSave(draft); onOpenChange(false); } }} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Configurar Colunas</DialogTitle>
            <DialogDescription>Escolha as colunas que aparecem na tabela de peças. Essa escolha fica guardada neste navegador, só para você.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setDraft(selectAllColumns())}>Selecionar tudo</Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setDraft([])}>Limpar seleção</Button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <fieldset className="rounded-lg border p-3">
              <legend className="px-1 text-sm font-semibold">Campos de peças</legend>
              <ul className="space-y-2">
                {PART_COLUMNS.map((column) => (
                  <li key={column.id} className="flex items-center gap-2">
                    <Checkbox id={`col-${column.id}`} checked={draft.includes(column.id)} onCheckedChange={() => setDraft((current) => toggleColumn(current, column.id))} />
                    <Label htmlFor={`col-${column.id}`} className="font-normal">{column.label}</Label>
                  </li>
                ))}
              </ul>
            </fieldset>
            <section aria-labelledby="cols-chosen" className="rounded-lg border p-3">
              <h3 id="cols-chosen" className="px-1 text-sm font-semibold">Colunas escolhidas</h3>
              {draft.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Nenhuma coluna escolhida. Escolha ao menos uma para salvar.</p> : <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">{draft.map((id) => <li key={id}>{labelOf(id)}</li>)}</ol>}
            </section>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
            <Button type="submit" disabled={!canSaveColumns(draft)}>Salvar colunas</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Excluir peça: consulta o uso antes; se em uso, explica e não oferece excluir. */
export function DeletePartDialog({ part, onClose, tenantId }: { part?: PartCatalogItem; onClose(): void; tenantId: string }) {
  const queryClient = useQueryClient();
  const partId = part?.id ?? "";
  const usage = useQuery({
    queryKey: ["pecas", tenantId, "uso", partId],
    enabled: part !== undefined,
    gcTime: 0,
    retry: false,
    queryFn: () => partsApi.partUsage(partId),
  });
  const remove = useMutation({
    mutationFn: () => partsApi.deletePart(partId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: partsKey(tenantId) });
      notify.success(`Peça ${part?.name ?? ""} excluída.`);
      onClose();
    },
    onError: (err) => notify.error(err, "Não foi possível excluir a peça."),
  });
  if (!part) return null;
  if (usage.data && canOfferPartDelete(usage.data)) {
    return <ConfirmDialog open onOpenChange={(open) => { if (!open) onClose(); }} title="Excluir peça" description={<>A peça <strong>{part.name}</strong> será removida do catálogo. Essa ação não pode ser desfeita.</>} confirmLabel="Excluir peça" pending={remove.isPending} onConfirm={() => remove.mutate()} />;
  }
  const lines = usage.data ? describeUsage(usage.data) : [];
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Excluir peça</DialogTitle>
          <DialogDescription>{usage.isPending ? "Verificando se a peça está em uso..." : usage.error ? "Não foi possível verificar o uso da peça." : <>Não dá para excluir <strong>{part.name}</strong>, porque ela está em uso.</>}</DialogDescription>
        </DialogHeader>
        {usage.error ? <ErrorState error={usage.error} onRetry={() => void usage.refetch()} /> : null}
        {lines.length > 0 ? <div><p className="text-sm">Esta peça é usada em:</p><ul className="mt-2 list-disc pl-5 text-sm">{lines.map((line) => <li key={line}>{line}</li>)}</ul><p className="mt-3 text-sm text-muted-foreground">Retire a peça desses lugares para poder excluí-la.</p></div> : null}
        <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Fechar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
