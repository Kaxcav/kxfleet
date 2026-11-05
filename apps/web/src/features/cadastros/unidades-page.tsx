import { useState, type FormEvent } from "react";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Building2, MapPin, Pencil, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { Button, Card, CardContent, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, EmptyState, Input, Label, Skeleton } from "ui";
import { api } from "../../lib/api";
import { unwrap, useBusinessContext, type Schema } from "../shared/api";
import { ErrorState, PageHeader } from "../shared/states";

type Unit = Schema["Unit"];
interface UnitForm {
  name: string;
  code: string;
  city: string;
  state: string;
  timezone: string;
}

const initialForm: UnitForm = { name: "", code: "", city: "", state: "", timezone: "America/Sao_Paulo" };

export function UnidadesPage() {
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const [term, setTerm] = useState("");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Unit>();
  const [form, setForm] = useState<UnitForm>(initialForm);
  const query = useInfiniteQuery({
    queryKey: ["units", tenantId],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET("/units", { params: { query: { cursor: pageParam, limit: 100 } } })),
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
  });
  const save = useMutation({
    mutationFn: (input: UnitForm) => {
      const body = {
        name: input.name.trim(),
        code: input.code.trim().toUpperCase(),
        address: `${input.city.trim()} - ${input.state.trim().toUpperCase()}`,
        timezone: input.timezone.trim(),
      };
      if (editing) return unwrap(api.PATCH("/units/{id}", { params: { path: { id: editing.id } }, body }));
      return unwrap(api.POST("/units", { body }));
    },
    onSuccess: () => {
      toast.success(editing ? "Unidade atualizada." : "Unidade criada.");
      setOpen(false);
      setEditing(undefined);
      setForm(initialForm);
      void queryClient.invalidateQueries({ queryKey: ["units"] });
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    },
    onError: (error) => toast.error(error.message),
  });

  const openCreate = () => {
    setEditing(undefined);
    setForm(initialForm);
    setOpen(true);
  };
  const openEdit = (unit: Unit) => {
    const address = unit.address ?? "";
    const stateMatch = address.match(/\s+-\s+([A-Za-z]{2})$/);
    setEditing(unit);
    setForm({
      name: unit.name,
      code: unit.code,
      city: stateMatch?.index !== undefined ? address.slice(0, stateMatch.index) : address,
      state: stateMatch?.[1]?.toUpperCase() ?? "",
      timezone: unit.timezone,
    });
    setOpen(true);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate(form);
  };
  const units = query.data?.pages.flatMap((page) => page.items) ?? [];
  const normalizedTerm = term.trim().toLocaleLowerCase("pt-BR");
  const filtered = units.filter((unit) => !normalizedTerm || [unit.name, unit.code, unit.address ?? "", unit.timezone].some((value) => value.toLocaleLowerCase("pt-BR").includes(normalizedTerm)));

  return <div>
    <PageHeader title="Unidades" description="Cadastre as bases operacionais, códigos e fusos usados nos checklists." actions={<Button onClick={openCreate}><Plus aria-hidden="true" />Nova unidade</Button>} />
    <div className="mb-4 max-w-md">
      <Label htmlFor="unit-search" className="sr-only">Buscar unidades</Label>
      <div className="relative"><Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" aria-hidden="true" /><Input id="unit-search" value={term} onChange={(event) => setTerm(event.target.value)} placeholder="Buscar por nome, código ou cidade" className="bg-card pl-9" /></div>
    </div>
    {query.isPending ? <div className="space-y-3" aria-label="Carregando unidades">{Array.from({ length: 5 }, (_, index) => <Skeleton key={index} className="h-24 w-full" />)}</div> : query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : filtered.length === 0 ? <EmptyState icon={Building2} title={normalizedTerm ? "Nenhuma unidade encontrada" : "Nenhuma unidade cadastrada"} description={normalizedTerm ? "Tente outro nome, código ou cidade." : "Cadastre a primeira base para organizar veículos, usuários e vistorias."} action={normalizedTerm ? <Button variant="outline" onClick={() => setTerm("")}>Limpar busca</Button> : <Button onClick={openCreate}><Plus aria-hidden="true" />Nova unidade</Button>} /> : <>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{filtered.map((unit) => <Card key={unit.id}><CardContent className="pt-6"><div className="flex items-start justify-between gap-3"><div><h2 className="font-semibold">{unit.name}</h2><p className="mt-1 font-mono text-xs text-muted-foreground">{unit.code}</p></div><Button size="sm" variant="outline" onClick={() => openEdit(unit)}><Pencil aria-hidden="true" />Editar</Button></div><div className="mt-4 space-y-2 text-sm text-muted-foreground"><p className="flex items-center gap-2"><MapPin className="size-4 shrink-0" aria-hidden="true" />{unit.address || "Cidade e UF não informadas"}</p><p>Fuso: <span className="font-mono text-xs">{unit.timezone}</span></p></div></CardContent></Card>)}</div>
      {query.hasNextPage ? <div className="mt-4 text-center"><Button variant="outline" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>{query.isFetchingNextPage ? "Carregando…" : "Carregar mais unidades"}</Button></div> : null}
    </>}
    <Dialog open={open} onOpenChange={setOpen}><DialogContent><DialogHeader><DialogTitle>{editing ? "Editar unidade" : "Nova unidade"}</DialogTitle><DialogDescription>A cidade e a UF compõem o endereço da unidade. O fuso deve seguir o padrão IANA.</DialogDescription></DialogHeader><form className="space-y-4" onSubmit={submit}>
      <div><Label htmlFor="unit-name">Nome</Label><Input id="unit-name" className="mt-2" required minLength={2} value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} /></div>
      <div><Label htmlFor="unit-code">Código</Label><Input id="unit-code" className="mt-2 font-mono" required minLength={2} value={form.code} onChange={(event) => setForm((current) => ({ ...current, code: event.target.value.toUpperCase() }))} /></div>
      <div className="grid gap-4 sm:grid-cols-[1fr_100px]"><div><Label htmlFor="unit-city">Cidade</Label><Input id="unit-city" className="mt-2" required value={form.city} onChange={(event) => setForm((current) => ({ ...current, city: event.target.value }))} /></div><div><Label htmlFor="unit-state">UF</Label><Input id="unit-state" className="mt-2 uppercase" required minLength={2} maxLength={2} value={form.state} onChange={(event) => setForm((current) => ({ ...current, state: event.target.value.toUpperCase() }))} /></div></div>
      <div><Label htmlFor="unit-timezone">Fuso horário</Label><Input id="unit-timezone" className="mt-2 font-mono" required value={form.timezone} onChange={(event) => setForm((current) => ({ ...current, timezone: event.target.value }))} placeholder="America/Sao_Paulo" /></div>
      <DialogFooter><Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancelar</Button><Button type="submit" disabled={save.isPending}>{save.isPending ? "Salvando…" : "Salvar unidade"}</Button></DialogFooter>
    </form></DialogContent></Dialog>
  </div>;
}
