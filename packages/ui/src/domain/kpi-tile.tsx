import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { cn } from "cn";

export interface KpiTileProps {
  label: string;
  value: string | number;
  delta?: number;
  intent: "ok" | "warn" | "fail" | "neutral";
  href?: string;
  className?: string;
}

const intents = {
  ok: "text-status-ok",
  warn: "text-status-warn",
  fail: "text-status-fail",
  neutral: "text-foreground",
};

export function KpiTile({ label, value, delta, intent, href, className }: KpiTileProps) {
  const formatted = typeof value === "number" ? new Intl.NumberFormat("pt-BR").format(value) : value;
  const DeltaIcon = delta === undefined || delta === 0 ? Minus : delta > 0 ? ArrowUpRight : ArrowDownRight;
  const content = (
    <>
      <span className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
        {label}
        {href ? <ArrowUpRight className="size-4" aria-hidden="true" /> : null}
      </span>
      <span className={cn("font-mono text-[2rem] leading-10 font-semibold tabular-nums", intents[intent])}>{formatted}</span>
      {delta === undefined ? null : (
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          <DeltaIcon className="size-3.5" aria-hidden="true" />
          {new Intl.NumberFormat("pt-BR", { signDisplay: "exceptZero" }).format(delta)}% em relação ao período anterior
        </span>
      )}
    </>
  );
  const classes = cn(
    "flex min-h-28 flex-col gap-2 rounded-lg border bg-card p-4 text-left shadow-xs transition-opacity focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
    href && "hover:opacity-85",
    className,
  );
  return href ? <a href={href} className={classes} aria-label={`${label}: ${formatted}`}>{content}</a> : <div className={classes}>{content}</div>;
}
