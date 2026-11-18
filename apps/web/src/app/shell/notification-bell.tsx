import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Bell } from "lucide-react";
import { Button, Popover, PopoverContent, PopoverTrigger, StatusBadge } from "ui";
import { api } from "../../lib/api";
import { useAccess } from "../../lib/access-projection";
import { unwrap } from "../../features/shared/api";
import { friendlyError } from "../../features/shared/errors";
import { plural } from "../../features/shared/labels";
import type { AppSearch } from "../../features/shared/search";
import { formatDateTime } from "../../features/shared/states";

const BELL_LIMIT = 5;

/** Sino do topo: mostra os alertas abertos de verdade (nada de aviso de exemplo). */
export function NotificationBell({ tenantId }: { tenantId: string }) {
  const [open, setOpen] = useState(false);
  const alertsEnabled = useAccess().isEnabled("mod.alertas");
  const query = useQuery({
    queryKey: ["bell-alerts", tenantId],
    enabled: alertsEnabled,
    queryFn: () => unwrap(api.GET("/alerts", { params: { query: { status: "triggered", limit: BELL_LIMIT } } })),
    staleTime: 30_000,
  });
  const items = query.data?.items ?? [];
  const more = Boolean(query.data?.next_cursor);
  const count = items.length;
  const badge = count === 0 ? "" : more ? `${count}+` : String(count);
  const label = count > 0 ? `Notificações: ${plural(count, "alerta aberto", "alertas abertos")}` : "Notificações";
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative size-8 rounded-lg" aria-label={label}>
          <Bell className="size-4" aria-hidden="true" />
          {badge ? (
            <span aria-hidden="true" className="absolute -top-0.5 -right-0.5 flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] leading-4 font-semibold text-destructive-foreground">{badge}</span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="border-b px-4 py-3">
          <p className="text-sm font-semibold">Notificações</p>
          <p className="text-xs text-muted-foreground">Alertas abertos que pedem sua atenção.</p>
        </div>
        {!alertsEnabled ? (
          <p className="p-4 text-sm text-muted-foreground">Os alertas estão desligados para a sua empresa.</p>
        ) : query.isPending ? (
          <p role="status" className="p-4 text-sm text-muted-foreground">Carregando…</p>
        ) : query.isError ? (
          <div className="p-4">
            <p role="alert" className="text-sm text-destructive">{friendlyError(query.error)}</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => void query.refetch()}>Tentar de novo</Button>
          </div>
        ) : items.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">Nenhum alerta aberto. Tudo certo por aqui.</p>
        ) : (
          <ul className="max-h-80 divide-y overflow-y-auto">
            {items.map((alert) => (
              <li key={alert.id} className="px-4 py-3">
                <div className="flex items-center gap-2">
                  <StatusBadge status={alert.severity} />
                  <span className="truncate text-sm font-medium">{alert.rule_name ?? "Alerta"}</span>
                </div>
                <p className="mt-1 truncate text-xs text-muted-foreground">{alert.subject_label ?? "--"}</p>
                <time className="text-xs text-muted-foreground tabular-nums" dateTime={alert.triggered_at}>{formatDateTime(alert.triggered_at)}</time>
              </li>
            ))}
          </ul>
        )}
        {alertsEnabled ? (
          <div className="border-t p-2">
            <Button asChild variant="ghost" size="sm" className="w-full" onClick={() => setOpen(false)}>
              <Link to="/alertas" search={(previous: AppSearch): AppSearch => ({ ...previous, status: "triggered" })}>Ver todos os alertas</Link>
            </Button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
