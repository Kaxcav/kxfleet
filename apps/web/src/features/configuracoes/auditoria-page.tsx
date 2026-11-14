import { useState, type FormEvent } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Filter, FilterX, ScrollText } from "lucide-react";
import {
  Button,
  Card,
  CardContent,
  EmptyState,
  Input,
  Label,
  Skeleton,
} from "ui";
import { api } from "../../lib/api";
import { dateTimeEnd, dateTimeStart, unwrap, useBusinessContext } from "../shared/api";
import { ErrorState, formatDateTime, PageHeader } from "../shared/states";

interface AuditFilters {
  action: string;
  actor_user_id: string;
  from: string;
  to: string;
}

const emptyFilters: AuditFilters = { action: "", actor_user_id: "", from: "", to: "" };

export function AuditoriaPage() {
  const { tenantId, timeZone } = useBusinessContext();

  const [draft, setDraft] = useState<AuditFilters>(emptyFilters);
  const [filters, setFilters] = useState<AuditFilters>(emptyFilters);

  const query = useInfiniteQuery({
    queryKey: ["audit-log", tenantId, filters],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET("/audit-log", {
          params: {
            query: {
              action: filters.action || undefined,
              actor_user_id: filters.actor_user_id || undefined,
              from: filters.from ? dateTimeStart(filters.from, timeZone) : undefined,
              to: filters.to ? dateTimeEnd(filters.to, timeZone) : undefined,
              cursor: pageParam,
              limit: 50,
            },
          },
        }),
      ),
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
  });

  const entries = query.data?.pages.flatMap((page) => page.items) ?? [];
  const hasFilters = Object.values(filters).some(Boolean);

  const apply = (event: FormEvent) => {
    event.preventDefault();
    setFilters({
      action: draft.action.trim(),
      actor_user_id: draft.actor_user_id.trim(),
      from: draft.from,
      to: draft.to,
    });
  };

  const clear = () => {
    setDraft(emptyFilters);
    setFilters(emptyFilters);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Logs de Auditoria"
        description="Histórico imutável de eventos e ações realizadas no sistema com filtros por ação, ator e período."
      />

      <Card className="mb-5">
        <CardContent className="pt-6">
          <form onSubmit={apply}>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <div>
                <Label htmlFor="audit-action">Ação</Label>
                <Input
                  id="audit-action"
                  className="mt-2 font-mono text-xs"
                  value={draft.action}
                  onChange={(event) =>
                    setDraft((current) => ({ ...current, action: event.target.value }))
                  }
                  placeholder="template.published"
                />
              </div>
              <div>
                <Label htmlFor="audit-actor">ID do ator</Label>
                <Input
                  id="audit-actor"
                  className="mt-2 font-mono text-xs"
                  value={draft.actor_user_id}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      actor_user_id: event.target.value,
                    }))
                  }
                  placeholder="UUID do usuário"
                />
              </div>
              <div>
                <Label htmlFor="audit-from">Data inicial</Label>
                <Input
                  id="audit-from"
                  className="mt-2"
                  type="date"
                  value={draft.from}
                  onChange={(event) =>
                    setDraft((current) => ({ ...current, from: event.target.value }))
                  }
                />
              </div>
              <div>
                <Label htmlFor="audit-to">Data final</Label>
                <Input
                  id="audit-to"
                  className="mt-2"
                  type="date"
                  min={draft.from || undefined}
                  value={draft.to}
                  onChange={(event) =>
                    setDraft((current) => ({ ...current, to: event.target.value }))
                  }
                />
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button type="submit">
                <Filter aria-hidden="true" />
                Aplicar filtros
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={!hasFilters && !Object.values(draft).some(Boolean)}
                onClick={clear}
              >
                <FilterX aria-hidden="true" />
                Limpar filtros
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {query.isPending ? (
        <div className="space-y-3" aria-label="Carregando auditoria">
          {Array.from({ length: 7 }, (_, index) => (
            <Skeleton key={index} className="h-24 w-full" />
          ))}
        </div>
      ) : query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : entries.length === 0 ? (
        <EmptyState
          icon={ScrollText}
          title="Nenhum evento de auditoria"
          description={
            hasFilters
              ? "Não há registros para os filtros e o período selecionados."
              : "As ações realizadas no tenant aparecerão aqui."
          }
          action={
            hasFilters ? (
              <Button variant="outline" onClick={clear}>
                Limpar filtros
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="space-y-3">
            {entries.map((entry) => (
              <Card key={entry.id}>
                <CardContent className="pt-6">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div>
                      <h2 className="font-mono text-sm font-semibold">{entry.action}</h2>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {entry.target_type}
                        {entry.target_id ? ` · ${entry.target_id}` : ""}
                      </p>
                    </div>
                    <time
                      className="shrink-0 text-sm text-muted-foreground"
                      dateTime={entry.created_at}
                    >
                      {formatDateTime(entry.created_at)}
                    </time>
                  </div>
                  <dl className="mt-4 grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
                    <div>
                      <dt className="text-muted-foreground">Ator</dt>
                      <dd className="mt-1 font-mono break-all">
                        {entry.actor_user_id ?? "Sistema"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">IP</dt>
                      <dd className="mt-1 font-mono">{entry.ip ?? "Não registrado"}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">ID do evento</dt>
                      <dd className="mt-1 font-mono break-all">{entry.id}</dd>
                    </div>
                  </dl>
                  <details className="mt-4 rounded-lg border bg-muted/40">
                    <summary className="cursor-pointer px-4 py-3 text-sm font-medium">
                      Visualizar diff JSON
                    </summary>
                    <pre className="max-h-96 overflow-auto border-t p-4 font-mono text-xs break-words whitespace-pre-wrap">
                      {JSON.stringify(entry.diff ?? {}, null, 2)}
                    </pre>
                  </details>
                </CardContent>
              </Card>
            ))}
          </div>
          {query.hasNextPage ? (
            <div className="mt-4 text-center">
              <Button
                variant="outline"
                disabled={query.isFetchingNextPage}
                onClick={() => void query.fetchNextPage()}
              >
                {query.isFetchingNextPage ? "Carregando…" : "Carregar eventos anteriores"}
              </Button>
            </div>
          ) : (
            <p className="mt-4 text-center text-xs text-muted-foreground">
              {entries.length} evento(s) carregado(s) neste recorte.
            </p>
          )}
        </>
      )}
    </div>
  );
}
