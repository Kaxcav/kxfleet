import type { ReactNode } from "react";

interface Props {
  selected: boolean;
  onClick(): void;
  children: ReactNode;
  /** `warn` = opção de atenção (cor de aviso). */
  tone?: "default" | "warn";
  role?: "radio" | "checkbox";
  className?: string;
}

/** Botão grande de escolha (alvo de toque confortável); o selecionado ganha borda de realce. */
export function OptionButton({ selected, onClick, children, tone = "default", role = "radio", className = "" }: Props) {
  const base = "flex min-h-16 w-full items-center justify-center gap-2 rounded-xl border-2 px-4 py-3 text-lg font-semibold transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60";
  const color = tone === "warn"
    ? selected ? "border-status-warn bg-status-warn text-status-warn-foreground" : "border-status-warn/60 bg-status-warn/15 text-foreground hover:bg-status-warn/25"
    : selected ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-foreground hover:bg-accent";
  return <button type="button" role={role} aria-checked={selected} className={`${base} ${color} ${className}`} onClick={onClick}>{children}</button>;
}
