import { useState, type FormEvent } from "react";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Archive, ClipboardList, Copy, Pencil, Plus, Send } from "lucide-react";
import { toast } from "sonner";
import { Badge, Button, Card, CardContent, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, EmptyState, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton } from "ui";
import { api } from "../../lib/api";
import { unwrap, useBusinessContext, type Schema } from "../shared/api";
import { ErrorState, PageHeader } from "../shared/states";
import { copyName, copySourceVersion } from "./template-editor/copy-template";
import { clearSourceSettings } from "./template-editor/settings";

type Template = Schema["Template"];
const kindLabels: Record<Schema["TemplateKind"], string> = { pre_trip: "Pré-viagem", post_trip: "Pós-viagem", periodic: "Periódico", custom: "Personalizado" };

class CopyPartialError extends Error {}

export function TemplatesPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { tenantId } = useBusinessContext();
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Schema["TemplateKind"]>("pre_trip");
  const [publishing, setPublishing] = useState<Template>();
  const [version, setVersion] = useState(1);
  const query = useInfiniteQuery({
    queryKey: ["templates", tenantId],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET("/templates", { params: { query: { cursor: pageParam, limit: 100 } } })),
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["templates"] });
    void queryClient.invalidateQueries({ queryKey: ["template"] });
    void queryClient.invalidateQueries({ queryKey: ["template-versions"] });
  };
  const create = useMutation({
    mutationFn: () => unwrap(api.POST("/templates", { body: { name: name.trim(), kind } })),
    onSuccess: () => {
      toast.success("Template criado. Abra o editor para montar a primeira versão.");
      setCreateOpen(false);
      setName("");
      setKind("pre_trip");
      refresh();
    },
    onError: (error) => toast.error(error.message),
  });
  const publish = useMutation({
    mutationFn: ({ id, v }: { id: string; v: number }) => unwrap(api.POST("/templates/{id}/versions/{v}/publish", { params: { path: { id, v } } })),
    onSuccess: (published) => {
      toast.success(`Versão ${published.version} publicada.`);
      setPublishing(undefined);
      refresh();
    },
    onError: (error) => toast.error(error.message),
  });
  const copy = useMutation({
    mutationFn: async (original: Template) => {
      // 1. Lê o schema da última versão do original.
      let source: Schema["TemplateSchema"];
      try {
        const list = await unwrap(api.GET("/templates/{id}/versions", { params: { path: { id: original.id } } }));
        const version = copySourceVersion(list.items);
        if (!version) throw new Error("O template ainda não tem nenhuma versão para copiar. Monte uma versão pelo editor e tente de novo.");
        source = version.schema;
      } catch (error) {
        throw new Error(`Nada foi copiado. Não foi possível ler a última versão de “${original.name}”: ${error instanceof Error ? error.message : "erro desconhecido"}`);
      }
      // 2. Cria o template da cópia.
      const name = copyName(original.name);
      let created: Template;
      try {
        created = await unwrap(api.POST("/templates", { body: { name, kind: original.kind } }));
      } catch (error) {
        throw new Error(`Nada foi copiado. Não foi possível criar o template “${name}”: ${error instanceof Error ? error.message : "erro desconhecido"}`);
      }
      // 3. Cria o rascunho e grava o schema (sem a identificação de origem do formulário importado).
      try {
        const empty = await unwrap(api.POST("/templates/{id}/versions", { params: { path: { id: created.id } } }));
        const draft = await unwrap(api.PATCH("/templates/{id}/versions/{v}", { params: { path: { id: created.id, v: empty.version } }, body: clearSourceSettings(source) }));
        return { created, draft };
      } catch (error) {
        throw new CopyPartialError(`O template “${name}” foi criado, mas o conteúdo não foi gravado: ${error instanceof Error ? error.message : "erro desconhecido"}. Abra “${name}” na lista e monte a versão pelo editor, ou arquive-o e copie de novo.`);
      }
    },
    onSuccess: ({ created }) => {
      // O editor busca o rascunho em GET /templates/{id}/versions; nada a pré-popular.
      toast.success(`Cópia “${created.name}” criada em rascunho.`);
      refresh();
      void navigate({ to: "/cadastros/templates/$id", params: { id: created.id } });
    },
    onError: (error) => {
      toast.error(error.message, { duration: 12000 });
      if (error instanceof CopyPartialError) refresh();
    },
  });
  const archive = useMutation({
    mutationFn: (template: Template) => unwrap(api.POST("/templates/{id}/archive", { params: { path: { id: template.id } } })),
    onSuccess: () => { toast.success("Template arquivado. O histórico de versões foi preservado."); refresh(); },
    onError: (error) => toast.error(error.message),
  });
  const templates = query.data?.pages.flatMap((page) => page.items) ?? [];
  const openPublish = (template: Template) => {
    setPublishing(template);
    setVersion(template.current_version + 1);
  };

  return <div>
    <PageHeader title="Templates de vistoria" description="Crie modelos, prepare rascunhos e publique versões para o aplicativo." actions={<Button onClick={() => setCreateOpen(true)}><Plus aria-hidden="true" />Novo template</Button>} />
    {query.isPending ? <div className="grid gap-4 md:grid-cols-2" aria-label="Carregando templates">{Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-52" />)}</div> : query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : templates.length === 0 ? <EmptyState icon={ClipboardList} title="Nenhum template cadastrado" description="Crie um modelo para definir as seções e os itens das vistorias." action={<Button onClick={() => setCreateOpen(true)}><Plus aria-hidden="true" />Novo template</Button>} /> : <>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{templates.map((template) => <Card key={template.id}><CardContent className="flex h-full flex-col pt-6"><div className="flex items-start justify-between gap-3"><div><h2 className="font-semibold">{template.name}</h2><p className="mt-1 text-sm text-muted-foreground">{kindLabels[template.kind]}</p></div><div className="flex flex-wrap justify-end gap-1">{template.status === "active" && template.current_version === 0 ? <Badge variant="outline">Rascunho</Badge> : null}<Badge variant={template.status === "active" ? "secondary" : "outline"}>{template.status === "active" ? "Ativo" : "Arquivado"}</Badge></div></div><p className="mt-4 text-sm text-muted-foreground">{template.current_version > 0 ? `Versão publicada: v${template.current_version}` : "Nenhuma versão publicada (abra o editor para ver o rascunho)"}</p><div className="mt-auto flex flex-wrap gap-2 pt-5"><Button size="sm" variant="outline" asChild><Link to="/cadastros/templates/$id" params={{ id: template.id }}><Pencil aria-hidden="true" />Abrir editor</Link></Button>{template.status === "active" ? <><Button size="sm" variant="outline" disabled={copy.isPending} onClick={() => copy.mutate(template)}><Copy aria-hidden="true" />{copy.isPending && copy.variables?.id === template.id ? "Copiando…" : "Copiar"}</Button><Button size="sm" variant="outline" onClick={() => openPublish(template)}><Send aria-hidden="true" />Publicar versão</Button><Button size="sm" variant="ghost" disabled={archive.isPending} onClick={() => { if (window.confirm(`Arquivar o template “${template.name}”? As versões e o histórico serão preservados.`)) archive.mutate(template); }}><Archive aria-hidden="true" />Arquivar</Button></> : null}</div></CardContent></Card>)}</div>
      {query.hasNextPage ? <div className="mt-4 text-center"><Button variant="outline" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>{query.isFetchingNextPage ? "Carregando…" : "Carregar mais templates"}</Button></div> : null}
    </>}
    <Dialog open={createOpen} onOpenChange={setCreateOpen}><DialogContent><DialogHeader><DialogTitle>Novo template</DialogTitle><DialogDescription>Depois de criar, use o editor para adicionar seções, itens e regras de não conformidade.</DialogDescription></DialogHeader><form className="space-y-4" onSubmit={(event: FormEvent) => { event.preventDefault(); create.mutate(); }}>
      <div><Label htmlFor="template-name">Nome</Label><Input id="template-name" className="mt-2" required minLength={3} value={name} onChange={(event) => setName(event.target.value)} placeholder="Ex.: Vistoria diária de cavalo" /></div>
      <div><Label htmlFor="template-kind">Tipo</Label><Select value={kind} onValueChange={(value) => setKind(value as Schema["TemplateKind"])}><SelectTrigger id="template-kind" className="mt-2"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(kindLabels).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div>
      <DialogFooter><Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancelar</Button><Button type="submit" disabled={create.isPending || !name.trim()}>{create.isPending ? "Criando…" : "Criar template"}</Button></DialogFooter>
    </form></DialogContent></Dialog>
    <Dialog open={Boolean(publishing)} onOpenChange={(open) => { if (!open) setPublishing(undefined); }}><DialogContent><DialogHeader><DialogTitle>Publicar versão</DialogTitle><DialogDescription>Informe o rascunho que será publicado em “{publishing?.name}”. A versão publicada anterior continuará no histórico.</DialogDescription></DialogHeader><form onSubmit={(event) => { event.preventDefault(); if (publishing) publish.mutate({ id: publishing.id, v: version }); }}>
      <Label htmlFor="publish-version">Número da versão</Label><Input id="publish-version" className="mt-2" type="number" min={1} step={1} required value={version} onChange={(event) => setVersion(Number(event.target.value))} />
      <DialogFooter className="mt-5"><Button type="button" variant="outline" onClick={() => setPublishing(undefined)}>Cancelar</Button><Button type="submit" disabled={publish.isPending || version < 1}>{publish.isPending ? "Publicando…" : "Publicar versão"}</Button></DialogFooter>
    </form></DialogContent></Dialog>
  </div>;
}
