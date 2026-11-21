import { useState, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Alert, AlertDescription, Badge, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "ui";
import { stockApi, type StockApplication, type StockItemDetail, type StockLookups, type StockPartKind } from "../../../lib/ops/stock-api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { friendlyError, UserError } from "../../shared/errors";
import { notify } from "../../shared/notify";
import { ErrorState } from "../../shared/states";
import { plural } from "../../shared/labels";
import { formatCurrency, formatPercent } from "../module-utils";
import { MovementFilesField, uploadStockMovementFiles } from "./movement-files-field";
import {
  APPLICATION_LABELS, parseQuantity, parseWholeNonNegative, PART_KIND_LABELS,
  validateEditStockItemNumbers, validateNewStockItemNumbers, validateStockWholeField,
} from "./stock-logic";
import { useStockKeys } from "./stock-queries";

function Shell({ title, description, onClose, children, footer }: { title: string; description: string; onClose(): void; children: ReactNode; footer: ReactNode }) {
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
      {children}
      <DialogFooter>{footer}</DialogFooter>
    </DialogContent>
  </Dialog>;
}

function Field({ id, label, children, wide }: { id: string; label: string; children: ReactNode; wide?: boolean }) {
  return <div className={wide ? "sm:col-span-2" : undefined}><Label htmlFor={id}>{label}</Label><div className="mt-2">{children}</div></div>;
}

function EnumSelect<T extends string>({ id, value, onChange, labels }: { id: string; value: T; onChange(v: T): void; labels: Record<T, string> }) {
  return <Select value={value} onValueChange={(v) => onChange(v as T)}><SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger><SelectContent>{(Object.keys(labels) as T[]).map((k) => <SelectItem key={k} value={k}>{labels[k]}</SelectItem>)}</SelectContent></Select>;
}

/** Novo item de estoque: peça do catálogo numa unidade, com o saldo inicial registrado como movimentação. */
export function NewItemDialog({ lookups, defaultUnitId, onClose }: { lookups: StockLookups; defaultUnitId?: string; onClose(): void }) {
  const keys = useStockKeys();
  const [partId, setPartId] = useState("");
  const [unitId, setUnitId] = useState(defaultUnitId ?? "");
  const [aisle, setAisle] = useState(""); const [shelf, setShelf] = useState(""); const [bin, setBin] = useState("");
  const [clientCode, setClientCode] = useState("");
  const [kind, setKind] = useState<StockPartKind>("new");
  const [application, setApplication] = useState<StockApplication>("both");
  const [minimum, setMinimum] = useState("0"); const [reorder, setReorder] = useState("0"); const [initial, setInitial] = useState("0");
  const [queuedFiles, setQueuedFiles] = useState<File[]>([]);
  const [submitError, setSubmitError] = useState<string | undefined>();

  const minimumError = validateStockWholeField(minimum, "O estoque mínimo");
  const reorderError = validateStockWholeField(reorder, "O ponto de reposição");
  const initialError = validateStockWholeField(initial, "O saldo inicial");
  const numberErrors = validateNewStockItemNumbers({ minimum, reorder, initial });
  const disabledReason = !partId ? "Selecione uma peça" : !unitId ? "Selecione a unidade" : numberErrors[0];
  const initialQty = parseWholeNonNegative(initial);

  const create = useMutation({
    mutationFn: async () => {
      if (numberErrors[0]) throw new UserError(numberErrors[0]);
      const item = await stockApi.createItem({
        part_id: partId, unit_id: unitId, aisle, shelf, bin, client_code: clientCode, kind, application,
        minimum: parseWholeNonNegative(minimum), reorder_point: parseWholeNonNegative(reorder), initial_balance: initialQty,
      });
      let filesFailed = false;
      if (queuedFiles.length > 0 && item.movement_id) {
        try {
          await uploadStockMovementFiles(item.movement_id, queuedFiles);
        } catch {
          filesFailed = true;
        }
      }
      return { item, filesFailed };
    },
    onSuccess: ({ item, filesFailed }) => {
      notify.success(`${item.name} cadastrado no estoque de ${item.unit_name}.`);
      if (filesFailed) {
        notify.error(new Error("anexos"), "O item foi cadastrado, mas os anexos da movimentação não foram enviados. Anexe no Histórico de movimentações.");
      }
      void keys.refreshAll();
      onClose();
    },
    onError: (error) => {
      setSubmitError(friendlyError(error, { fallback: "Não foi possível cadastrar o item.", keepDetail: true }));
      notify.error(error, "Não foi possível cadastrar o item.");
    },
  });
  return <Shell title="Novo item de estoque" description="Cadastre onde a peça fica guardada e os níveis dela. O saldo inicial fica registrado como ajuste de inventário." onClose={onClose}
    footer={<><Button variant="outline" onClick={onClose}>Cancelar</Button><span title={disabledReason}><Button disabled={Boolean(disabledReason) || create.isPending} onClick={() => create.mutate()}>{create.isPending ? "Salvando..." : "Salvar item de estoque"}</Button></span></>}>
    {lookups.parts.length === 0 ? <Alert><AlertDescription>Cadastre uma peça em Peças antes de criar o item de estoque.</AlertDescription></Alert> : null}
    <div className="grid gap-4 sm:grid-cols-2">
      <Field id="ni-part" label="Peça (obrigatório)" wide><Select value={partId} onValueChange={(v) => { setPartId(v); setSubmitError(undefined); }}><SelectTrigger id="ni-part" className="w-full"><SelectValue placeholder="Selecione uma peça" /></SelectTrigger><SelectContent>{lookups.parts.map((p) => <SelectItem key={p.id} value={p.id}>{p.name} ({p.sku})</SelectItem>)}</SelectContent></Select></Field>
      <Field id="ni-unit" label="Unidade (obrigatório)" wide><Select value={unitId} onValueChange={(v) => { setUnitId(v); setSubmitError(undefined); }}><SelectTrigger id="ni-unit" className="w-full"><SelectValue placeholder="Selecione a unidade" /></SelectTrigger><SelectContent>{lookups.units.map((u) => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}</SelectContent></Select></Field>
      <Field id="ni-aisle" label="Rua (corredor)"><Input id="ni-aisle" value={aisle} onChange={(e) => setAisle(e.target.value)} /></Field>
      <Field id="ni-shelf" label="Prateleira"><Input id="ni-shelf" value={shelf} onChange={(e) => setShelf(e.target.value)} /></Field>
      <Field id="ni-bin" label="Posição"><Input id="ni-bin" value={bin} onChange={(e) => setBin(e.target.value)} /></Field>
      <Field id="ni-client" label="Cód. cliente"><Input id="ni-client" value={clientCode} onChange={(e) => setClientCode(e.target.value)} /></Field>
      <Field id="ni-kind" label="Tipo"><EnumSelect id="ni-kind" value={kind} onChange={setKind} labels={PART_KIND_LABELS} /></Field>
      <Field id="ni-app" label="Aplicação"><EnumSelect id="ni-app" value={application} onChange={setApplication} labels={APPLICATION_LABELS} /></Field>
      <Field id="ni-min" label="Estoque Mín.">
        <Input id="ni-min" type="number" inputMode="numeric" min={0} step={1} aria-invalid={minimumError !== undefined} value={minimum} onChange={(e) => { setMinimum(e.target.value); setSubmitError(undefined); }} />
        {minimumError ? <p role="alert" className="mt-1.5 text-sm text-destructive">{minimumError}</p> : null}
      </Field>
      <Field id="ni-reorder" label="Ponto de reposição">
        <Input id="ni-reorder" type="number" inputMode="numeric" min={0} step={1} aria-invalid={reorderError !== undefined} value={reorder} onChange={(e) => { setReorder(e.target.value); setSubmitError(undefined); }} />
        {reorderError ? <p role="alert" className="mt-1.5 text-sm text-destructive">{reorderError}</p> : null}
      </Field>
      <Field id="ni-initial" label="Saldo inicial" wide>
        <Input id="ni-initial" type="number" inputMode="numeric" min={0} step={1} aria-invalid={initialError !== undefined} value={initial} onChange={(e) => { setInitial(e.target.value); setSubmitError(undefined); }} />
        {initialError ? <p role="alert" className="mt-1.5 text-sm text-destructive">{initialError}</p> : null}
      </Field>
      {initialQty > 0 ? <div className="sm:col-span-2"><MovementFilesField id="ni-files" queued={queuedFiles} onQueuedChange={setQueuedFiles} disabled={create.isPending} /></div> : null}
    </div>
    {numberErrors.length === 0 && submitError ? <p role="alert" className="text-sm text-destructive">{submitError}</p> : null}
  </Shell>;
}

/** Editar o cadastro do item. Saldo e reservado só mudam por movimentação. */
export function EditItemDialog({ item, onClose }: { item: StockItemDetail; onClose(): void }) {
  const keys = useStockKeys();
  const [aisle, setAisle] = useState(item.aisle); const [shelf, setShelf] = useState(item.shelf); const [bin, setBin] = useState(item.bin);
  const [clientCode, setClientCode] = useState(item.client_code);
  const [kind, setKind] = useState(item.kind); const [application, setApplication] = useState(item.application);
  const [category, setCategory] = useState(item.category);
  const [minimum, setMinimum] = useState(String(item.minimum)); const [reorder, setReorder] = useState(String(item.reorder_point));
  const [submitError, setSubmitError] = useState<string | undefined>();

  const minimumError = validateStockWholeField(minimum, "O estoque mínimo");
  const reorderError = validateStockWholeField(reorder, "O ponto de reposição");
  const numberErrors = validateEditStockItemNumbers({ minimum, reorder });

  const save = useMutation({
    mutationFn: () => {
      if (numberErrors[0]) throw new UserError(numberErrors[0]);
      return stockApi.updateItem(item.id, {
        aisle, shelf, bin, client_code: clientCode, kind, application, category,
        minimum: parseWholeNonNegative(minimum), reorder_point: parseWholeNonNegative(reorder),
      });
    },
    onSuccess: () => { notify.success("Item atualizado."); void keys.refreshAll(); onClose(); },
    onError: (error) => {
      setSubmitError(friendlyError(error, { fallback: "Não foi possível salvar o item.", keepDetail: true }));
      notify.error(error, "Não foi possível salvar o item.");
    },
  });
  return <Shell title={`Editar ${item.name}`} description={`${item.sku} · ${item.unit_name}. O saldo (${item.balance} un.) não se edita aqui: use uma entrada ou uma movimentação.`} onClose={onClose}
    footer={<><Button variant="outline" onClick={onClose}>Cancelar</Button><span title={numberErrors[0]}><Button disabled={numberErrors.length > 0 || save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Salvando..." : "Salvar alterações"}</Button></span></>}>
    <div className="grid gap-4 sm:grid-cols-2">
      <Field id="ei-aisle" label="Rua (corredor)"><Input id="ei-aisle" value={aisle} onChange={(e) => setAisle(e.target.value)} /></Field>
      <Field id="ei-shelf" label="Prateleira"><Input id="ei-shelf" value={shelf} onChange={(e) => setShelf(e.target.value)} /></Field>
      <Field id="ei-bin" label="Posição"><Input id="ei-bin" value={bin} onChange={(e) => setBin(e.target.value)} /></Field>
      <Field id="ei-client" label="Cód. cliente"><Input id="ei-client" value={clientCode} onChange={(e) => setClientCode(e.target.value)} /></Field>
      <Field id="ei-kind" label="Tipo"><EnumSelect id="ei-kind" value={kind} onChange={setKind} labels={PART_KIND_LABELS} /></Field>
      <Field id="ei-app" label="Aplicação"><EnumSelect id="ei-app" value={application} onChange={setApplication} labels={APPLICATION_LABELS} /></Field>
      <Field id="ei-cat" label="Categoria" wide><Input id="ei-cat" value={category} onChange={(e) => setCategory(e.target.value)} /></Field>
      <Field id="ei-min" label="Estoque Mín.">
        <Input id="ei-min" type="number" inputMode="numeric" min={0} step={1} aria-invalid={minimumError !== undefined} value={minimum} onChange={(e) => { setMinimum(e.target.value); setSubmitError(undefined); }} />
        {minimumError ? <p role="alert" className="mt-1.5 text-sm text-destructive">{minimumError}</p> : null}
      </Field>
      <Field id="ei-reorder" label="Ponto de reposição">
        <Input id="ei-reorder" type="number" inputMode="numeric" min={0} step={1} aria-invalid={reorderError !== undefined} value={reorder} onChange={(e) => { setReorder(e.target.value); setSubmitError(undefined); }} />
        {reorderError ? <p role="alert" className="mt-1.5 text-sm text-destructive">{reorderError}</p> : null}
      </Field>
    </div>
    {numberErrors.length === 0 && submitError ? <p role="alert" className="text-sm text-destructive">{submitError}</p> : null}
  </Shell>;
}

export function DeleteItemDialog({ item, onClose }: { item: StockItemDetail; onClose(): void }) {
  const keys = useStockKeys();
  const remove = useMutation({
    mutationFn: () => stockApi.deleteItem(item.id),
    onSuccess: () => { notify.success("Item excluído do estoque."); void keys.refreshAll(); onClose(); },
    onError: (error) => { notify.error(error, "Não foi possível excluir o item."); onClose(); },
  });
  return <ConfirmDialog open onOpenChange={(o) => { if (!o) onClose(); }} pending={remove.isPending} title={`Excluir ${item.name}?`}
    description={item.deletable ? "O item sai do inventário desta unidade. Só é possível porque ele não tem saldo nem movimentação." : "Este item tem saldo ou movimentação e o sistema vai recusar a exclusão."}
    confirmLabel="Excluir" onConfirm={() => remove.mutate()} />;
}

/** Definir locação em lote. */
export function LocationDialog({ items, onClose, onDone }: { items: StockItemDetail[]; onClose(): void; onDone(): void }) {
  const keys = useStockKeys();
  const [aisle, setAisle] = useState(""); const [shelf, setShelf] = useState(""); const [bin, setBin] = useState("");
  const save = useMutation({
    mutationFn: () => stockApi.bulkLocation(items.map((i) => i.id), { aisle, shelf, bin }),
    onSuccess: (r) => { notify.success(`Locação definida em ${plural(r.updated, "item", "itens")}.`); void keys.refreshAll(); onDone(); },
    onError: (error) => notify.error(error, "Não foi possível definir a locação."),
  });
  return <Shell title="Definir locação" description={`A mesma locação será gravada em ${plural(items.length, "item selecionado", "itens selecionados")}.`} onClose={onClose}
    footer={<><Button variant="outline" onClick={onClose}>Cancelar</Button><Button disabled={(!aisle.trim() && !shelf.trim() && !bin.trim()) || save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Salvando..." : "Definir locação"}</Button></>}>
    <div className="grid gap-4 sm:grid-cols-3">
      <Field id="loc-aisle" label="Rua (corredor)"><Input id="loc-aisle" value={aisle} onChange={(e) => setAisle(e.target.value)} /></Field>
      <Field id="loc-shelf" label="Prateleira"><Input id="loc-shelf" value={shelf} onChange={(e) => setShelf(e.target.value)} /></Field>
      <Field id="loc-bin" label="Posição"><Input id="loc-bin" value={bin} onChange={(e) => setBin(e.target.value)} /></Field>
    </div>
  </Shell>;
}

/** Definir categoria em lote (a categoria é da peça no catálogo). */
export function CategoryDialog({ items, onClose, onDone }: { items: StockItemDetail[]; onClose(): void; onDone(): void }) {
  const keys = useStockKeys();
  const [category, setCategory] = useState("");
  const save = useMutation({
    mutationFn: () => stockApi.bulkCategory(items.map((i) => i.id), category),
    onSuccess: (r) => { notify.success(`Categoria definida em ${plural(r.updated, "item", "itens")}.`); void keys.refreshAll(); onDone(); },
    onError: (error) => notify.error(error, "Não foi possível definir a categoria."),
  });
  return <Shell title="Definir categoria" description={`A categoria será gravada na peça de ${plural(items.length, "item selecionado", "itens selecionados")}. Vale para todas as unidades que têm essa peça.`} onClose={onClose}
    footer={<><Button variant="outline" onClick={onClose}>Cancelar</Button><Button disabled={!category.trim() || save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Salvando..." : "Definir categoria"}</Button></>}>
    <Field id="cat-name" label="Categoria"><Input id="cat-name" value={category} onChange={(e) => setCategory(e.target.value)} /></Field>
  </Shell>;
}

/** Entrada manual: ajuste de inventário, com motivo obrigatório e anexos opcionais. */
export function EntryDialog({ lookups, defaultUnitId, onClose }: { lookups: StockLookups; defaultUnitId?: string; onClose(): void }) {
  const keys = useStockKeys();
  const [unitId, setUnitId] = useState(defaultUnitId ?? "");
  const [partId, setPartId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [reason, setReason] = useState("");
  const [queuedFiles, setQueuedFiles] = useState<File[]>([]);
  const save = useMutation({
    mutationFn: async () => {
      const entry = await stockApi.manualEntry({ unit_id: unitId, part_id: partId, quantity: parseQuantity(quantity), reason: reason.trim() });
      let filesFailed = false;
      if (queuedFiles.length > 0 && entry.movement_id) {
        try {
          await uploadStockMovementFiles(entry.movement_id, queuedFiles);
        } catch {
          filesFailed = true;
        }
      }
      return { filesFailed };
    },
    onSuccess: ({ filesFailed }) => {
      notify.success("Entrada registrada no estoque.");
      if (filesFailed) {
        notify.error(new Error("anexos"), "A entrada foi registrada, mas os anexos não foram enviados. Anexe no Histórico de movimentações.");
      }
      void keys.refreshAll();
      onClose();
    },
    onError: (error) => notify.error(error, "Não foi possível registrar a entrada."),
  });
  const valid = unitId && partId && parseQuantity(quantity) > 0 && reason.trim().length >= 3;
  return <Shell title="Entrada manual (ajuste de inventário)" description="Soma peças ao saldo sem pedido de compra, por exemplo quando a contagem encontra mais do que o sistema mostra. O motivo fica no histórico." onClose={onClose}
    footer={<><Button variant="outline" onClick={onClose}>Cancelar</Button><Button disabled={!valid || save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Registrando..." : "Registrar entrada"}</Button></>}>
    <div className="grid gap-4 sm:grid-cols-2">
      <Field id="en-unit" label="Unidade" wide><Select value={unitId} onValueChange={setUnitId}><SelectTrigger id="en-unit" className="w-full"><SelectValue placeholder="Selecione a unidade" /></SelectTrigger><SelectContent>{lookups.units.map((u) => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}</SelectContent></Select></Field>
      <Field id="en-part" label="Peça" wide><Select value={partId} onValueChange={setPartId}><SelectTrigger id="en-part" className="w-full"><SelectValue placeholder="Selecione a peça" /></SelectTrigger><SelectContent>{lookups.parts.map((p) => <SelectItem key={p.id} value={p.id}>{p.name} ({p.sku})</SelectItem>)}</SelectContent></Select></Field>
      <Field id="en-qty" label="Quantidade"><Input id="en-qty" type="number" min={1} value={quantity} onChange={(e) => setQuantity(e.target.value)} /></Field>
      <Field id="en-reason" label="Motivo (obrigatório)" wide><Input id="en-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: contagem de janeiro encontrou 3 a mais" maxLength={300} /></Field>
      <div className="sm:col-span-2"><MovementFilesField id="en-files" queued={queuedFiles} onQueuedChange={setQueuedFiles} disabled={save.isPending} /></div>
    </div>
    <p className="text-xs text-muted-foreground">Se a peça ainda não existe nesta unidade, ela é cadastrada com saldo zero e depois recebe a entrada.</p>
  </Shell>;
}

/** Classificar peças: mostra a regra, prévia do que muda e só grava ao aplicar. */
export function ClassifyDialog({ onClose }: { onClose(): void }) {
  const keys = useStockKeys();
  const [confirm, setConfirm] = useState(false);
  const preview = useQuery({ queryKey: [...keys.inventory, "classify-preview"], queryFn: () => stockApi.classify(false), gcTime: 0 });
  const apply = useMutation({
    mutationFn: () => stockApi.classify(true),
    onSuccess: (r) => { notify.success(`Curva atualizada em ${plural(r.changed, "peça", "peças")}.`); void keys.refreshAll(); onClose(); },
    onError: (error) => { setConfirm(false); notify.error(error, "Não foi possível classificar as peças."); },
  });
  const data = preview.data;
  return <Shell title="Classificar peças (curva A, B, C)" description="Calcula a curva de cada peça do estoque pelo que mais saiu em valor." onClose={onClose}
    footer={<><Button variant="outline" onClick={onClose}>Fechar</Button><Button disabled={!data || data.changed === 0 || apply.isPending} onClick={() => setConfirm(true)}>Aplicar nova curva{data ? ` (${data.changed})` : ""}</Button></>}>
    {data ? <Alert><AlertDescription><strong>Regra usada:</strong> {data.rule}</AlertDescription></Alert> : null}
    {preview.isPending ? <p className="text-sm text-muted-foreground">Calculando...</p> : preview.error ? <ErrorState error={preview.error} onRetry={() => void preview.refetch()} /> : data && data.items.length === 0 ? <p className="text-sm text-muted-foreground">Não há peças no estoque para classificar.</p> : data ? <>
      <p className="text-sm">Resultado: <strong>A</strong> {data.counts.A} · <strong>B</strong> {data.counts.B} · <strong>C</strong> {data.counts.C}. {data.changed === 0 ? "Nenhuma peça muda de curva." : `${plural(data.changed, "peça muda", "peças mudam")} de curva.`}</p>
      <div className="max-h-72 overflow-y-auto"><Table>
        <TableHeader><TableRow><TableHead>Peça</TableHead><TableHead>Valor movimentado (12 meses)</TableHead><TableHead>Parte do total</TableHead><TableHead>Curva</TableHead></TableRow></TableHeader>
        <TableBody>{data.items.map((i) => <TableRow key={i.part_id}><TableCell>{i.name}<span className="block font-mono text-xs text-muted-foreground">{i.sku}</span></TableCell><TableCell className="font-mono tabular-nums">{formatCurrency(i.moved_value)}</TableCell><TableCell className="font-mono tabular-nums">{formatPercent(i.share_pct)}</TableCell><TableCell>{i.changed ? <Badge variant="secondary">{i.from} → {i.to}</Badge> : <Badge variant="outline">{i.to}</Badge>}</TableCell></TableRow>)}</TableBody>
      </Table></div>
    </> : null}
    {confirm ? <ConfirmDialog open onOpenChange={(o) => { if (!o) setConfirm(false); }} tone="default" pending={apply.isPending} title="Aplicar a nova curva?" description="A curva de cada peça é trocada pela calculada. Dá para classificar de novo quando quiser." confirmLabel="Aplicar nova curva" onConfirm={() => apply.mutate()} /> : null}
  </Shell>;
}
