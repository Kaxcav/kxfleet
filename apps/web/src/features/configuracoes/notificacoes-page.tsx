import { Mail } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "ui";
import { PageHeader } from "../shared/states";

/** Endereço real de envio dos e-mails do sistema (o mesmo da API: apps/api/internal/notifications/settings.go). */
const SENDER_ADDRESS = "noreply@kxfleet.app";

export function NotificacoesPage() {
  return <div><PageHeader title="Notificações" description="De onde saem os e-mails do sistema." /><Card className="max-w-2xl"><CardHeader><CardTitle className="flex items-center gap-2"><Mail aria-hidden="true" />Endereço de envio</CardTitle><CardDescription>Todos os e-mails do sistema saem deste endereço.</CardDescription></CardHeader><CardContent><p className="font-mono text-sm" data-testid="sender-address">{SENDER_ADDRESS}</p><p className="mt-2 text-xs text-muted-foreground">As respostas a esses e-mails não são lidas neste endereço.</p></CardContent></Card></div>;
}
