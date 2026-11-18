import { Power, PowerOff } from "lucide-react";
import { cn } from "cn";
import { summarizeChanges, type Change, type Toggle } from "./policy";

interface ChangeSectionProps {
  title: string;
  tone: "off" | "on";
  changes: readonly Change[];
  showConsequence: boolean;
}

function ChangeSection({ title, tone, changes, showConsequence }: ChangeSectionProps) {
  if (changes.length === 0) return null;
  const Icon = tone === "off" ? PowerOff : Power;
  return (
    <section className="space-y-2">
      <h3 className={cn("flex items-center gap-2 text-sm font-semibold", tone === "off" ? "text-status-fail" : "text-status-ok")}>
        <Icon aria-hidden="true" className="size-4" />{title} ({changes.length})
      </h3>
      <ul className="space-y-2">
        {changes.map((change) => (
          <li key={change.toggle_id} className="rounded-lg border bg-card px-3 py-2 text-sm">
            <p className="font-medium">{change.label}</p>
            {showConsequence && change.consequence ? (
              <p className="mt-0.5 text-muted-foreground">
                {tone === "off" ? `O que acontece: ${change.consequence}` : "Volta a funcionar para todos os usuários."}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

interface ChangeListProps {
  changes: readonly Change[];
  catalog: readonly Toggle[];
  offTitle?: string;
  onTitle?: string;
  showConsequence?: boolean;
}

/** Mudanças em linguagem comum, separando o que será desligado do que será religado. */
export function ChangeList({ changes, catalog, offTitle = "Vai ser desligado", onTitle = "Vai ser religado", showConsequence = true }: ChangeListProps) {
  const summary = summarizeChanges(changes, catalog);
  return (
    <div className="space-y-4">
      <ChangeSection title={offTitle} tone="off" changes={summary.turnOff} showConsequence={showConsequence} />
      <ChangeSection title={onTitle} tone="on" changes={summary.turnOn} showConsequence={showConsequence} />
    </div>
  );
}
