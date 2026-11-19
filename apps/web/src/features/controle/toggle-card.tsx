import { Lock, Sparkles } from "lucide-react";
import { Badge, Label, Switch } from "ui";
import { cn } from "cn";
import type { Toggle } from "./policy";

interface ToggleCardProps {
  toggle: Toggle;
  /** Valor efetivo (já considera a mãe). */
  enabled: boolean;
  /** Mudou neste rascunho em relação ao publicado. */
  changed: boolean;
  /** Chave-mãe da qual esta função depende (mostrada mesmo quando a mãe está ligada). */
  parent?: Toggle;
  /** Mãe desligada que bloqueia esta chave. */
  blockedBy?: Toggle;
  disabled?: boolean;
  onChange(value: boolean): void;
}

function StateText({ enabled }: { enabled: boolean }) {
  return (
    <span className={cn("text-xs font-medium", enabled ? "text-status-ok" : "text-muted-foreground")}>
      {enabled ? "Ligada" : "Desligada"}
    </span>
  );
}

/** Uma chave: nome, o que faz, o que acontece ao desligar (sempre visível) e o interruptor. */
export function ToggleCard({ toggle, enabled, changed, parent, blockedBy, disabled = false, onChange }: ToggleCardProps) {
  const inputId = `toggle-${toggle.id.replace(/[^a-z0-9]/gi, "-")}`;
  const noteId = `${inputId}-nota`;
  const locked = toggle.core;
  const inactive = locked || Boolean(blockedBy) || disabled;
  return (
    <li className={cn(
      "rounded-xl border bg-card p-4 transition-colors sm:p-5",
      changed && "border-primary/50 bg-primary/5",
      !enabled && !changed && "bg-muted/30",
    )}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Label htmlFor={inputId} className="text-[15px] font-semibold leading-tight">{toggle.label}</Label>
            {toggle.origin === "novo" ? (
              <Badge variant="secondary" className="gap-1"><Sparkles aria-hidden="true" className="size-3" />Novo no HyperFleet</Badge>
            ) : null}
            {changed ? <Badge variant="outline" className="border-primary/60 text-primary">Mudou neste rascunho</Badge> : null}
          </div>
          {toggle.description ? <p className="text-sm text-muted-foreground">{toggle.description}</p> : null}
          {parent && !blockedBy ? (
            <p className="text-xs text-muted-foreground">
              Depende de <strong className="font-medium text-foreground">{parent.label}</strong>.
            </p>
          ) : null}
          <p id={noteId} className="text-sm">
            {locked ? (
              <span className="inline-flex items-start gap-1.5 text-muted-foreground">
                <Lock aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                Parte essencial do sistema. Não pode ser desligada.
              </span>
            ) : blockedBy ? (
              <span className="text-muted-foreground">Depende de <strong className="font-medium text-foreground">{blockedBy.label}</strong>, que está desligada.</span>
            ) : toggle.consequence ? (
              <><span className="font-medium">Ao desligar: </span><span className="text-muted-foreground">{toggle.consequence}</span></>
            ) : null}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1 pt-0.5">
          <Switch
            id={inputId}
            checked={enabled}
            disabled={inactive}
            onCheckedChange={onChange}
            aria-describedby={noteId}
          />
          <StateText enabled={enabled} />
        </div>
      </div>
    </li>
  );
}
