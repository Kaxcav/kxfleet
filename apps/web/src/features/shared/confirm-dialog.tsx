/**
 * Janela de confirmação padrão do sistema (nunca use `window.confirm`). Regra 5 da SPEC:
 * diz o que vai acontecer, o botão tem o verbo da ação e há "Cancelar".
 *
 * Três variantes:
 *   - simple (padrão): <ConfirmDialog open onOpenChange title="Arquivar o formulário Vistoria diária?"
 *       description="Ele deixa de aparecer no aplicativo." confirmLabel="Arquivar" onConfirm={() => ...} />
 *   - typed: exige digitar a palavra (exclusão): variant="typed" confirmWord="EXCLUIR" confirmLabel="Excluir".
 *   - reason: exige um motivo (bloqueio, descarte): variant="reason" reasonLabel="Motivo do bloqueio"
 *       confirmLabel="Bloquear veículo" onConfirm={(reason) => bloquear(reason)}; `initialReason` já preenche o campo.
 * `tone="default"` usa o botão normal em vez do vermelho. `pending` trava tudo enquanto a ação roda.
 * O campo digitado e o motivo começam limpos toda vez que a janela abre. O foco fica preso na janela (Radix).
 * A lógica de habilitar o botão está em ./confirm-rules (testada).
 */
import { useId, useState, type ReactNode } from "react";
import {
  Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label,
} from "ui";
import { canConfirm, DEFAULT_CONFIRM_WORD, DEFAULT_MIN_REASON, type ConfirmVariant } from "./confirm-rules";

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  title: string;
  /** O que vai acontecer, em uma ou duas frases. */
  description: ReactNode;
  /** Verbo da ação: "Excluir", "Bloquear veículo", "Arquivar". */
  confirmLabel: string;
  cancelLabel?: string;
  variant?: ConfirmVariant;
  tone?: "danger" | "default";
  pending?: boolean;
  /** Palavra a digitar (variante typed). */
  confirmWord?: string;
  /** Rótulo do campo de motivo (variante reason). */
  reasonLabel?: string;
  reasonPlaceholder?: string;
  /** Texto que já vem no campo de motivo (o usuário pode editar). */
  initialReason?: string;
  minReasonLength?: number;
  onConfirm(reason: string): void;
}

function ConfirmBody({
  onOpenChange, title, description, confirmLabel, cancelLabel = "Cancelar", variant = "simple", tone = "danger",
  pending = false, confirmWord = DEFAULT_CONFIRM_WORD, reasonLabel = "Motivo", reasonPlaceholder, initialReason = "",
  minReasonLength = DEFAULT_MIN_REASON, onConfirm,
}: Omit<ConfirmDialogProps, "open">) {
  const fieldId = useId();
  const [typed, setTyped] = useState("");
  const [reason, setReason] = useState(initialReason);
  const enabled = canConfirm({ variant, pending, typed, confirmWord, reason, minReasonLength });
  return (
    <form onSubmit={(event) => { event.preventDefault(); if (enabled) onConfirm(reason.trim()); }} className="space-y-4">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      {variant === "typed" ? (
        <div className="space-y-2">
          <Label htmlFor={fieldId}>Digite {confirmWord} para confirmar:</Label>
          <Input id={fieldId} autoComplete="off" value={typed} onChange={(event) => setTyped(event.target.value)} disabled={pending} />
        </div>
      ) : null}
      {variant === "reason" ? (
        <div className="space-y-2">
          <Label htmlFor={fieldId}>{reasonLabel}</Label>
          <Input id={fieldId} autoComplete="off" value={reason} placeholder={reasonPlaceholder} onChange={(event) => setReason(event.target.value)} disabled={pending} />
        </div>
      ) : null}
      <DialogFooter className="gap-2 sm:gap-2">
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>{cancelLabel}</Button>
        <Button type="submit" variant={tone === "danger" ? "destructive" : "default"} disabled={!enabled}>{pending ? "Aguarde…" : confirmLabel}</Button>
      </DialogFooter>
    </form>
  );
}

export function ConfirmDialog({ open, onOpenChange, ...rest }: ConfirmDialogProps) {
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!rest.pending) onOpenChange(next); }}>
      <DialogContent className="sm:max-w-md">
        <ConfirmBody onOpenChange={onOpenChange} {...rest} />
      </DialogContent>
    </Dialog>
  );
}
