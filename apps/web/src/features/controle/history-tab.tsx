import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { History, RotateCcw } from "lucide-react";
import { Badge, Button, Card, CardContent, EmptyState, Skeleton } from "ui";
import { api } from "../../lib/api";
import { unwrap } from "../shared/api";
import { ConfirmDialog } from "../shared/confirm-dialog";
import { notify } from "../shared/notify";
import { ErrorState, formatDateTime } from "../shared/states";
import { ChangeList } from "./change-list";
import type { Toggle } from "./policy";
import { versionsQueryOptions, type PolicyState, type PolicyVersion } from "./queries";

interface HistoryTabProps {
  catalog: readonly Toggle[];
  /** Há mudanças no rascunho que seriam substituídas ao voltar para uma versão. */
  hasPendingChanges: boolean;
  onRestored(state: PolicyState): void;
}

function VersionCard({ version, catalog, current, onRestore, busy }: {
  version: PolicyVersion; catalog: readonly Toggle[]; current: boolean; onRestore(): void; busy: boolean;
}) {
  const changes = version.changes ?? [];
  return (
    <li>
      <Card>
        <CardContent className="space-y-3 pt-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold">Versão {version.version}</h3>
                {current ? <Badge>Em vigor</Badge> : null}
              </div>
              <p className="text-sm text-muted-foreground">
                {formatDateTime(version.published_at ?? version.created_at)}
                {version.published_by_name ? <> · {version.published_by_name}</> : null}
              </p>
            </div>
            {!current ? (
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onRestore} aria-label={`Voltar para a versão ${version.version}`}>
                <RotateCcw aria-hidden="true" />Voltar para esta
              </Button>
            ) : null}
          </div>
          {version.note ? <p className="rounded-md bg-muted px-3 py-2 text-sm">“{version.note}”</p> : null}
          {changes.length > 0
            ? <ChangeList changes={changes} catalog={catalog} offTitle="Desligou" onTitle="Religou" showConsequence={false} />
            : <p className="text-sm text-muted-foreground">Sem mudanças registradas nesta versão.</p>}
        </CardContent>
      </Card>
    </li>
  );
}

export function HistoryTab({ catalog, hasPendingChanges, onRestored }: HistoryTabProps) {
  const query = useQuery(versionsQueryOptions());
  const [target, setTarget] = useState<PolicyVersion | null>(null);
  const restore = useMutation({
    mutationFn: (version: number) => unwrap(api.POST("/access/policy/versions/{v}/restore", { params: { path: { v: version } } })),
    onSuccess: (state) => {
      setTarget(null);
      if ((state.draft?.changes.length ?? 0) === 0) {
        notify.warning("Esta versão já é a que está valendo. Não há nada para publicar.");
      }
      onRestored(state);
    },
    onError: (error) => {
      setTarget(null);
      notify.error(error, "Não foi possível voltar para essa versão.");
    },
  });

  if (query.isPending) return <div aria-label="Carregando histórico" className="space-y-3"><Skeleton className="h-32 w-full" /><Skeleton className="h-32 w-full" /></div>;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} title="Não foi possível carregar o histórico" />;
  const versions = query.data.filter((version) => version.status !== "draft").sort((a, b) => b.version - a.version);
  if (versions.length === 0) {
    return <EmptyState icon={History} title="Nenhuma versão publicada ainda" description="Quando você publicar a primeira mudança, ela aparece aqui, com data, autor e o motivo." />;
  }
  const startRestore = (version: PolicyVersion) => {
    if (hasPendingChanges) setTarget(version);
    else restore.mutate(version.version);
  };
  return (
    <>
      <ul className="space-y-3">
        {versions.map((version) => (
          <VersionCard key={version.version} version={version} catalog={catalog} current={version.status === "published"} busy={restore.isPending} onRestore={() => startRestore(version)} />
        ))}
      </ul>
      <ConfirmDialog
        open={target !== null}
        onOpenChange={(open) => { if (!open) setTarget(null); }}
        title={`Voltar para a versão ${target?.version ?? ""}?`}
        description="Você tem mudanças no rascunho que ainda não foram publicadas. Voltar para esta versão substitui o rascunho atual. Nada muda para os usuários até você publicar."
        confirmLabel="Substituir rascunho"
        pending={restore.isPending}
        onConfirm={() => { if (target) restore.mutate(target.version); }}
      />
    </>
  );
}
