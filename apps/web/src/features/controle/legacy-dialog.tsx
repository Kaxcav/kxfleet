import { CheckCircle2, Undo2 } from "lucide-react";
import {
  Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "ui";
import type { Toggle } from "./policy";

interface LegacyDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  /** Chaves "Novo no kxfleet" que serão desligadas. */
  targets: readonly Toggle[];
  onConfirm(): void;
}

/** "Deixar igual à plataforma anterior": mostra o que será desligado e só coloca no rascunho. */
export function LegacyDialog({ open, onOpenChange, targets, onConfirm }: LegacyDialogProps) {
  const nothing = targets.length === 0;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Deixar igual à plataforma anterior</DialogTitle>
          <DialogDescription>
            {nothing
              ? "Nenhuma função nova do HyperFleet está ligada. Já está igual à plataforma anterior."
              : "Vamos desligar as funções que só existem no HyperFleet. Isso entra no rascunho: nada muda para os usuários até você publicar."}
          </DialogDescription>
        </DialogHeader>
        {nothing ? (
          <p className="flex items-center gap-2 text-sm text-status-ok"><CheckCircle2 aria-hidden="true" className="size-4" />Nada a desligar.</p>
        ) : (
          <ul className="space-y-2" aria-label="Funções que serão desligadas">
            {targets.map((toggle) => (
              <li key={toggle.id} className="rounded-lg border bg-card px-3 py-2 text-sm">
                <p className="font-medium">{toggle.label}</p>
                {toggle.consequence ? <p className="mt-0.5 text-muted-foreground">{toggle.consequence}</p> : null}
              </li>
            ))}
          </ul>
        )}
        <DialogFooter className="gap-2 sm:gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{nothing ? "Fechar" : "Cancelar"}</Button>
          {!nothing ? (
            <Button type="button" onClick={() => { onConfirm(); onOpenChange(false); }}>
              <Undo2 aria-hidden="true" />Desligar {targets.length === 1 ? "esta função" : `estas ${targets.length} funções`} no rascunho
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
