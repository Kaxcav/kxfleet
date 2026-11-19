import { useState, type FormEvent } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Filter, FilterX, ScrollText } from "lucide-react";
import {
  Button, Card, CardContent, EmptyState, Input, Label, Select, SelectContent, SelectItem, SelectTrigger,
  SelectValue, Skeleton,
} from "ui";
import { api } from "../../lib/api";
import { dateTimeEnd, dateTimeStart, unwrap, useBusinessContext } from "../shared/api";
import { plural } from "../shared/labels";
import { ErrorState, formatDateTime, PageHeader } from "../shared/states";
import { AUDIT_ACTION_OPTIONS, auditActionLabel, auditTargetLabel } from "./audit-labels";

interface AuditFilters {
  action: string;
  actor_user_id: string;
  from: string;
  to: string;
}

const emptyFilters: AuditFilters = { action: "", actor_user_id: "", from: "", to: "" };
const ALL = "all";

export function AuditoriaPage() {
  const { tenantId, timeZone } = useBusinessContext();

  const [draft, setDraft] = useState<AuditFilters>(emptyFilters);
  const [filters, setFilters] = useState<AuditFilters>(emptyFilters);

  const users = useQuery({
    queryKey: ["audit-users", tenantId],
    queryFn: () => unwrap(api.GET("/users", { params: { query: { limit: 200 } } })),
    staleTime: 60_000,
  });
  const userNames = new Map((users.data?.items ?? []).map((item) => [item.user.id, item.user.name]));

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
    setFilters(draft);
  };
  const clear = () => {
    setDraft(emptyFilters);
    setFilters(emptyFilters);
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Histórico de ações" description="Quem fez o quê e quando no sistema." />

      <Card className="mb-5">
        <CardContent className="pt-6">
          <form onSubmit={apply}>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <div>
                <Label htmlFor="audit-action">Tipo de ação</Label>
                <Select value={draft.action || ALL} onValueChange={(value) => setDraft((current) => ({ ...current, action: value === ALL ? "" : value }))}>
                  <SelectTrigger id="audit-action" className="mt-2 w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>Todas as ações</SelectItem>
                    {AUDIT_ACTION_OPTIONS.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="audit-actor">Usuário</Label>
                <Select value={draft.actor_user_id || ALL} onValueChange={(value) => setDraft((current) => ({ ...current, actor_user_id: value === ALL ? "" : value }))}>
                  <SelectTrigger id="audit-actor" className="mt-2 w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>Todos os usuários</SelectItem>
                    {[...userNames.entries()].map(([id, name]) => <SelectItem key={id} value={id}>{name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="audit-from">Data inicial</Label>
                <Input id="audit-from" className="mt-2" type="date" value={draft.from} onChange={(event) => setDraft((current) => ({ ...current, from: event.target.value }))} />
              </div>
              <div>
                <Label htmlFor="audit-to">Data final</Label>
                <Input id="audit-to" className="mt-2" type="date" min={draft.from || undefined} value={draft.to} onChange={(event) => setDraft((current) => ({ ...current, to: event.target.value }))} />
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button type="submit">
                <Filter aria-hidden="true" />
                Aplicar filtros
              </Button>
              <Button type="button" variant="ghost" disabled={!hasFilters && !Object.values(draft).some(Boolean)} onClick={clear}>
                <FilterX aria-hidden="true" />
                Limpar filtros
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {query.isPending ? (
        <div className="space-y-3" aria-label="Carregando">
          {Array.from({ length: 7 }, (_, index) => <Skeleton key={index} className="h-24 w-full" />)}
        </div>
      ) : query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : entries.length === 0 ? (
        <EmptyState
          icon={ScrollText}
          title="Nenhuma ação encontrada"
          description={hasFilters ? "Não há registros para os filtros e o período escolhidos. Tente outros filtros." : "As ações feitas na sua empresa vão aparecer aqui."}
          action={hasFilters ? <Button variant="outline" onClick={clear}>Limpar filtros</Button> : undefined}
        />
      ) : (
        <>
          <div className="space-y-3">
            {entries.map((entry) => (
              <Card key={entry.id}>
                <CardContent className="pt-6">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div>
                      <h2 className="text-sm font-semibold">{auditActionLabel(entry.action)}</h2>
                      <p className="mt-1 text-sm text-muted-foreground">{auditTargetLabel(entry.target_type ?? "")}</p>
                    </div>
                    <time className="shrink-0 text-sm text-muted-foreground tabular-nums" dateTime={entry.created_at}>
                      {formatDateTime(entry.created_at)}
                    </time>
                  </div>
                  <dl className="mt-4 grid gap-3 text-xs sm:grid-cols-2">
                    <div>
                      <dt className="text-muted-foreground">Quem fez</dt>
                      <dd className="mt-1">{entry.actor_user_id ? (userNames.get(entry.actor_user_id) ?? "Outro usuário") : "Sistema"}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">IP</dt>
                      <dd className="mt-1 font-mono">{entry.ip ?? "Não registrado"}</dd>
                    </div>
                  </dl>
                  <details className="mt-4 rounded-lg border bg-muted/40">
                    <summary className="cursor-pointer px-4 py-3 text-sm font-medium">Ver detalhes técnicos</summary>
                    <pre className="max-h-96 overflow-auto border-t p-4 font-mono text-xs break-words whitespace-pre-wrap">
                      {JSON.stringify({ evento: entry.id, alteracao: entry.diff ?? {} }, null, 2)}
                    </pre>
                  </details>
                </CardContent>
              </Card>
            ))}
          </div>
          {query.hasNextPage ? (
            <div className="mt-4 text-center">
              <Button variant="outline" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
                {query.isFetchingNextPage ? "Carregando…" : "Ver ações mais antigas"}
              </Button>
            </div>
          ) : (
            <p className="mt-4 text-center text-xs text-muted-foreground">{plural(entries.length, "ação carregada", "ações carregadas")}.</p>
          )}
        </>
      )}
    </div>
  );
}
