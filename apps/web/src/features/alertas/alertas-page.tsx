import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { Bell, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { Button, Card, CardContent, EmptyState, Skeleton, StatusBadge } from "ui";
import { api } from "../../lib/api";
import { invalidateBusiness, unwrap, useBusinessContext, type AlertItem, type Schema } from "../shared/api";
import { FilterSelect } from "../shared/filters";
import { ErrorState, formatDateTime, PageHeader } from "../shared/states";

const statusOptions = [{ value: "triggered", label: "Disparado" }, { value: "acknowledged", label: "Reconhecido" }, { value: "resolved", label: "Resolvido" }];
const severityOptions = [{ value: "low", label: "Baixa" }, { value: "medium", label: "Média" }, { value: "high", label: "Alta" }, { value: "critical", label: "Crítica" }];
export function AlertasPage() {
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const query = useInfiniteQuery({
    queryKey: ["alerts", tenantId, search.unit, search.status, search.severity],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET("/alerts", { params: { query: { unit_id: search.unit, status: search.status as Schema["AlertStatus"] | undefined, severity: search.severity, cursor: pageParam, limit: 100 } } })),
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
  });
  const mutation = useMutation({ mutationFn: ({ alert, action }: { alert: AlertItem; action: "ack" | "resolve" }) => unwrap(api.POST(action === "ack" ? "/alerts/{id}/ack" : "/alerts/{id}/resolve", { params: { path: { id: alert.id } } })), onSuccess: (_, variables) => { toast.success(variables.action === "ack" ? "Alerta reconhecido." : "Alerta resolvido."); invalidateBusiness(queryClient); }, onError: (error) => toast.error(error.message) });
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  return <div>
    <PageHeader title="Alertas" description="Eventos explicáveis gerados pelas regras operacionais." actions={<Button variant="outline" asChild><Link to="/alertas/regras"><Settings2 aria-hidden="true" />Configurar regras</Link></Button>} />
    <div className="mb-4 flex flex-wrap gap-2"><FilterSelect id="alert-status" label="Filtrar alerta por status" value={search.status} allLabel="Todos os status" options={statusOptions} onChange={(status) => void navigate({ to: "/alertas", search: (previous) => ({ ...previous, status: status as typeof previous.status }) })} /><FilterSelect id="alert-severity" label="Filtrar alerta por severidade" value={search.severity} allLabel="Todas as severidades" options={severityOptions} onChange={(severity) => void navigate({ to: "/alertas", search: (previous) => ({ ...previous, severity: severity as typeof previous.severity }) })} /></div>
    {query.isPending ? <div className="space-y-3">{Array.from({ length: 5 }, (_, index) => <Skeleton key={index} className="h-32 w-full" />)}</div> : query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : items.length === 0 ? <EmptyState icon={Bell} title="Nenhum alerta encontrado" description="Não há alertas com os filtros selecionados." /> : <><div className="space-y-3">{items.map((alert) => <Card key={alert.id} className={alert.severity === "critical" && alert.status === "triggered" ? "animate-critical-enter" : ""}><CardContent className="pt-6"><div className="flex flex-col gap-4 lg:flex-row lg:items-start"><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><StatusBadge status={alert.severity} /><StatusBadge status={alert.status} /><h2 className="font-semibold">{alert.rule_name ?? "Alerta operacional"}</h2></div><p className="mt-2 text-sm">{alert.subject_type === "vehicle" ? <Link to="/veiculos/$id" params={{ id: alert.subject_id }} className="font-mono font-semibold text-primary hover:underline">{alert.subject_label ?? alert.subject_id}</Link> : alert.subject_label ?? alert.subject_id}</p><dl className="mt-3 grid gap-2 text-xs text-muted-foreground sm:grid-cols-4"><div><dt>Observado</dt><dd className="font-mono text-sm text-foreground tabular-nums">{alert.explanation.observed ?? "—"}</dd></div><div><dt>Baseline</dt><dd className="font-mono text-sm text-foreground tabular-nums">{alert.explanation.baseline ?? "—"}</dd></div><div><dt>Limite</dt><dd className="font-mono text-sm text-foreground tabular-nums">{alert.explanation.threshold ?? "—"}</dd></div><div><dt>Janela</dt><dd>{alert.explanation.window ?? "—"}</dd></div></dl><time className="mt-3 block text-xs text-muted-foreground" dateTime={alert.triggered_at}>Disparado em {formatDateTime(alert.triggered_at)}</time></div><div className="flex shrink-0 flex-wrap gap-2">{alert.status === "triggered" ? <Button size="sm" variant="outline" disabled={mutation.isPending} onClick={() => mutation.mutate({ alert, action: "ack" })}>Reconhecer</Button> : null}{alert.status !== "resolved" ? <Button size="sm" disabled={mutation.isPending} onClick={() => mutation.mutate({ alert, action: "resolve" })}>Resolver</Button> : null}</div></div></CardContent></Card>)}</div>{query.hasNextPage ? <div className="mt-4 text-center"><Button variant="outline" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>{query.isFetchingNextPage ? "Carregando…" : "Carregar mais alertas"}</Button></div> : null}</>}
  </div>;
}
