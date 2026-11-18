import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ListChecks, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import {
  Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader,
  DialogTitle, EmptyState, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Table, TableBody, TableCell,
  TableHead, TableHeader, TableRow,
} from "ui";
import { partsApi, type PartCatalogItem, type PartListSummary } from "../../../lib/ops/parts-api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { notify } from "../../shared/notify";
import { ErrorState, formatDateTime, PageSkeleton } from "../../shared/states";
import { partsKey } from "./pecas-data";
import {
  addListLine, buildListBody, emptyListForm, filterByTitle, LIST_KINDS, listKindLabel, removeListLine, setListLineQuantity,
  validateListForm, validateTitle, type ListForm,
} from "./pecas-logic";

const listsKey = (tenantId: string) => [...partsKey(tenantId), "listas"] as const;

function DetailDialog({ id, onClose, tenantId }: { id?: string; onClose(): void; tenantId: string }) {
  const detail = useQuery({ queryKey: [...listsKey(tenantId), id ?? ""], enabled: id !== undefined, queryFn: () => partsApi.getList(id ?? "") });
  return <Dialog open={id !== undefined} onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>{detail.data?.title ?? "Lista de peças"}</DialogTitle>
        <DialogDescription>{detail.data ? `Lista para ${listKindLabel(detail.data.kind)}.` : "Peças da lista."}</DialogDescription>
      </DialogHeader>
      {detail.isPending ? <PageSkeleton cards={1} /> : detail.error ? <ErrorState error={detail.error} onRetry={() => void detail.refetch()} /> : <>
        <p className="text-sm text-muted-foreground">Criado por {detail.data.created_by_name || "--"} em {formatDateTime(detail.data.created_at)}. Atualizado por {detail.data.updated_by_name || "--"} em {formatDateTime(detail.data.updated_at)}.</p>
        {detail.data.items.length === 0 ? <EmptyState icon={ListChecks} title="Lista sem peças" description="Use Editar para escolher as peças desta lista." /> : <Table>
          <TableHeader><TableRow><TableHead>Código (SKU)</TableHead><TableHead>Peça</TableHead><TableHead>Quantidade</TableHead></TableRow></TableHeader>
          <TableBody>{detail.data.items.map((line) => <TableRow key={line.part_id}><TableCell className="font-mono text-xs">{line.sku}</TableCell><TableCell>{line.name}</TableCell><TableCell className="font-mono tabular-nums">{line.quantity}</TableCell></TableRow>)}</TableBody>
        </Table>}
      </>}
      <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Fechar</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}

/** Criar (list indefinida) ou Editar: título, tipo e peças com quantidade. */
function ListFormDialog({ open, onOpenChange, list, parts, tenantId }: { open: boolean; onOpenChange(open: boolean): void; list?: PartListSummary; parts: PartCatalogItem[]; tenantId: string }) {
  const detail = useQuery({ queryKey: [...listsKey(tenantId), list?.id ?? ""], enabled: open && list !== undefined, refetchOnWindowFocus: false, queryFn: () => partsApi.getList(list?.id ?? "") });
  if (!open) return null;
  if (!list) return <ListFormBody initial={emptyListForm()} onOpenChange={onOpenChange} parts={parts} tenantId={tenantId} />;
  if (detail.data) {
    const d = detail.data;
    return <ListFormBody key={d.updated_at} initial={{ title: d.title, kind: d.kind, lines: d.items.map((item) => ({ part_id: item.part_id, quantity: String(item.quantity) })) }} list={list} onOpenChange={onOpenChange} parts={parts} tenantId={tenantId} />;
  }
  return <Dialog open onOpenChange={onOpenChange}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader><DialogTitle>Editar lista de peças</DialogTitle><DialogDescription>Carregando as peças da lista.</DialogDescription></DialogHeader>
      {detail.error ? <ErrorState error={detail.error} onRetry={() => void detail.refetch()} /> : <PageSkeleton cards={1} />}
      <DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Fechar</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}

