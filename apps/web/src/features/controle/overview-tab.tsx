import { useMemo } from "react";
import { CheckCircle2, Clock, History, PowerOff } from "lucide-react";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState } from "ui";
import { formatDateTime } from "../shared/states";
import { ChangeList } from "./change-list";
import { disabledToggles, type Toggle } from "./policy";
import type { PolicyState } from "./queries";
import type { DraftEditor } from "./use-draft-editor";

interface OverviewTabProps {
  catalog: readonly Toggle[];
  state: PolicyState;
  editor: DraftEditor;
  onReview(): void;
  onOpenHistory(): void;
}

function PublishedCard({ state, onOpenHistory }: { state: PolicyState; onOpenHistory(): void }) {
  const { published } = state;
  const never = published.version <= 0 || !published.published_at;
  return (
    <Card>
      <CardHeader>
        <CardDescription className="flex items-center gap-2"><Clock aria-hidden="true" className="size-4" />Em vigor agora</CardDescription>
        <CardTitle className="text-xl">{never ? "Configuração padrão" : `Versão ${published.version}`}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {never ? (
          <p className="text-muted-foreground">Nada foi publicado ainda. Todas as funções seguem o padrão do sistema.</p>
        ) : (
          <>
            <p className="text-muted-foreground">
              Publicada em {formatDateTime(published.published_at)}
              {published.published_by_name ? <> por <strong className="font-medium text-foreground">{published.published_by_name}</strong></> : null}.
            </p>
            {published.note ? <p className="rounded-md bg-muted px-3 py-2">“{published.note}”</p> : null}
          </>
        )}
        <Button variant="outline" size="sm" onClick={onOpenHistory}><History aria-hidden="true" />Ver histórico</Button>
      </CardContent>
    </Card>
  );
}

function PendingCard({ catalog, editor, onReview }: { catalog: readonly Toggle[]; editor: DraftEditor; onReview(): void }) {
  const count = editor.changes.length;
  return (
    <Card>
      <CardHeader>
        <CardDescription>Mudanças ainda não publicadas</CardDescription>
        <CardTitle className="text-xl">{count === 0 ? "Nenhuma" : count === 1 ? "1 mudança" : `${count} mudanças`}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {count === 0 ? (
          <p className="text-sm text-muted-foreground">Nada em rascunho. Para mudar algo, vá em “Módulos e funções”.</p>
        ) : (
          <>
            <ChangeList changes={editor.changes} catalog={catalog} showConsequence={false} />
            <Button onClick={onReview} disabled={editor.saving}>Revisar e publicar</Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function DisabledNow({ catalog, state }: { catalog: readonly Toggle[]; state: PolicyState }) {
  const groups = useMemo(() => disabledToggles(catalog, state.published.document), [catalog, state.published.document]);
  if (groups.length === 0) {
    return <EmptyState icon={CheckCircle2} title="Tudo ligado — o sistema está no padrão" description="Nenhum módulo ou função está desligado. Se algo sair diferente ou com defeito, você poderá desligar só aquilo, sem afetar o trabalho dos usuários." />;
  }
  return (
    <div className="space-y-5">
      {groups.map((group) => (
        <section key={group.group} aria-labelledby={`desligado-${group.group}`} className="space-y-2">
          <h3 id={`desligado-${group.group}`} className="text-sm font-semibold tracking-wide text-muted-foreground">{group.label}</h3>
          <ul className="space-y-2">
            {group.items.map((toggle) => (
              <li key={toggle.id} className="flex items-start gap-3 rounded-lg border bg-card px-3 py-2.5 text-sm">
                <PowerOff aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-status-fail" />
                <div>
                  <p className="font-medium">{toggle.label}</p>
                  {toggle.consequence ? <p className="text-muted-foreground">{toggle.consequence}</p> : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function OverviewTab({ catalog, state, editor, onReview, onOpenHistory }: OverviewTabProps) {
  return (
    <div className="space-y-8">
      <div className="grid gap-4 md:grid-cols-2">
        <PublishedCard state={state} onOpenHistory={onOpenHistory} />
        <PendingCard catalog={catalog} editor={editor} onReview={onReview} />
      </div>
      <section aria-labelledby="desligado-agora" className="space-y-3">
        <h2 id="desligado-agora" className="text-lg font-semibold">Desligado agora</h2>
        <DisabledNow catalog={catalog} state={state} />
      </section>
    </div>
  );
}
