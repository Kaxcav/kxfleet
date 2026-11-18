import type { ReactNode } from "react";
import { Skeleton } from "ui";
import type { PreventiveStatus } from "../../../lib/ops/preventive-api";
import { statusColor, statusLabel } from "./logic";

export const selectClass =
  "h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50";
export const textareaClass =
  "min-h-16 w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";

/** Selo de situação: bolinha colorida e texto (a cor nunca é a única pista). */
export function StatusPill({ status }: { status: PreventiveStatus }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm">
      <span aria-hidden="true" className="size-2.5 rounded-full" style={{ backgroundColor: statusColor(status) }} />
      {statusLabel(status)}
    </span>
  );
}

export function ListSkeleton({ label }: { label: string }) {
  return (
    <div className="space-y-2" role="status" aria-label={label}>
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-10 w-full" />
    </div>
  );
}

export function FormErrors({ errors }: { errors: readonly string[] }) {
  if (errors.length === 0) return null;
  return (
    <ul role="alert" className="list-disc space-y-1 rounded-md border border-destructive/40 bg-destructive/5 px-6 py-2 text-sm text-destructive">
      {errors.map((error) => <li key={error}>{error}</li>)}
    </ul>
  );
}

export function Field({ label, htmlFor, children, hint }: { label: string; htmlFor: string; children: ReactNode; hint?: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium">{label}</label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export const PLANS_KEY = "preventiva-planos";
export const CALCULATORS_KEY = "preventiva-calculadores";
