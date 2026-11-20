import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Archive, ClipboardList, Copy, Download, Link2, MoreVertical, Pencil, Plus, Search, Upload } from "lucide-react";
import {
  Badge, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuTrigger, EmptyState, Input, Label, Skeleton, Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { api } from "../../lib/api";
import { ACCESS_KEYS, useAccess } from "../../lib/access-projection";
import { unwrap, useBusinessContext, type Schema } from "../shared/api";
import { ConfirmDialog } from "../shared/confirm-dialog";
import { friendlyError, UserError } from "../shared/errors";
import { MISSING_VALUE } from "../shared/labels";
import { notify } from "../shared/notify";
import { ErrorState, formatDateTime, PageHeader } from "../shared/states";
import { EMPTY_TABLE_TEXT } from "../shared/table-format";
import { canGenerateLink } from "./form-links/form-link-logic";
import { FormLinksDialog, type FormLinksView } from "./form-links/form-links-dialog";
import { copyName, copySourceVersion } from "./template-editor/copy-template";
import { RenameTemplateDialog } from "./template-editor/rename-template-dialog";
import { clearSourceSettings } from "./template-editor/settings";
import { releaseLock, tryAcquireLock } from "./template-editor/single-flight";
import {
  buildExportFile, downloadTextFile, exportFileName, exportMenuChoices, exportSourceVersion, exportSuccessMessage,
  importedTemplateName, importSuccessMessage, MAX_FILE_BYTES, parseImportText, serializeExportFile,
  type ExportTarget, type TemplateKind,
} from "./template-editor/template-file";
import {
  ARCHIVE_WORD, canSubmitTemplateName, filterByTitle, KIND_LABELS, MAX_TEMPLATE_NAME_LENGTH, MIN_TEMPLATE_NAME_LENGTH,
  realizedText, situationText, templateNameError, templateNameLength, templateSituation,
} from "./templates-list";
import { TOUR } from "../treinamento/tour-ids";

type Template = Schema["Template"];

class CopyPartialError extends UserError {}

/** Textos de cada fluxo que cria um formulário novo já com conteúdo (duplicar, importar). */
const DUPLICATE_WORDS = { done: "duplicado", again: "duplique" };
const IMPORT_WORDS = { done: "importado", again: "importe" };

/**
 * Cria o formulário e um RASCUNHO com o conteúdo, nunca publica. São três chamadas, não atômicas: se a
 * criação do formulário falhar, nada ficou; se falhar depois, o formulário existe sem conteúdo e a mensagem diz o que fazer.
 */
async function createFormWithDraft(title: string, kind: Template["kind"], schema: Schema["TemplateSchema"], words: { done: string; again: string }) {
  let created: Template;
  try {
    created = await unwrap(api.POST("/templates", { body: { name: title, kind } }));
  } catch (error) {
    throw new UserError(`Nada foi ${words.done}. Não foi possível criar “${title}”. ${friendlyError(error, { keepDetail: true })}`);
  }
  try {
    const empty = await unwrap(api.POST("/templates/{id}/versions", { params: { path: { id: created.id } } }));
    const draft = await unwrap(api.PATCH("/templates/{id}/versions/{v}", { params: { path: { id: created.id, v: empty.version } }, body: schema }));
    return { created, draft };
  } catch (error) {
    throw new CopyPartialError(`O formulário “${title}” foi criado, mas o conteúdo não foi gravado. ${friendlyError(error, { keepDetail: true })} Abra “${title}” na lista e monte as questões pelo editor, ou arquive-o e ${words.again} de novo.`);
  }
}

/** Busca todos os formulários ativos da empresa para evitar colisão de nomes na importação. */
async function listActiveTemplates(fallback: readonly Template[]): Promise<Pick<Template, "name" | "status">[]> {
  try {
    const collected: Template[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 25; page += 1) {
      const response = await unwrap(api.GET("/templates", { params: { query: { status: "active", cursor, limit: 200 } } }));
      collected.push(...response.items);
      if (!response.next_cursor) break;
      cursor = response.next_cursor;
    }
    return collected;
  } catch {
    return [...fallback];
  }
}

export function TemplatesPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { tenantId } = useBusinessContext();
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const createLockRef = useRef(false);
  const [name, setName] = useState("");
  const [term, setTerm] = useState("");
  const [archiving, setArchiving] = useState<Template>();
  const [renaming, setRenaming] = useState<Template>();
  const [links, setLinks] = useState<{ template: Template; view: FormLinksView }>();
  const linksEnabled = useAccess().isEnabled(ACCESS_KEYS.portaisExternos);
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
  // Só o nome: o tipo começa como "Personalizado" e o formulário é montado no editor.
  const create = useMutation({
    // Cria o formulário e já o primeiro rascunho: quem clicou em "Novo formulário" quer montar as
    // questões, não passar por uma tela vazia. Se o rascunho falhar, o editor oferece criá-lo.
    mutationFn: async (title: string) => {
      const created = await unwrap(api.POST("/templates", { body: { name: title, kind: "custom" } }));
      await unwrap(api.POST("/templates/{id}/versions", { params: { path: { id: created.id } } })).catch(() => undefined);
      return created;
    },
    onSuccess: (created) => {
      notify.success(`Formulário “${created.name}” criado. Agora adicione as questões.`);
      setCreateOpen(false);
      setName("");
      refresh();
      void navigate({ to: "/cadastros/templates/$id", params: { id: created.id } });
    },
    onError: (error) => notify.errorText(friendlyError(error, { fallback: "Não foi possível criar o formulário.", keepDetail: true })),
  });
  const copy = useMutation({
    mutationFn: async (original: Template) => {
      // 1. Lê o schema da última versão do original.
      let source: Schema["TemplateSchema"];
      try {
        const list = await unwrap(api.GET("/templates/{id}/versions", { params: { path: { id: original.id } } }));
        const version = copySourceVersion(list.items);
        if (!version) throw new UserError("O formulário ainda não tem nenhuma versão para duplicar. Monte uma versão pelo editor e tente de novo.");
        source = version.schema;
      } catch (error) {
        if (error instanceof UserError) throw error;
        throw new UserError(`Nada foi duplicado. Não foi possível ler a última versão de “${original.name}”. ${friendlyError(error)}`);
      }
      // 2 e 3. Cria o formulário da cópia e o rascunho com o conteúdo (sem a identificação de origem do formulário importado).
      return createFormWithDraft(copyName(original.name), original.kind, clearSourceSettings(source), DUPLICATE_WORDS);
    },
    onSuccess: ({ created }) => {
      notify.success(`Cópia “${created.name}” criada em rascunho.`);
      refresh();
      void navigate({ to: "/cadastros/templates/$id", params: { id: created.id } });
    },
    onError: (error) => {
      notify.error(error);
      if (error instanceof CopyPartialError) refresh();
    },
  });
  // Exportar: permite escolher entre publicada e rascunho quando ambos existem, e diz a versão no arquivo e no aviso.
  const exportForm = useMutation({
    mutationFn: async ({ template, target }: { template: Template; target: ExportTarget }) => {
      let version: Schema["TemplateVersion"];
      try {
        const list = await unwrap(api.GET("/templates/{id}/versions", { params: { path: { id: template.id } } }));
        const found = exportSourceVersion(list.items, target);
        if (!found) {
          throw new UserError(
            target === "published"
              ? "O formulário ainda não tem versão publicada para exportar."
              : target === "draft"
                ? "O formulário não tem rascunho em aberto para exportar."
                : "O formulário ainda não tem nenhuma versão para exportar. Monte uma versão pelo editor e tente de novo.",
          );
        }
        if (found.schema.sections.length === 0) {
          throw new UserError(
            found.status === "draft"
              ? "O rascunho ainda não tem nenhuma seção para exportar. Adicione as questões pelo editor e tente de novo."
              : "O formulário ainda não tem nenhuma seção para exportar. Adicione as questões pelo editor e tente de novo.",
          );
        }
        version = found;
      } catch (error) {
        if (error instanceof UserError) throw error;
        throw new UserError(`Não foi possível ler a versão de “${template.name}”. ${friendlyError(error)}`);
      }
      const fileName = exportFileName(template.name, version);
      downloadTextFile(fileName, serializeExportFile(buildExportFile({ name: template.name, kind: template.kind as TemplateKind }, version.schema)));
      return { fileName, version };
    },
    onSuccess: ({ fileName, version }, { template }) => notify.success(exportSuccessMessage(template.name, version, fileName)),
    onError: (error) => notify.error(error),
  });
  // Importar: cria o formulário com nome único entre os não arquivados e abre o rascunho no editor.
  const importForm = useMutation({
    mutationFn: async (file: { name: string; kind: TemplateKind; schema: Schema["TemplateSchema"] }) => {
      const existing = await listActiveTemplates(all);
      const targetName = importedTemplateName(file.name, existing);
      const result = await createFormWithDraft(targetName, file.kind, file.schema, IMPORT_WORDS);
      return { ...result, originalName: file.name };
    },
    onSuccess: ({ created, originalName }) => {
      notify.success(importSuccessMessage(originalName, created.name));
      refresh();
      void navigate({ to: "/cadastros/templates/$id", params: { id: created.id } });
    },
    onError: (error) => {
      notify.error(error);
      if (error instanceof CopyPartialError) refresh();
    },
  });
  const fileInput = useRef<HTMLInputElement>(null);
  const chooseFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ""; // permite escolher o mesmo arquivo de novo
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".json")) { notify.errorText("Escolha um arquivo .json exportado pelo sistema."); return; }
    let text = "";
    if (file.size <= MAX_FILE_BYTES) {
      try {
        text = await file.text();
      } catch {
        notify.errorText("Não foi possível ler este arquivo. Tente escolher de novo.");
        return;
      }
    }
    const parsed = parseImportText(text, file.size);
    if (!parsed.ok) { notify.errorText(parsed.message); return; }
    importForm.mutate(parsed);
  };
  const archive = useMutation({
    mutationFn: (template: Template) => unwrap(api.POST("/templates/{id}/archive", { params: { path: { id: template.id } } })),
    onSuccess: (_result, template) => {
      notify.success(`Formulário “${template.name}” arquivado. Os checklists já realizados continuam guardados.`);
      setArchiving(undefined);
      refresh();
    },
    onError: (error) => notify.error(error, "Não foi possível arquivar o formulário."),
  });

  const all = query.data?.pages.flatMap((page) => page.items) ?? [];
  const templates = filterByTitle(all, term);
  const isCreating = creating || create.isPending;
  const nameCount = templateNameLength(name);
  const nameOverLimit = nameCount > MAX_TEMPLATE_NAME_LENGTH || templateNameLength(name.trim()) > MAX_TEMPLATE_NAME_LENGTH;
  const openCreateDialog = () => {
    setName("");
    setCreateOpen(true);
  };
  const closeCreateDialog = () => {
    if (isCreating) return;
    setCreateOpen(false);
    setName("");
  };
  const submitCreate = (event: FormEvent) => {
    event.preventDefault();
    const problem = templateNameError(name);
    if (problem) {
      notify.errorText(problem);
      return;
    }
    if (!tryAcquireLock(createLockRef)) return;
    setCreating(true);
    create.mutate(name.trim(), {
      onSettled: () => {
        releaseLock(createLockRef);
        setCreating(false);
      },
    });
  };

  return <div>
    <PageHeader title="Formulários" description="Crie os modelos de checklist que os motoristas preenchem no aplicativo." actions={<div className="flex flex-wrap gap-2"><Button variant="outline" disabled={importForm.isPending} onClick={() => fileInput.current?.click()}><Upload aria-hidden="true" />{importForm.isPending ? "Importando…" : "Importar formulário"}</Button><Button onClick={openCreateDialog} data-tour={TOUR.formulariosNovo}><Plus aria-hidden="true" />Novo formulário</Button></div>} />
    <input ref={fileInput} type="file" accept=".json,application/json" className="hidden" tabIndex={-1} aria-hidden="true" onChange={(event) => void chooseFile(event)} />
    {query.isPending ? <div className="space-y-2" aria-label="Carregando formulários">{Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-12 w-full" />)}</div>
      : query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      : all.length === 0 ? <EmptyState icon={ClipboardList} title="Nenhum formulário cadastrado" description="Crie o primeiro formulário e adicione as questões que o motorista vai responder no aplicativo." action={<Button onClick={openCreateDialog}><Plus aria-hidden="true" />Novo formulário</Button>} />
      : <>
        <div className="mb-4 max-w-sm">
          <Label htmlFor="template-search" className="sr-only">Pesquisar formulário pelo título</Label>
          <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><Input id="template-search" className="bg-card pl-9" placeholder="Pesquisar pelo título" value={term} onChange={(event) => setTerm(event.target.value)} /></div>
        </div>
        <div className="overflow-hidden rounded-lg border bg-card" data-tour={TOUR.formulariosLista}>
          <Table>
            <TableHeader><TableRow>
              <TableHead>Título</TableHead><TableHead>Tipo</TableHead><TableHead>Descrição</TableHead><TableHead>Última edição</TableHead>
              <TableHead className="text-right">Realizados <span className="font-normal italic text-muted-foreground">(últimos 30 dias)</span></TableHead>
              <TableHead>Situação</TableHead><TableHead className="sticky right-0 z-10 w-12 bg-card shadow-[-1px_0_0_0_var(--border)]"><span className="sr-only">Ações</span></TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {templates.length === 0 ? <TableRow><TableCell colSpan={7} className="py-8 text-center text-muted-foreground">{EMPTY_TABLE_TEXT} Nenhum formulário tem esse título.</TableCell></TableRow> : null}
              {templates.map((template) => {
                const situation = templateSituation(template);
                const exportChoices = exportMenuChoices(template);
                return <TableRow key={template.id} className="group">
                  <TableCell className="font-medium"><Link to="/cadastros/templates/$id" params={{ id: template.id }} title={template.name} className="block max-w-44 truncate hover:underline md:max-w-48 2xl:max-w-72">{template.name}</Link></TableCell>
                  <TableCell>{KIND_LABELS[template.kind]}</TableCell>
                  <TableCell><span className="block max-w-36 truncate md:max-w-40 2xl:max-w-64" title={template.description}>{template.description?.trim() || MISSING_VALUE}</span></TableCell>
                  <TableCell className="whitespace-nowrap">{template.updated_at ? formatDateTime(template.updated_at) : MISSING_VALUE}</TableCell>
                  <TableCell className="text-right tabular-nums">{realizedText(template.checklists_last_30d)}</TableCell>
                  <TableCell><div className="flex flex-wrap gap-1"><Badge variant={situation === "published" ? "secondary" : "outline"}>{situationText(template)}</Badge>{situation === "published" && template.has_draft ? <Badge variant="outline">Com rascunho novo</Badge> : null}</div></TableCell>
                  <TableCell className="sticky right-0 z-10 bg-card shadow-[-1px_0_0_0_var(--border)] group-hover:bg-muted group-has-aria-expanded:bg-muted">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={`Ações do formulário ${template.name}`}><MoreVertical aria-hidden="true" /></Button></DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => void navigate({ to: "/cadastros/templates/$id", params: { id: template.id } })}><Pencil aria-hidden="true" />Editar</DropdownMenuItem>
                        {situation !== "archived" ? <DropdownMenuItem onSelect={() => setRenaming(template)}><Pencil aria-hidden="true" />Renomear</DropdownMenuItem> : null}
                        {canGenerateLink(template, linksEnabled) ? <DropdownMenuItem onSelect={() => setLinks({ template, view: "generate" })}><Link2 aria-hidden="true" />Gerar link de preenchimento</DropdownMenuItem> : null}
                        {situation !== "draft" ? <DropdownMenuItem onSelect={() => setLinks({ template, view: "list" })}><Link2 aria-hidden="true" />Links de preenchimento</DropdownMenuItem> : null}
                        {exportChoices.length > 0
                          ? exportChoices.map((choice) => (
                              <DropdownMenuItem
                                key={choice.target}
                                disabled={exportForm.isPending}
                                onSelect={() => exportForm.mutate({ template, target: choice.target })}
                              >
                                <Download aria-hidden="true" />
                                {exportForm.isPending && exportForm.variables?.template.id === template.id && exportForm.variables?.target === choice.target
                                  ? choice.pendingLabel
                                  : choice.label}
                              </DropdownMenuItem>
                            ))
                          : (
                            <DropdownMenuItem disabled={exportForm.isPending} onSelect={() => exportForm.mutate({ template, target: "auto" })}>
                              <Download aria-hidden="true" />
                              {exportForm.isPending && exportForm.variables?.template.id === template.id ? "Exportando…" : "Exportar"}
                            </DropdownMenuItem>
                          )}
                        {situation !== "archived" ? <>
                          <DropdownMenuItem disabled={copy.isPending} onSelect={() => copy.mutate(template)}><Copy aria-hidden="true" />{copy.isPending && copy.variables?.id === template.id ? "Duplicando…" : "Duplicar"}</DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => setArchiving(template)}><Archive aria-hidden="true" />Arquivar</DropdownMenuItem>
                        </> : null}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>;
              })}
            </TableBody>
          </Table>
        </div>
        {query.hasNextPage ? <div className="mt-4 text-center"><Button variant="outline" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>{query.isFetchingNextPage ? "Carregando…" : "Carregar mais formulários"}</Button></div> : null}
      </>}
    <Dialog open={createOpen} onOpenChange={(open) => { if (open) setCreateOpen(true); else closeCreateDialog(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Novo formulário</DialogTitle><DialogDescription>Dê um nome ao formulário. Em seguida você adiciona as questões no editor.</DialogDescription></DialogHeader>
        <form className="space-y-4" onSubmit={submitCreate}>
          <div>
            <Label htmlFor="template-name">Nome do formulário</Label>
            <Input
              id="template-name"
              className="mt-2"
              required
              minLength={MIN_TEMPLATE_NAME_LENGTH}
              maxLength={MAX_TEMPLATE_NAME_LENGTH}
              autoFocus
              value={name}
              aria-describedby="template-name-hint"
              aria-invalid={nameOverLimit || undefined}
              onChange={(event) => setName(event.target.value)}
              placeholder="Ex.: Checklist diário de cavalo"
            />
            <div id="template-name-hint" className="mt-1.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span className={nameOverLimit ? "text-status-fail" : undefined}>
                {nameOverLimit ? `O nome do formulário pode ter no máximo ${MAX_TEMPLATE_NAME_LENGTH} caracteres.` : `Até ${MAX_TEMPLATE_NAME_LENGTH} caracteres.`}
              </span>
              <span className={nameOverLimit ? "font-medium text-status-fail tabular-nums" : "tabular-nums"}>
                {nameCount}/{MAX_TEMPLATE_NAME_LENGTH}
              </span>
            </div>
          </div>
          <DialogFooter><Button type="button" variant="outline" disabled={isCreating} onClick={closeCreateDialog}>Cancelar</Button><Button type="submit" disabled={isCreating || !canSubmitTemplateName(name)}>{isCreating ? "Criando…" : "Próximo"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    {renaming ? <RenameTemplateDialog key={renaming.id} templateId={renaming.id} currentName={renaming.name} onClose={() => setRenaming(undefined)} /> : null}
    {links ? <FormLinksDialog key={`${links.template.id}:${links.view}`} template={links.template} initialView={links.view} canGenerate={canGenerateLink(links.template, linksEnabled)} onClose={() => setLinks(undefined)} /> : null}
    <ConfirmDialog
      open={Boolean(archiving)}
      onOpenChange={(open) => { if (!open) setArchiving(undefined); }}
      variant="typed"
      confirmWord={ARCHIVE_WORD}
      title={`Arquivar o formulário “${archiving?.name ?? ""}”?`}
      description="Ele deixa de aparecer no aplicativo para novos checklists. Arquivar não apaga nada: os checklists já realizados com ele continuam guardados e visíveis."
      confirmLabel="Arquivar"
      pending={archive.isPending}
      onConfirm={() => { if (archiving) archive.mutate(archiving); }}
    />
  </div>;
}
