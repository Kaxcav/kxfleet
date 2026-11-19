import { useEffect, useRef, useState, type ReactNode } from "react";
import { DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useBlocker, useSearch } from "@tanstack/react-router";
import { ArrowLeft, ClipboardList, Plus, Save, Send, ShieldCheck } from "lucide-react";
import { Alert, AlertDescription, AlertTitle, Badge, Button, Card, CardContent, EmptyState, Tabs, TabsContent, TabsList, TabsTrigger } from "ui";
import { api } from "../../../lib/api";
import { bootstrapQueryOptions } from "../../../lib/auth";
import { unwrap, type Schema } from "../../shared/api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { friendlyError } from "../../shared/errors";
import { plural } from "../../shared/labels";
import { notify } from "../../shared/notify";
import { formatDateTime } from "../../shared/states";
import { TOUR } from "../../treinamento/tour-ids";
import { autoCodeFor } from "./codes";
import { BulkAddDialog } from "./bulk-add-dialog";
import { addBulkItems } from "./bulk-add";
import { EDITOR_SCREEN_READER_INSTRUCTIONS, editorCollisionDetection, editorDndAnnouncements, editorKeyboardCoordinates } from "./editor-dnd";
import { EditorHeader } from "./editor-header";
import { SectionCard } from "./section-card";
import { releaseLock, tryAcquireLock } from "./single-flight";
import { useLocalDraft } from "./use-local-draft";
import { changeItemType, draftSaveMessage, flatItems, fromSchema, itemsBefore, jumpTargetsAfter, listProblems, newItem, newSection, patchConfig, patchItem, rewriteCodeReferences, sanitizeJumps, toSchema } from "./schema";
import { SettingsPanel } from "./settings-panel";
import { addItemNextTo, duplicateItem, duplicateSection, duplicateSectionNotice, filledItemCount, isBlankItem, moveItem, moveSection, sectionNeedsRemoveConfirmation } from "./structure";
import { patchSettings, readSettings, validateSettings, type SettingsDef } from "./settings";
import type { CustomFieldOption, EditorSection, SectionCallbacks } from "./types";

interface EditorWorkspaceProps {
  templateId: string;
  templateName: string;
  draft: Schema["TemplateVersion"];
  categories: Schema["NCCategory"][];
  customFields: CustomFieldOption[] | undefined;
  onNewDraft(): void;
  creatingNext: boolean;
  /** Abre a versão só para leitura (publicada, substituída ou template arquivado). */
  readOnly?: boolean;
  /** Mostra "Criar próximo rascunho" (só em leitura de template ativo sem rascunho). */
  canCreateDraft?: boolean;
  /** Ações extras do cabeçalho (links de preenchimento). */
  extraActions?: ReactNode;
}

