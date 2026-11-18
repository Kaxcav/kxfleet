import { Loader2, Rocket, Trash2 } from "lucide-react";
import { Button } from "ui";

interface DraftBarProps {
  changeCount: number;
  saving: boolean;
  /** Já existe rascunho gravado no servidor (necessário para publicar). */
  canPublish: boolean;
  discarding: boolean;
  onDiscard(): void;
  onPublish(): void;
}

/** Barra fixa no rodapé enquanto houver rascunho. */
export function DraftBar({ changeCount, saving, canPublish, discarding, onDiscard, onPublish }: DraftBarProps) {
  const label = changeCount === 0 ? "Rascunho sem mudanças" : changeCount === 1 ? "1 mudança no rascunho" : `${changeCount} mudanças no rascunho`;
  return (
    <div role="region" aria-label="Rascunho" className="sticky bottom-3 z-10 mt-8 flex flex-col gap-3 rounded-xl border border-primary/40 bg-card/95 p-3 shadow-lg backdrop-blur sm:flex-row sm:items-center sm:justify-between sm:px-4">
      <div className="min-w-0">
        <p className="text-sm font-semibold" role="status">{label}</p>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {saving ? <><Loader2 aria-hidden="true" className="size-3 animate-spin" />Salvando…</> : "Salvo como rascunho. Os usuários só veem a mudança depois de publicar."}
        </p>
      </div>
      <div className="flex gap-2">
        <Button type="button" variant="outline" onClick={onDiscard} disabled={discarding}><Trash2 aria-hidden="true" />Descartar</Button>
        <Button type="button" onClick={onPublish} disabled={saving || !canPublish || changeCount === 0}><Rocket aria-hidden="true" />Publicar</Button>
      </div>
    </div>
  );
}
