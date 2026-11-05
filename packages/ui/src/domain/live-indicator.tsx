import { useEffect, useState } from "react";
import { cn } from "cn";

export interface LiveIndicatorProps {
  updatedAt: Date | string | number | null;
  connected: boolean;
  className?: string;
}

function timestamp(value: LiveIndicatorProps["updatedAt"]): number | null {
  if (value === null) return null;
  const result = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(result) ? result : null;
}

export function LiveIndicator({ updatedAt, connected, className }: LiveIndicatorProps) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const time = timestamp(updatedAt);
  const seconds = time === null ? null : Math.max(0, Math.floor((now - time) / 1000));
  const freshness = seconds === null ? "sem atualizações" : `atualizado há ${seconds} s`;
  const accessibleUpdate = time === null ? "sem atualizações" : `última atualização ${new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "medium" }).format(new Date(time))}`;

  return (
    <span className={cn("inline-flex items-center gap-2 text-xs text-muted-foreground", className)}>
      <span
        aria-hidden="true"
        className={cn(
          "size-2 shrink-0 rounded-full",
          connected ? "animate-live-pulse bg-status-live" : "bg-muted-foreground",
        )}
      />
      <span aria-hidden="true">{connected ? "ao vivo" : "reconectando"} · {freshness}</span>
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-live-status>
        {connected ? `Ao vivo, ${accessibleUpdate}` : `Reconectando, ${accessibleUpdate}`}
      </span>
    </span>
  );
}