export function EditorWorkspace({ templateId, templateName, draft, categories, customFields, onNewDraft, creatingNext, readOnly = false, canCreateDraft = false, extraActions }: EditorWorkspaceProps) {
  const queryClient = useQueryClient();
  const [doc] = useState(() => fromSchema(draft.schema));
  const [sections, setSections] = useState<EditorSection[]>(doc.sections);
  // Campos fora de `sections` (settings etc.): o painel edita `settings`; o resto segue intacto.
  const [extras, setExtras] = useState<Record<string, unknown>>(doc.extras);
  const [versionStatus, setVersionStatus] = useState(draft.status);
  const [dirty, setDirty] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  // Remoção que espera confirmação (seção com questões preenchidas ou questão já preenchida).
  const [bulkSectionId, setBulkSectionId] = useState<string>();
  const [removal, setRemoval] = useState<{ kind: "item" | "section"; id: string }>();
  const [sectionNotice, setSectionNotice] = useState<{ sectionId: string; message: string }>();
  // Questão/seção que acabou de ser criada: recebe foco e rolagem quando aparece na tela.
  const focusId = useRef<string | undefined>(undefined);
  // Abas: "?tab=detalhes" abre direto nas configurações; qualquer outro valor abre em "Questões".
  const search = useSearch({ strict: false }) as { tab?: unknown; tenant?: string };
  const [tab, setTab] = useState(search.tab === "detalhes" ? "detalhes" : "questoes");
  // Nomes internos que já vinham da versão carregada: o nome na tela nunca os altera (preserva saltos e referências).
  const [lockedItemCodes] = useState(() => new Set(flatItems(doc.sections).map((item) => item.def.code).filter(Boolean)));
  const [lockedSectionCodes] = useState(() => new Set(doc.sections.map((section) => section.code).filter(Boolean)));
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: editorKeyboardCoordinates }));
  const editable = versionStatus === "draft" && !readOnly;
  const isArchived = readOnly && !canCreateDraft;
  const settings = readSettings(extras);

  // Sair com alterações não salvas: pergunta antes (menu, "Voltar", botão voltar do navegador) e avisa ao fechar a aba.
  const hasUnsaved = dirty && editable;
  const blocker = useBlocker({ shouldBlockFn: () => hasUnsaved, enableBeforeUnload: () => hasUnsaved, disabled: !hasUnsaved, withResolver: true });
  // Pendências que impedem PUBLICAR (cada uma aponta a seção/questão). Salvar rascunho só exige a estrutura mínima.
  const settingsProblem = validateSettings(settings);
  const problems = listProblems(sections, categories.map((category) => category.code), customFields?.map((field) => field.code));
  const pendingCount = problems.length + (settingsProblem ? 1 : 0);
  const saveBlocker = draftSaveMessage(sections);

  // Cópia local (navegador): chave por empresa + usuário + formulário + versão.
  const { data: bootstrap } = useQuery(bootstrapQueryOptions(search.tenant));
  const localDraft = useLocalDraft({
    identity: { tenantId: bootstrap?.active_tenant.id ?? "", userId: bootstrap?.user.id ?? "", templateId, version: draft.version },
    enabled: versionStatus === "draft" && !readOnly,
    serverSchema: draft.schema,
    sections,
    extras,
    dirty,
  });
  const recoverLocalCopy = () => {
    if (!localDraft.recoverable) return;
    const recovered = fromSchema(localDraft.recoverable.schema);
    setSections(recovered.sections);
    setExtras(recovered.extras);
    setDirty(true);
    localDraft.acknowledge();
    notify.success("Alterações recuperadas. Salve o rascunho para guardá-las no sistema.");
  };

  useEffect(() => {
    const id = focusId.current;
    const field = id ? document.getElementById(`${id}-label`) : null;
    if (!field) return;
    focusId.current = undefined;
    field.scrollIntoView({ block: "center" });
    field.focus({ preventScroll: true });
  }, [sections]);

  /** Leva a tela até a questão/seção da pendência e foca o primeiro campo dela. */
  const goTo = (id: string) => {
    setTab("questoes");
    focusId.current = id;
    setTimeout(() => {
      const field = document.getElementById(`${id}-label`);
      if (!field) return;
      focusId.current = undefined;
      field.scrollIntoView({ block: "center" });
      field.focus({ preventScroll: true });
    }, 0);
  };

  const commit = (next: EditorSection[]) => { setSections(next); setDirty(true); };
  /** Operações estruturais (remover/reordenar): limpa saltos que ficaram inválidos e avisa. */
  const commitStructural = (next: EditorSection[]) => {
    const { sections: clean, cleared } = sanitizeJumps(next);
    commit(clean);
    for (const message of cleared) notify.warning(message);
  };
  const changeSettings = (patch: Partial<SettingsDef>) => { setExtras(patchSettings(extras, patch)); setDirty(true); };
  const mapItem = (itemId: string, update: (def: EditorSection["items"][number]["def"]) => EditorSection["items"][number]["def"]) =>
    commit(sections.map((section) => ({ ...section, items: section.items.map((item) => (item.id === itemId ? { ...item, def: update(item.def) } : item)) })));

  const removeItemNow = (itemId: string) => commitStructural(sections.map((section) => ({ ...section, items: section.items.filter((item) => item.id !== itemId) })));
  const removeSectionNow = (id: string) => commitStructural(sections.filter((section) => section.id !== id));
  const confirmRemoval = () => {
    if (removal?.kind === "section") removeSectionNow(removal.id);
    if (removal?.kind === "item") removeItemNow(removal.id);
    setRemoval(undefined);
  };
  const bulkSection = sections.find((section) => section.id === bulkSectionId);
  const removingSection = removal?.kind === "section" ? sections.find((section) => section.id === removal.id) : undefined;
  const removingItem = removal?.kind === "item" ? flatItems(sections).find((item) => item.id === removal.id) : undefined;
  const removalName = removingSection ? (removingSection.label.trim() || removingSection.code || "sem nome") : (removingItem?.def.label.trim() || removingItem?.def.code || "sem nome");

  const callbacks: SectionCallbacks = {
    updateSection: (id, patch) => {
      const current = sections.find((section) => section.id === id);
      let effective = patch;
      if (current && patch.label !== undefined && patch.code === undefined) {
        const others = sections.filter((section) => section.id !== id).map((section) => section.code);
        const code = autoCodeFor({ code: current.code, previousLabel: current.label, nextLabel: patch.label, others, locked: lockedSectionCodes });
        if (code !== undefined) effective = { ...patch, code };
      }
      commit(sections.map((section) => (section.id === id ? { ...section, ...effective } : section)));
    },
    removeSection: (id) => {
      const section = sections.find((entry) => entry.id === id);
      if (section && sectionNeedsRemoveConfirmation(section)) setRemoval({ kind: "section", id });
      else commitStructural(sections.filter((entry) => entry.id !== id));
    },
    duplicateSection: (id) => {
      const result = duplicateSection(sections, id);
      if (!result) return;
      commit(result.sections);
      focusId.current = result.firstItemId ?? result.newSectionId;
      const notice = duplicateSectionNotice(result);
      if (notice) {
        setSectionNotice({ sectionId: result.newSectionId, message: notice });
        notify.warning(notice);
      } else {
        setSectionNotice(undefined);
      }
    },
    moveSection: (id, direction) => {
      const result = moveSection(sections, id, direction);
      if (!result) return;
      commit(result.sections);
      focusId.current = id;
      for (const message of result.cleared) notify.warning(message);
    },
    updateItem: (itemId, patch) => {
      const current = flatItems(sections).find((item) => item.id === itemId)?.def;
      let effective = patch;
      if (current && patch.label !== undefined && patch.code === undefined) {
        const others = flatItems(sections).filter((item) => item.id !== itemId).map((item) => item.def.code);
        const code = autoCodeFor({ code: current.code, previousLabel: current.label, nextLabel: patch.label, others, locked: lockedItemCodes });
        if (code !== undefined) effective = { ...patch, code };
      }
      const updated = sections.map((section) => ({ ...section, items: section.items.map((item) => (item.id === itemId ? { ...item, def: patchItem(item.def, effective) } : item)) }));
      // Se o nome interno acompanhou o nome na tela, saltos que apontavam para o antigo acompanham também.
      commit(current && effective !== patch ? rewriteCodeReferences(updated, current.code, effective.code ?? current.code) : updated);
    },
    updateConfig: (itemId, patch) => mapItem(itemId, (def) => patchConfig(def, patch)),
    renameItemCode: (_itemId, oldCode, newCode) => {
      const next = rewriteCodeReferences(sections, oldCode, newCode);
      if (next !== sections) commit(next);
    },
    changeType: (itemId, type) => mapItem(itemId, (def) => changeItemType(def, type)),
    removeItem: (itemId) => {
      const def = flatItems(sections).find((item) => item.id === itemId)?.def;
      if (def && !isBlankItem(def)) setRemoval({ kind: "item", id: itemId });
      else removeItemNow(itemId);
    },
    duplicateItem: (itemId) => {
      const result = duplicateItem(sections, itemId);
      if (!result) return;
      commit(result.sections);
      focusId.current = result.newItemId;
      for (const message of result.cleared) notify.warning(message);
    },
    addItemNextTo: (itemId, where) => {
      const result = addItemNextTo(sections, itemId, where);
      if (!result) return;
      commit(result.sections);
      focusId.current = result.newItemId;
    },
    moveItem: (itemId, direction) => {
      const result = moveItem(sections, itemId, direction);
      if (!result) return;
      commit(result.sections);
      focusId.current = itemId;
      for (const message of result.cleared) notify.warning(message);
    },
    openBulkAdd: (sectionId) => setBulkSectionId(sectionId),
    addItem: (sectionId) => commit(sections.map((section) => (section.id === sectionId ? { ...section, items: [...section.items, newItem()] } : section))),
  };

  const [saving, setSaving] = useState(false);
  const saveLockRef = useRef(false);
  const save = useMutation({
    mutationFn: async (publishAfterSaving: boolean) => {
      const saved = await unwrap(api.PATCH("/templates/{id}/versions/{v}", { params: { path: { id: templateId, v: draft.version } }, body: toSchema({ extras, sections }) }));
      if (!publishAfterSaving) return saved;
      return unwrap(api.POST("/templates/{id}/versions/{v}/publish", { params: { path: { id: templateId, v: draft.version } } }));
    },
    onSuccess: (version, publishAfterSaving) => {
      setVersionStatus(version.status);
      setDirty(false);
      localDraft.clear();
      void queryClient.invalidateQueries({ queryKey: ["template-versions", templateId] });
      void queryClient.invalidateQueries({ queryKey: ["templates"] });
      void queryClient.invalidateQueries({ queryKey: ["reference"] });
      setPublishOpen(false);
      notify.success(publishAfterSaving ? `Formulário "${templateName}" publicado (versão ${version.version}). Vale no aplicativo na próxima sincronização.` : `Rascunho do formulário "${templateName}" salvo.`);
    },
    onError: (error, publishAfterSaving) => {
      setPublishOpen(false);
      const fallback = publishAfterSaving ? "Não foi possível publicar o formulário. Nada foi publicado; tente de novo." : "Não foi possível salvar o rascunho. Tente de novo.";
      notify.errorText(friendlyError(error, { fallback, keepDetail: true }));
    },
  });
  const isSaving = saving || save.isPending;
  const triggerSave = (publishAfterSaving: boolean) => {
    if (!editable) return;
    if (publishAfterSaving && pendingCount > 0) return;
    if (!publishAfterSaving && (Boolean(saveBlocker) || !dirty)) return;
    if (!tryAcquireLock(saveLockRef)) return;
    setSaving(true);
    save.mutate(publishAfterSaving, {
      onSettled: () => {
        releaseLock(saveLockRef);
        setSaving(false);
      },
    });
  };

  const dragEnd = ({ active, over }: DragEndEvent) => {
    if (!editable || !over || active.id === over.id) return;
    if (active.data.current?.type === "section") {
      const oldIndex = sections.findIndex((section) => section.id === active.id);
      const newIndex = sections.findIndex((section) => section.id === over.id);
      if (oldIndex < 0 || newIndex < 0 || oldIndex === newIndex) return;
      commitStructural(arrayMove(sections, oldIndex, newIndex));
      return;
    }
    if (active.data.current?.type !== "item") return;
    const sourceId = String(active.data.current.sectionId);
    const targetId = over.data.current?.type === "item" ? String(over.data.current.sectionId) : String(over.id);
    const sourceIndex = sections.findIndex((section) => section.id === sourceId);
    const targetIndex = sections.findIndex((section) => section.id === targetId);
    const source = sections[sourceIndex];
    const target = sections[targetIndex];
    if (!source || !target) return;
    const oldIndex = source.items.findIndex((item) => item.id === active.id);
    if (oldIndex < 0) return;
    if (sourceIndex === targetIndex) {
      const newIndex = target.items.findIndex((item) => item.id === over.id);
      if (newIndex < 0) return;
      commitStructural(sections.map((section, index) => (index === sourceIndex ? { ...section, items: arrayMove(section.items, oldIndex, newIndex) } : section)));
      return;
    }
    const moved = source.items[oldIndex];
    if (!moved) return;
    const overIndex = target.items.findIndex((item) => item.id === over.id);
    const insertionIndex = overIndex < 0 ? target.items.length : overIndex;
    commitStructural(sections.map((section, index) => {
      if (index === sourceIndex) return { ...section, items: section.items.filter((item) => item.id !== active.id) };
      if (index === targetIndex) return { ...section, items: [...section.items.slice(0, insertionIndex), moved, ...section.items.slice(insertionIndex)] };
      return section;
    }));
  };

  const totalItems = sections.reduce((total, section) => total + section.items.length, 0);
  // Contagem real de perguntas protegidas (sem selo falso de conformidade).
  const confidentialCount = sections.reduce((total, section) => total + section.items.filter((item) => item.def.confidential).length, 0);

  return <div>
    <Button variant="ghost" size="sm" className="mb-3" asChild><Link to="/cadastros/templates"><ArrowLeft aria-hidden="true" />Voltar para formulários</Link></Button>
    <EditorHeader templateId={templateId} canRename={!isArchived} title={templateName} description={editable ? `Rascunho da versão ${draft.version} · arraste ou use o menu (⋮) para reordenar seções e questões.` : `Versão ${draft.version} (${versionStatus === "published" ? "publicada" : versionStatus === "draft" ? "rascunho" : "substituída"}) · somente leitura.`} actions={<div className="flex flex-wrap gap-2" data-tour={TOUR.editorAcoes}>{extraActions}{editable ? <><Button variant="outline" disabled={isSaving || Boolean(saveBlocker) || !dirty} onClick={() => triggerSave(false)}><Save aria-hidden="true" />{isSaving ? "Salvando…" : "Salvar rascunho"}</Button><Button disabled={isSaving || pendingCount > 0} onClick={() => setPublishOpen(true)}><Send aria-hidden="true" />Salvar e publicar</Button></> : canCreateDraft ? <Button onClick={onNewDraft} disabled={creatingNext}><Plus aria-hidden="true" />{creatingNext ? "Criando…" : "Criar próximo rascunho"}</Button> : null}</div>} />

    <div className="mb-6 max-w-sm">
      <Card className="border-status-ok/30 bg-status-ok/10" data-tour={TOUR.editorProtegidas}><CardContent className="flex items-center justify-between p-4"><div><p className="text-xs font-semibold">Questões protegidas</p><p className="mt-1 font-mono text-2xl font-bold">{confidentialCount} de {totalItems}</p></div><ShieldCheck className="size-8 text-status-ok opacity-80" aria-hidden="true" /></CardContent></Card>
    </div>

    {!editable ? <Alert className="mb-4"><AlertTitle>Versão {versionStatus === "published" ? "publicada" : versionStatus === "draft" ? "em rascunho" : "substituída"}</AlertTitle><AlertDescription>{canCreateDraft ? "Esta versão está somente para leitura. Crie um novo rascunho para continuar editando sem alterar o histórico." : "Esta versão está somente para leitura."}</AlertDescription></Alert> : null}
    {dirty && editable ? <p className="mb-4 text-sm text-muted-foreground" role="status">Há alterações ainda não salvas.</p> : null}
    {localDraft.recoverable && editable ? <Alert className="mb-4" role="alert"><AlertTitle>Encontramos alterações não salvas</AlertTitle><AlertDescription><p>Há uma cópia deste rascunho guardada neste navegador, de {formatDateTime(new Date(localDraft.recoverable.savedAt).toISOString())}, diferente da versão salva no sistema.</p><div className="mt-3 flex flex-wrap gap-2"><Button size="sm" onClick={recoverLocalCopy}>Recuperar alterações não salvas</Button><Button size="sm" variant="outline" onClick={localDraft.discard}>Descartar</Button></div></AlertDescription></Alert> : null}
    {localDraft.saveFailed && editable ? <p className="mb-4 text-sm text-status-warn" role="status">Não foi possível guardar uma cópia de segurança neste navegador. Salve o rascunho para não perder o que você fez.</p> : null}
    {editable && saveBlocker ? <Alert variant="destructive" className="mb-4"><AlertTitle>Não é possível salvar ainda</AlertTitle><AlertDescription>{saveBlocker}</AlertDescription></Alert> : null}
    {editable && pendingCount > 0 ? <Alert className="mb-4" data-testid="pendencias"><AlertTitle>{pendingCount === 1 ? "Falta 1 pendência para publicar" : `Faltam ${pendingCount} pendências para publicar`}</AlertTitle><AlertDescription><p>Você pode salvar o rascunho a qualquer momento. Para publicar, resolva as pendências abaixo.</p><ul className="mt-2 list-disc space-y-1 pl-5">{problems.slice(0, 5).map((entry, index) => <li key={`${entry.itemId ?? entry.sectionId ?? "form"}-${index}`}>{entry.itemId || entry.sectionId ? <button type="button" className="text-left underline underline-offset-2" onClick={() => goTo(entry.itemId ?? entry.sectionId ?? "")}>{entry.message}</button> : entry.message}</li>)}{settingsProblem ? <li><button type="button" className="text-left underline underline-offset-2" onClick={() => setTab("detalhes")}>{settingsProblem}</button></li> : null}</ul>{problems.length > 5 ? <p className="mt-2">E mais {problems.length - 5} {problems.length - 5 === 1 ? "pendência" : "pendências"} nas questões.</p> : null}</AlertDescription></Alert> : null}
    <Tabs value={tab} onValueChange={setTab}>
      <TabsList className="mb-4" data-tour={TOUR.editorAbas}><TabsTrigger value="questoes">Questões</TabsTrigger><TabsTrigger value="detalhes">Detalhes</TabsTrigger></TabsList>
      <TabsContent value="detalhes"><SettingsPanel settings={settings} disabled={!editable} onChange={changeSettings} /></TabsContent>
      <TabsContent value="questoes" data-tour={TOUR.editorQuestoes}>
    {sections.length === 0
      ? <EmptyState icon={ClipboardList} title="O formulário está vazio" description="Adicione a primeira seção para começar a montar o checklist." action={<Button disabled={!editable} onClick={() => commit([newSection()])}><Plus aria-hidden="true" />Adicionar seção</Button>} />
      : <DndContext sensors={sensors} collisionDetection={editorCollisionDetection} accessibility={{ announcements: editorDndAnnouncements, screenReaderInstructions: EDITOR_SCREEN_READER_INSTRUCTIONS }} onDragEnd={dragEnd}><SortableContext items={sections.map((section) => section.id)} strategy={verticalListSortingStrategy}><div className="space-y-4">{sections.map((section, sectionIndex) => <SectionCard key={section.id} section={section} categories={categories} customFields={customFields} targetsFor={(itemId) => jumpTargetsAfter(sections, itemId)} previousFor={(itemId) => itemsBefore(sections, itemId)} canMoveUp={sectionIndex > 0} canMoveDown={sectionIndex < sections.length - 1} notice={sectionNotice?.sectionId === section.id ? sectionNotice.message : undefined} onDismissNotice={() => setSectionNotice(undefined)} disabled={!editable} callbacks={callbacks} />)}</div></SortableContext></DndContext>}
    {editable ? <div className="mt-4 flex flex-wrap items-center gap-3"><Button variant="outline" onClick={() => commit([...sections, newSection()])}><Plus aria-hidden="true" />Adicionar seção</Button><Badge variant="secondary">{plural(sections.length, "seção", "seções")} · {plural(totalItems, "item", "itens")}</Badge></div> : null}
      </TabsContent>
    </Tabs>

    <ConfirmDialog open={publishOpen} onOpenChange={(open) => { if (!isSaving) setPublishOpen(open); }} title={`Publicar a versão ${draft.version} para todos os motoristas?`} description="Passa a valer no aplicativo na próxima vez que ele sincronizar; quem já estiver preenchendo continua na versão anterior." confirmLabel="Publicar" tone="default" pending={isSaving} onConfirm={() => triggerSave(true)} />
    <BulkAddDialog
      open={Boolean(bulkSection)}
      sectionName={bulkSection?.label.trim() || bulkSection?.code || "sem nome"}
      onOpenChange={(open) => { if (!open) setBulkSectionId(undefined); }}
      onConfirm={(labels, model) => {
        const result = bulkSection ? addBulkItems(sections, bulkSection.id, labels, model) : undefined;
        setBulkSectionId(undefined);
        if (!result) return;
        commit(result.sections);
        focusId.current = result.firstItemId;
        notify.success(result.created === 1 ? "1 questão adicionada." : `${result.created} questões adicionadas.`);
      }}
    />
    <ConfirmDialog
      open={Boolean(removingSection ?? removingItem)}
      onOpenChange={(open) => { if (!open) setRemoval(undefined); }}
      title={removingSection ? `Remover a seção “${removalName}”?` : `Remover a questão “${removalName}”?`}
      description={removingSection ? `${plural(filledItemCount(removingSection), "questão preenchida será removida", "questões preenchidas serão removidas")} junto com a seção. Isso não pode ser desfeito; só deixa de valer para o formulário quando você salvar o rascunho.` : "A questão e tudo o que foi preenchido nela serão removidos. Isso não pode ser desfeito; só deixa de valer para o formulário quando você salvar o rascunho."}
      confirmLabel="Remover"
      onConfirm={confirmRemoval}
    />
    <ConfirmDialog open={blocker.status === "blocked"} onOpenChange={(open) => { if (!open) blocker.reset?.(); }} title="Você tem alterações não salvas. Sair mesmo assim?" description="Se sair agora, o que você mudou neste formulário será perdido." confirmLabel="Sair sem salvar" cancelLabel="Continuar editando" onConfirm={() => blocker.proceed?.()} />
  </div>;
}