function ListFormBody({ initial, list, onOpenChange, parts, tenantId }: { initial: ListForm; list?: PartListSummary; onOpenChange(open: boolean): void; parts: PartCatalogItem[]; tenantId: string }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<ListForm>(initial);
  const [error, setError] = useState<string | undefined>();
  const [pick, setPick] = useState("");
  const save = useMutation({
    mutationFn: () => {
      const body = buildListBody(form);
      return list ? partsApi.updateList(list.id, body) : partsApi.createList(body);
    },
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: listsKey(tenantId) });
      onOpenChange(false);
      notify.success(list ? `Lista ${saved.title} atualizada.` : `Lista ${saved.title} criada.`);
    },
    onError: (err) => notify.error(err, "Não foi possível salvar a lista."),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const problem = validateListForm(form);
    setError(problem);
    if (!problem) save.mutate();
  };
  const nameOf = (id: string) => parts.find((part) => part.id === id);
  const available = parts.filter((part) => !form.lines.some((line) => line.part_id === part.id));
  return <Dialog open onOpenChange={(next) => { if (!save.isPending) onOpenChange(next); }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <DialogHeader>
          <DialogTitle>{list ? "Editar lista de peças" : "Nova lista de peças"}</DialogTitle>
          <DialogDescription>Escolha o título, o tipo de ativo e as peças da lista, com a quantidade de cada uma.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
          <div><Label htmlFor="pl-title">Título da lista</Label><Input id="pl-title" className="mt-2" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
          <div>
            <Label htmlFor="pl-kind">Tipo de ativo</Label>
            <Select value={form.kind} onValueChange={(value) => setForm({ ...form, kind: value as ListForm["kind"] })}>
              <SelectTrigger id="pl-kind" className="mt-2 w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{LIST_KINDS.map((kind) => <SelectItem key={kind.value} value={kind.value}>{kind.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </div>
        <div>
          <Label htmlFor="pl-pick">Adicionar peça à lista</Label>
          <div className="mt-2 flex gap-2">
            <Select value={pick} onValueChange={setPick} disabled={available.length === 0}>
              <SelectTrigger id="pl-pick" className="w-full"><SelectValue placeholder={available.length === 0 ? "Nenhuma peça disponível" : "Selecione uma peça"} /></SelectTrigger>
              <SelectContent>{available.map((part) => <SelectItem key={part.id} value={part.id}>{part.sku} · {part.name}</SelectItem>)}</SelectContent>
            </Select>
            <Button type="button" variant="outline" disabled={!pick} onClick={() => { setForm({ ...form, lines: addListLine(form.lines, pick) }); setPick(""); }}><Plus aria-hidden="true" />Adicionar</Button>
          </div>
        </div>
        {form.lines.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma peça na lista ainda.</p> : <Table>
          <TableHeader><TableRow><TableHead>Peça</TableHead><TableHead className="w-32">Quantidade</TableHead><TableHead className="w-12"><span className="sr-only">Remover</span></TableHead></TableRow></TableHeader>
          <TableBody>{form.lines.map((line) => {
            const part = nameOf(line.part_id);
            const label = part ? `${part.sku} · ${part.name}` : "Peça fora do catálogo";
            return <TableRow key={line.part_id}>
              <TableCell>{label}</TableCell>
              <TableCell><Input aria-label={`Quantidade de ${label}`} inputMode="numeric" value={line.quantity} onChange={(e) => setForm({ ...form, lines: setListLineQuantity(form.lines, line.part_id, e.target.value) })} /></TableCell>
              <TableCell><Button type="button" variant="ghost" size="icon" aria-label={`Remover ${label}`} onClick={() => setForm({ ...form, lines: removeListLine(form.lines, line.part_id) })}><X aria-hidden="true" /></Button></TableCell>
            </TableRow>;
          })}</TableBody>
        </Table>}
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={save.isPending}>Cancelar</Button>
          <Button type="submit" disabled={save.isPending}>{save.isPending ? "Salvando..." : "Salvar lista"}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

function RenameDialog({ list, onClose, tenantId }: { list?: PartListSummary; onClose(): void; tenantId: string }) {
  return list ? <RenameInner key={list.id} list={list} onClose={onClose} tenantId={tenantId} /> : null;
}

function RenameInner({ list, onClose, tenantId }: { list: PartListSummary; onClose(): void; tenantId: string }) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(list.title);
  const [error, setError] = useState<string | undefined>();
  const save = useMutation({
    mutationFn: () => partsApi.updateList(list.id, { title: title.trim() }),
    onSuccess: (saved) => { void queryClient.invalidateQueries({ queryKey: listsKey(tenantId) }); notify.success(`Lista renomeada para ${saved.title}.`); onClose(); },
    onError: (err) => notify.error(err, "Não foi possível renomear a lista."),
  });
  return <Dialog open onOpenChange={(open) => { if (!open && !save.isPending) onClose(); }}>
    <DialogContent className="sm:max-w-md">
      <form onSubmit={(event) => { event.preventDefault(); const problem = validateTitle(title); setError(problem); if (!problem) save.mutate(); }} className="space-y-4" noValidate>
        <DialogHeader><DialogTitle>Renomear</DialogTitle><DialogDescription>Mude só o título da lista. As peças continuam as mesmas.</DialogDescription></DialogHeader>
        <div><Label htmlFor="pl-rename">Título da lista</Label><Input id="pl-rename" className="mt-2" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <DialogFooter><Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>Cancelar</Button><Button type="submit" disabled={save.isPending}>{save.isPending ? "Salvando..." : "Renomear"}</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

export function ListsTab({ parts, canOperate, tenantId }: { parts: PartCatalogItem[]; canOperate: boolean; tenantId: string }) {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: listsKey(tenantId), queryFn: () => partsApi.listLists() });
  const [term, setTerm] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<PartListSummary | undefined>();
  const [renaming, setRenaming] = useState<PartListSummary | undefined>();
  const [deleting, setDeleting] = useState<PartListSummary | undefined>();
  const [viewing, setViewing] = useState<string | undefined>();
  const remove = useMutation({
    mutationFn: (id: string) => partsApi.deleteList(id),
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: listsKey(tenantId) }); notify.success("Lista excluída."); setDeleting(undefined); },
    onError: (err) => notify.error(err, "Não foi possível excluir a lista."),
  });
  const items = query.data?.items ?? [];
  const visible = filterByTitle(items, term);
  return <Card>
    <CardHeader><CardTitle>Lista de peças</CardTitle><CardDescription>Conjuntos de peças reutilizáveis, para cavalo ou carreta.</CardDescription></CardHeader>
    <CardContent>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="relative min-w-60 flex-1 sm:max-w-sm">
          <Label htmlFor="lists-search" className="sr-only">Pesquisar</Label>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input id="lists-search" type="search" className="pl-9" placeholder="Pesquisar" value={term} onChange={(e) => setTerm(e.target.value)} />
        </div>
        {canOperate ? <Button onClick={() => { setEditing(undefined); setFormOpen(true); }}><Plus aria-hidden="true" />Nova lista</Button> : null}
      </div>
      {query.isPending ? <PageSkeleton cards={1} /> : query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        : items.length === 0 ? <EmptyState icon={ListChecks} title="Nenhuma lista de peças" description={canOperate ? "Use “Nova lista” para criar a primeira." : "Quando alguém criar listas, elas aparecem aqui."} />
        : visible.length === 0 ? <EmptyState icon={Search} title="Nenhuma lista encontrada" description="Tente outro título." />
        : <Table>
          <TableHeader><TableRow><TableHead>Título da lista</TableHead><TableHead>Tipo</TableHead><TableHead>Peças</TableHead><TableHead>Criado por</TableHead><TableHead>Criada em</TableHead><TableHead>Atualizado por</TableHead><TableHead>Atualizada em</TableHead><TableHead><span className="sr-only">Ações</span></TableHead></TableRow></TableHeader>
          <TableBody>{visible.map((list) => <TableRow key={list.id}>
            <TableCell><button type="button" className="font-medium underline-offset-4 hover:underline focus-visible:underline" onClick={() => setViewing(list.id)}>{list.title}</button></TableCell>
            <TableCell>{listKindLabel(list.kind)}</TableCell>
            <TableCell className="font-mono tabular-nums">{list.items_count}</TableCell>
            <TableCell>{list.created_by_name || "--"}</TableCell>
            <TableCell><time dateTime={list.created_at}>{formatDateTime(list.created_at)}</time></TableCell>
            <TableCell>{list.updated_by_name || "--"}</TableCell>
            <TableCell><time dateTime={list.updated_at}>{formatDateTime(list.updated_at)}</time></TableCell>
            <TableCell className="whitespace-nowrap text-right">{canOperate ? <>
              <Button variant="ghost" size="sm" aria-label={`Editar ${list.title}`} onClick={() => { setEditing(list); setFormOpen(true); }}><Pencil aria-hidden="true" />Editar</Button>
              <Button variant="ghost" size="sm" aria-label={`Renomear ${list.title}`} onClick={() => setRenaming(list)}>Renomear</Button>
              <Button variant="ghost" size="sm" aria-label={`Excluir lista ${list.title}`} onClick={() => setDeleting(list)}><Trash2 aria-hidden="true" />Excluir lista</Button>
            </> : null}</TableCell>
          </TableRow>)}</TableBody>
        </Table>}
    </CardContent>
    <ListFormDialog open={formOpen} onOpenChange={setFormOpen} list={editing} parts={parts} tenantId={tenantId} />
    <RenameDialog list={renaming} onClose={() => setRenaming(undefined)} tenantId={tenantId} />
    <DetailDialog id={viewing} onClose={() => setViewing(undefined)} tenantId={tenantId} />
    <ConfirmDialog open={deleting !== undefined} onOpenChange={(open) => { if (!open) setDeleting(undefined); }} title="Excluir lista" description={<>A lista <strong>{deleting?.title}</strong> será removida. Essa ação não pode ser desfeita.</>} confirmLabel="Excluir lista" pending={remove.isPending} onConfirm={() => deleting && remove.mutate(deleting.id)} />
  </Card>;
}
