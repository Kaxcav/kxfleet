import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Bell, Bot, Check } from "lucide-react";
import { Button, Popover, PopoverContent, PopoverTrigger, StatusBadge } from "ui";
import { api } from "../../lib/api";
import { useAccess } from "../../lib/access-projection";
import { robotsApi } from "../../lib/ops/robots-api";
import { bellCounter, extractRobotBellMessages } from "../../features/alertas/bell-logic";
import { unwrap, unwrapEmpty } from "../../features/shared/api";
import { friendlyError } from "../../features/shared/errors";
import { notify } from "../../features/shared/notify";
import type { AppSearch } from "../../features/shared/search";
import { formatDateTime } from "../../features/shared/states";

const BELL_ALERTS_LIMIT = 5;
const BELL_NOTIFICATIONS_LIMIT = 50;

/** Sino do topo: mostra mensagens internas de robôs e alertas abertos. */
export function NotificationBell({ tenantId }: { tenantId: string }) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const access = useAccess();
  const alertsEnabled = access.isEnabled("mod.alertas");
  const robotsEnabled = access.isEnabled("mod.orquestrador");

  const alertsQuery = useQuery({
    queryKey: ["bell-alerts", tenantId],
    enabled: Boolean(tenantId) && alertsEnabled,
    queryFn: () => unwrap(api.GET("/alerts", { params: { query: { status: "triggered", limit: BELL_ALERTS_LIMIT } } })),
    staleTime: 30_000,
  });

  const notificationsQuery = useQuery({
    queryKey: ["bell-notifications", tenantId],
    enabled: Boolean(tenantId),
    queryFn: () => unwrap(api.GET("/notifications", { params: { query: { limit: BELL_NOTIFICATIONS_LIMIT } } })),
    staleTime: 15_000,
    refetchInterval: 30_000,
  });

  const needsRobotLookup = useMemo(
    () =>
      (notificationsQuery.data?.items ?? []).some((item) => {
        if (item.channel !== "inapp" || item.status === "read" || item.read_at) return false;
        const payload = item.payload as Record<string, unknown> | null | undefined;
        return payload?.kind === "robot" && !payload.robot_name && Boolean(payload.robot_id);
      }),
    [notificationsQuery.data],
  );

  const robotsLookup = useQuery({
    queryKey: ["ops", "robots", "list", tenantId],
    enabled: Boolean(tenantId) && robotsEnabled && needsRobotLookup,
    queryFn: () => robotsApi.list(),
    staleTime: 60_000,
    retry: false,
  });

  const robotNames = useMemo(
    () => new Map((robotsLookup.data?.items ?? []).map((robot) => [robot.id, robot.name])),
    [robotsLookup.data],
  );

  const markRead = useMutation({
    mutationFn: (id: string) =>
      unwrapEmpty(api.POST("/notifications/{id}/read", { params: { path: { id } }, parseAs: "text" })),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["bell-notifications", tenantId] });
    },
    onError: (error) => notify.error(error, "Não foi possível marcar a mensagem como lida."),
  });

  const alerts = alertsEnabled ? (alertsQuery.data?.items ?? []) : [];
  const messages = useMemo(
    () => extractRobotBellMessages(notificationsQuery.data?.items ?? [], robotNames),
    [notificationsQuery.data, robotNames],
  );

  const { badge, ariaLabel } = bellCounter({
    alertCount: alerts.length,
    alertsMore: alertsEnabled && Boolean(alertsQuery.data?.next_cursor),
    messageCount: messages.length,
    messagesMore: Boolean(notificationsQuery.data?.next_cursor),
  });

  const loading = notificationsQuery.isPending || (alertsEnabled && alertsQuery.isPending);
  const error = notificationsQuery.error ?? (alertsEnabled ? alertsQuery.error : null);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative size-8 rounded-lg" aria-label={ariaLabel}>
          <Bell className="size-4" aria-hidden="true" />
          {badge ? (
            <span
              aria-hidden="true"
              className="absolute -top-0.5 -right-0.5 flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] leading-4 font-semibold text-destructive-foreground"
            >
              {badge}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-88 p-0">
        <div className="border-b px-4 py-3">
          <p className="text-sm font-semibold">Notificações</p>
          <p className="text-xs text-muted-foreground">Mensagens internas e alertas abertos.</p>
        </div>

        {loading && messages.length === 0 && alerts.length === 0 ? (
          <p role="status" className="p-4 text-sm text-muted-foreground">Carregando…</p>
        ) : error && messages.length === 0 && alerts.length === 0 ? (
          <div className="p-4">
            <p role="alert" className="text-sm text-destructive">{friendlyError(error)}</p>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => {
                void notificationsQuery.refetch();
                if (alertsEnabled) void alertsQuery.refetch();
              }}
            >
              Tentar de novo
            </Button>
          </div>
        ) : messages.length === 0 && alerts.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">
            {alertsEnabled
              ? "Nenhum alerta aberto nem mensagem nova. Tudo certo por aqui."
              : "Nenhuma mensagem nova. Os alertas estão desligados para a sua empresa."}
          </p>
        ) : (
          <div className="max-h-96 divide-y overflow-y-auto">
            {messages.length > 0 ? (
              <section aria-label="Mensagens internas">
                <p className="bg-muted/40 px-4 py-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground">
                  Mensagens dos robôs
                </p>
                <ul className="divide-y">
                  {messages.map((msg) => {
                    const markingThis = markRead.isPending && markRead.variables === msg.id;
                    return (
                      <li key={msg.id} className="space-y-1.5 px-4 py-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="flex items-center gap-1.5 text-sm font-medium">
                              <Bot className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                              <span className="truncate">{msg.title}</span>
                            </p>
                            <p className="text-xs text-muted-foreground">Robô: {msg.robotName}</p>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 shrink-0 px-2 text-xs"
                            disabled={markingThis}
                            onClick={() => markRead.mutate(msg.id)}
                          >
                            <Check className="size-3.5" aria-hidden="true" />
                            {markingThis ? "Marcando…" : "Marcar como lida"}
                          </Button>
                        </div>
                        {msg.body ? <p className="text-xs whitespace-pre-wrap text-foreground/90">{msg.body}</p> : null}
                        <time className="block text-xs text-muted-foreground tabular-nums" dateTime={msg.createdAt}>
                          {formatDateTime(msg.createdAt)}
                        </time>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}

            {alertsEnabled && alerts.length > 0 ? (
              <section aria-label="Alertas abertos">
                {messages.length > 0 ? (
                  <p className="bg-muted/40 px-4 py-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground">
                    Alertas abertos
                  </p>
                ) : null}
                <ul className="divide-y">
                  {alerts.map((alert) => (
                    <li key={alert.id} className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <StatusBadge status={alert.severity} />
                        <span className="truncate text-sm font-medium">{alert.rule_name ?? "Alerta"}</span>
                      </div>
                      <p className="mt-1 truncate text-xs text-muted-foreground">{alert.subject_label ?? "--"}</p>
                      <time className="text-xs text-muted-foreground tabular-nums" dateTime={alert.triggered_at}>
                        {formatDateTime(alert.triggered_at)}
                      </time>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        )}

        {alertsEnabled ? (
          <div className="border-t p-2">
            <Button asChild variant="ghost" size="sm" className="w-full" onClick={() => setOpen(false)}>
              <Link to="/alertas" search={(previous: AppSearch): AppSearch => ({ ...previous, status: "triggered" })}>
                Ver todos os alertas
              </Link>
            </Button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
