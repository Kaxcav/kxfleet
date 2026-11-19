import { useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
} from "ui";
import type { InviteLinkDialogData } from "./user-row-format";

interface InviteLinkDialogProps {
  dialog: InviteLinkDialogData | undefined;
  onClose(): void;
}

function InviteLinkDialogBody({
  dialog,
  onClose,
}: {
  dialog: InviteLinkDialogData;
  onClose(): void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [copyState, setCopyState] = useState<"copied" | "manual">();

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(dialog.inviteUrl);
      setCopyState("copied");
    } catch {
      inputRef.current?.select();
      setCopyState("manual");
    }
  };

  const recipient = dialog.name ? `${dialog.name} (${dialog.email})` : dialog.email;

  return (
    <>
      <DialogHeader>
        <DialogTitle>Link do convite</DialogTitle>
        <DialogDescription>
          O envio de e-mail não está ligado neste ambiente. Copie o link abaixo e envie para {recipient} criar a conta.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        <Alert>
          <AlertTitle>Link pessoal — válido por 7 dias</AlertTitle>
          <AlertDescription>
            {dialog.resend
              ? `Este novo link vale por 7 dias e é pessoal: serve apenas para ${dialog.email} criar a conta e definir a senha. O link anterior deixou de valer.`
              : `Este link vale por 7 dias e é pessoal: serve apenas para ${dialog.email} criar a conta e definir a senha. Não compartilhe com outras pessoas.`}
          </AlertDescription>
        </Alert>
        <div>
          <Label htmlFor="user-invite-link-url">Endereço do convite</Label>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <Input
              id="user-invite-link-url"
              ref={inputRef}
              readOnly
              value={dialog.inviteUrl}
              className="font-mono text-xs"
              onFocus={(event) => event.target.select()}
            />
            <Button type="button" onClick={() => void copyLink()}>
              {copyState === "copied" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
              Copiar link
            </Button>
          </div>
          {copyState === "copied" ? (
            <p role="status" className="mt-2 text-sm text-status-ok">
              Link copiado. Envie diretamente para a pessoa convidada.
            </p>
          ) : null}
          {copyState === "manual" ? (
            <p role="status" className="mt-2 text-sm text-muted-foreground">
              Não foi possível copiar sozinho. O link está selecionado: use Ctrl+C (ou toque e segure) para copiar.
            </p>
          ) : null}
        </div>
      </div>
      <DialogFooter>
        <Button type="button" onClick={onClose}>
          Concluir
        </Button>
      </DialogFooter>
    </>
  );
}

/** Diálogo exibido quando o ambiente não envia e-mail e o servidor devolve `invite_url` para cópia manual. */
export function InviteLinkDialog({ dialog, onClose }: InviteLinkDialogProps) {
  return (
    <Dialog
      open={dialog !== undefined}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-xl">
        {dialog ? <InviteLinkDialogBody key={dialog.inviteUrl} dialog={dialog} onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}
