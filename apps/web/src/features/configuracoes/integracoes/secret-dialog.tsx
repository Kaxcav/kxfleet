import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Alert, AlertDescription, AlertTitle, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "ui";

/** Mostra o segredo uma única vez. Depois de fechar, o sistema não consegue mostrá-lo de novo. */
export function SecretDialog({ open, name, secret, onClose }: { open: boolean; name: string; secret: string; onClose(): void }) {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(secret).then(
      () => { setCopied(true); setCopyFailed(false); },
      () => setCopyFailed(true),
    );
  };
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) { setCopied(false); setCopyFailed(false); onClose(); } }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Segredo da integração {name}</DialogTitle>
          <DialogDescription>Use este segredo no seu sistema para conferir que os avisos vêm mesmo do HyperFleet.</DialogDescription>
        </DialogHeader>
        <Alert>
          <AlertTitle>Guarde agora: ele só aparece esta vez</AlertTitle>
          <AlertDescription>Por segurança, o sistema não consegue mostrar este segredo de novo. Se perder, é preciso trocar por um novo (o antigo deixa de valer).</AlertDescription>
        </Alert>
        <div className="flex items-center gap-2">
          <code aria-label="Segredo" className="min-w-0 flex-1 break-all rounded-md border bg-muted p-3 font-mono text-sm select-all">{secret}</code>
          <Button type="button" variant="outline" onClick={copy}>
            {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
            {copied ? "Copiado" : "Copiar"}
          </Button>
        </div>
        {copyFailed ? <p role="alert" className="text-sm text-destructive">Não foi possível copiar. Selecione o texto e copie à mão.</p> : null}
        <DialogFooter>
          <Button type="button" onClick={() => { setCopied(false); setCopyFailed(false); onClose(); }}>Já guardei o segredo</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
