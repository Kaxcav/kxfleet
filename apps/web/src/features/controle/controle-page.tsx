import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { RefreshCw, ShieldAlert, Undo2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle, Button, EmptyState, Tabs, TabsContent, TabsList, TabsTrigger } from "ui";
import { useAccess } from "../../lib/access-projection";
import { ConfirmDialog } from "../shared/confirm-dialog";
import { ErrorState, PageHeader, PageSkeleton } from "../shared/states";
import { DraftBar } from "./draft-bar";
import { HistoryTab } from "./history-tab";
import { LegacyDialog } from "./legacy-dialog";
import { OverviewTab } from "./overview-tab";
import { applyLegacy, controleTabFromSearch, legacyTargets, type ControleTab, type Toggle } from "./policy";
import { PublishDialog } from "./publish-dialog";
import { catalogQueryOptions, policyQueryOptions, POLICY_KEY, type PolicyState } from "./queries";
import { TogglesTab } from "./toggles-tab";
import { useDraftEditor } from "./use-draft-editor";
import { TOUR } from "../treinamento/tour-ids";

function ConflictAlert({ onReload }: { onReload(): void }) {
  return (
    <Alert variant="destructive" role="alert" className="mb-4">
      <ShieldAlert aria-hidden="true" />
      <AlertTitle>Outro administrador alterou o rascunho</AlertTitle>
      <AlertDescription>
        <p>Para não sobrescrever o trabalho dele, recarregue o rascunho antes de continuar.</p>
        <Button type="button" size="sm" variant="outline" className="mt-2" onClick={onReload}><RefreshCw aria-hidden="true" />Recarregar rascunho</Button>
      </AlertDescription>
    </Alert>
  );
}

function ControleContent({ catalog, state }: { catalog: readonly Toggle[]; state: PolicyState }) {
  const queryClient = useQueryClient();
  const editor = useDraftEditor(catalog, state);
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const tab = controleTabFromSearch(search.tab);
  const setTab = (next: ControleTab) => { void navigate({ to: "/configuracoes/controle", search: (previous) => ({ ...previous, tab: next }), replace: true }); };
  const [publishOpen, setPublishOpen] = useState(false);
  const [legacyOpen, setLegacyOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const functionGroups = useMemo(() => [...new Set(catalog.map((toggle) => toggle.group))].filter((group) => group !== "aplicativo"), [catalog]);
  const targets = useMemo(() => legacyTargets(catalog, editor.doc), [catalog, editor.doc]);
  const draft = state.draft;

  return (
    <div>
      <PageHeader
        title="Central de controle"
        description="Ligue ou desligue módulos e funções da sua empresa, sem atrapalhar o trabalho de quem usa o sistema."
        actions={<Button variant="outline" onClick={() => setLegacyOpen(true)}><Undo2 aria-hidden="true" />Deixar igual à plataforma anterior</Button>}
      />
      {editor.conflict ? <ConflictAlert onReload={editor.reload} /> : null}

      <Tabs value={tab} onValueChange={(value) => setTab(controleTabFromSearch(value))}>
        <TabsList className="mb-6 h-auto flex-wrap justify-start" data-tour={TOUR.controleAbas}>
          <TabsTrigger value="geral">Visão geral</TabsTrigger>
          <TabsTrigger value="funcoes">Módulos e funções</TabsTrigger>
          <TabsTrigger value="aplicativo">Aplicativo</TabsTrigger>
          <TabsTrigger value="historico">Histórico</TabsTrigger>
        </TabsList>
        <TabsContent value="geral">
          <OverviewTab catalog={catalog} state={state} editor={editor} onReview={() => setPublishOpen(true)} onOpenHistory={() => setTab("historico")} />
        </TabsContent>
        <TabsContent value="funcoes"><TogglesTab catalog={catalog} groups={functionGroups} editor={editor} idPrefix="funcoes" /></TabsContent>
        <TabsContent value="aplicativo"><TogglesTab catalog={catalog} groups={["aplicativo"]} editor={editor} idPrefix="app" /></TabsContent>
        <TabsContent value="historico">
          <HistoryTab
            catalog={catalog}
            hasPendingChanges={editor.changes.length > 0}
            onRestored={(restored) => {
              queryClient.setQueryData(POLICY_KEY, restored);
              editor.reload();
              if ((restored.draft?.changes.length ?? 0) > 0) setPublishOpen(true);
            }}
          />
        </TabsContent>
      </Tabs>

      {editor.hasDraft ? (
        <DraftBar
          changeCount={editor.changes.length}
          saving={editor.saving}
          canPublish={draft !== undefined}
          discarding={editor.discard.pending}
          onDiscard={() => setDiscardOpen(true)}
          onPublish={() => setPublishOpen(true)}
        />
      ) : null}

      {draft ? (
        <PublishDialog open={publishOpen} onOpenChange={setPublishOpen} catalog={catalog} draft={draft} changes={draft.changes} onReload={editor.reload} />
      ) : null}
      <LegacyDialog open={legacyOpen} onOpenChange={setLegacyOpen} targets={targets} onConfirm={() => editor.replaceDocument(applyLegacy(catalog, editor.doc))} />
      <ConfirmDialog
        open={discardOpen}
        onOpenChange={setDiscardOpen}
        title="Descartar o rascunho?"
        description="As mudanças ainda não publicadas serão perdidas. Nada muda para os usuários."
        confirmLabel="Descartar rascunho"
        pending={editor.discard.pending}
        onConfirm={() => { editor.discard.run(); setDiscardOpen(false); }}
      />
    </div>
  );
}

export function ControlePage() {
  const { isAdmin } = useAccess();
  const catalog = useQuery({ ...catalogQueryOptions(), enabled: isAdmin });
  const policy = useQuery({ ...policyQueryOptions(), enabled: isAdmin });

  if (!isAdmin) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="Só administradores acessam a Central de controle"
        description="Peça a um administrador da empresa para ligar ou desligar módulos e funções."
        action={<Button asChild variant="outline"><Link to="/">Voltar para o Início</Link></Button>}
      />
    );
  }
  const failure = catalog.error ?? policy.error;
  if (!failure && (!catalog.data || !policy.data)) return <><PageHeader title="Central de controle" /><PageSkeleton cards={2} /></>;
  if (failure || !catalog.data || !policy.data) {
    return (
      <>
        <PageHeader title="Central de controle" />
        <ErrorState error={failure ?? new Error("Resposta vazia do servidor.")} title="Não foi possível carregar a Central de controle" onRetry={() => { void catalog.refetch(); void policy.refetch(); }} />
      </>
    );
  }
  return <ControleContent catalog={catalog.data.toggles} state={policy.data} />;
}
