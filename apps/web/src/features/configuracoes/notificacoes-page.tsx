import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Mail, Save } from "lucide-react";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from "ui";
import { api } from "../../lib/api";
import { unwrap, useBusinessContext, type Schema } from "../shared/api";
import { notify } from "../shared/notify";
import { ErrorState, PageHeader, PageSkeleton } from "../shared/states";
import { DEFAULT_SENDER_NAME, SENDER_ADDRESS, SENDER_NAME_MAX, cleanSenderName, senderPreview } from "./sender-name";

// Só o NOME do remetente é da empresa. O endereço é sempre o do sistema (o único
// que o provedor de e-mail aceita), por isso aparece só para leitura. O servidor
// usa o nome salvo em toda entrega de e-mail (apps/api/internal/notifications/queue.go).

function SenderForm({ tenant }: { tenant: Schema["Tenant"] }) {
  const queryClient = useQueryClient();
  const settings: Schema["TenantSettings"] = tenant.settings ?? { retention_days: 730, checklist_cadence_days: 1 };
  const saved = settings.notification_sender_name ?? "";
  const [name, setName] = useState(saved);
  const clean = cleanSenderName(name);
  const save = useMutation({
    mutationFn: () => unwrap(api.PATCH("/tenant", { body: { settings: { ...settings, notification_sender_name: clean } } })),
    onSuccess: (updated) => {
      queryClient.setQueryData(["tenant", updated.id], updated);
      setName(updated.settings?.notification_sender_name ?? "");
      notify.success("Nome do remetente salvo. Os próximos e-mails já saem com ele.");
    },
    onError: (error) => notify.error(error, "Não foi possível salvar o nome do remetente."),
  });
  const submit = (event: FormEvent) => { event.preventDefault(); save.mutate(); };
  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Mail aria-hidden="true" />Remetente dos e-mails</CardTitle>
        <CardDescription>O nome que aparece para quem recebe os e-mails da sua empresa.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-4">
          <div>
            <Label htmlFor="sender-name">Nome do remetente</Label>
            <Input id="sender-name" className="mt-2" maxLength={SENDER_NAME_MAX} value={name} onChange={(event) => setName(event.target.value)} aria-describedby="sender-name-help" />
            <p id="sender-name-help" className="mt-1 text-xs text-muted-foreground">Deixe em branco para usar “{DEFAULT_SENDER_NAME}”. Sinais como aspas, vírgula e @ não entram no nome.</p>
          </div>
          <div>
            <p className="text-sm font-medium">Quem recebe vê assim</p>
            <p className="mt-1 font-mono text-sm" data-testid="sender-preview">{senderPreview(name)}</p>
            <p className="mt-2 text-xs text-muted-foreground">O endereço de envio é sempre <span className="font-mono" data-testid="sender-address">{SENDER_ADDRESS}</span> e as respostas a ele não são lidas.</p>
          </div>
          <Button type="submit" disabled={save.isPending || clean === cleanSenderName(saved)}><Save aria-hidden="true" />{save.isPending ? "Salvando…" : "Salvar"}</Button>
        </form>
      </CardContent>
    </Card>
  );
}

export function NotificacoesPage() {
  const { tenantId } = useBusinessContext();
  const query = useQuery({ queryKey: ["tenant", tenantId], queryFn: () => unwrap(api.GET("/tenant", { params: { query: {} } })) });
  if (query.isPending) return <PageSkeleton cards={1} />;
  if (query.error) return <><PageHeader title="Notificações" /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;
  return <div><PageHeader title="Notificações" description="Como os e-mails da sua empresa chegam a quem recebe." /><SenderForm key={`${query.data.id}-${query.data.updated_at ?? "original"}`} tenant={query.data} /></div>;
}
