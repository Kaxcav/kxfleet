import { useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Alert, AlertDescription, AlertTitle, Button, DialogFooter, Input, Label } from "ui";
import { formatDateTime } from "../../shared/states";
import type { CreatedFormLink } from "./form-link-logic";

/** Depois de criar: o endereço aparece UMA vez, com "Copiar". */
export function CreatedLink({ link, onDone }: { link: CreatedFormLink; onDone(): void }) {
  const field = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState<"yes" | "manual">();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied("yes");
    } catch {
      field.current?.select();
      setCopied("manual");
    }
  };
  return <div className="space-y-4">
    <Alert>
      <AlertTitle>Copie o link agora</AlertTitle>
      <AlertDescription>Por segurança, este endereço não será mostrado de novo. Se perder, cancele este link e gere outro.</AlertDescription>
    </Alert>
    <div>
      <Label htmlFor="created-link-url">Link de preenchimento</Label>
      <div className="mt-2 flex gap-2">
        <Input id="created-link-url" ref={field} readOnly value={link.url} className="font-mono text-xs" onFocus={(event) => event.target.select()} />
        <Button type="button" onClick={() => void copy()}>{copied === "yes" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}{copied === "yes" ? "Copiado" : "Copiar"}</Button>
      </div>
      {copied === "manual" ? <p role="status" className="mt-2 text-sm text-muted-foreground">Não foi possível copiar sozinho. O link está selecionado: use Ctrl+C (ou toque e segure) para copiar.</p> : null}
      {copied === "yes" ? <p role="status" className="mt-2 text-sm text-muted-foreground">Link copiado. Envie a quem vai responder.</p> : null}
    </div>
    <dl className="grid gap-2 text-sm sm:grid-cols-2">
      <div><dt className="text-muted-foreground">Ativo</dt><dd className="font-mono font-medium">{link.vehicle_plate ?? "--"}</dd></div>
      <div><dt className="text-muted-foreground">Vale até</dt><dd className="font-medium">{formatDateTime(link.expires_at)}</dd></div>
      {link.recipient_email ? <div><dt className="text-muted-foreground">E-mail</dt><dd className="break-all font-medium">{link.recipient_email}{link.require_email_code ? " (exige código)" : ""}</dd></div> : null}
    </dl>
    <DialogFooter><Button type="button" onClick={onDone}>Concluir</Button></DialogFooter>
  </div>;
}
