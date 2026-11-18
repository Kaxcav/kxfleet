import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, Save } from "lucide-react";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Checkbox, Input, Label } from "ui";
import { api } from "../../lib/api";
import { unwrap, useBusinessContext, type Schema } from "../shared/api";
import { notify } from "../shared/notify";
import { CHANNEL_LABELS } from "../shared/labels";
import { ErrorState, PageHeader, PageSkeleton } from "../shared/states";

type DefaultChannel = "inapp" | "push" | "email";
type NotificationSettings = Schema["TenantSettings"] & {
  notification_sender_email?: string;
  notification_sender_name?: string;
  notification_default_channels?: DefaultChannel[];
};
const channelLabels: Record<DefaultChannel, string> = CHANNEL_LABELS;

function NotificationsForm({ tenant }: { tenant: Schema["Tenant"] }) {
  const queryClient = useQueryClient();
  const settings = (tenant.settings ?? { retention_days: 730, checklist_cadence_days: 1 }) as NotificationSettings;
  const [senderEmail, setSenderEmail] = useState(settings.notification_sender_email ?? "");
  const [senderName, setSenderName] = useState(settings.notification_sender_name ?? tenant.name);
  const [channels, setChannels] = useState<DefaultChannel[]>(settings.notification_default_channels ?? ["inapp", "push"]);
  const save = useMutation({
    mutationFn: () => {
      const nextSettings: NotificationSettings = { ...settings, notification_sender_email: senderEmail.trim(), notification_sender_name: senderName.trim(), notification_default_channels: channels };
      return unwrap(api.PATCH("/tenant", { body: { settings: nextSettings as Schema["TenantSettings"] } }));
    },
    onSuccess: (saved) => {
      queryClient.setQueryData(["tenant", saved.id], saved);
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      notify.success("Notificações salvas.");
    },
    onError: (error) => notify.error(error, "Não foi possível salvar as notificações."),
  });
  const toggle = (channel: DefaultChannel, checked: boolean) => setChannels((current) => checked ? [...new Set([...current, channel])] : current.filter((item) => item !== channel));
  const submit = (event: FormEvent) => { event.preventDefault(); save.mutate(); };
  return <form onSubmit={submit}><div className="grid gap-6 lg:grid-cols-2"><Card><CardHeader><CardTitle>Remetente de e-mail</CardTitle><CardDescription>Nome e e-mail que aparecem nas mensagens enviadas pela empresa.</CardDescription></CardHeader><CardContent className="space-y-4"><div><Label htmlFor="sender-name">Nome do remetente</Label><Input id="sender-name" className="mt-2" required value={senderName} onChange={(event) => setSenderName(event.target.value)} placeholder="Ex.: Transportadora Exemplo" /></div><div><Label htmlFor="sender-email">E-mail do remetente</Label><Input id="sender-email" className="mt-2" required type="email" value={senderEmail} onChange={(event) => setSenderEmail(event.target.value)} placeholder="notificacoes@empresa.com.br" /><p className="mt-1 text-xs text-muted-foreground">Seu provedor de e-mail pode pedir que a empresa confirme o domínio (peça ao TI).</p></div></CardContent></Card><Card><CardHeader><CardTitle className="flex items-center gap-2"><BellRing aria-hidden="true" />Canais padrão</CardTitle><CardDescription>Como os alertas chegam, por padrão, ao criar uma regra nova. Cada regra pode ter seus próprios canais.</CardDescription></CardHeader><CardContent><fieldset><legend className="sr-only">Canais padrão das notificações</legend><div className="space-y-4">{(Object.entries(channelLabels) as [DefaultChannel, string][]).map(([channel, label]) => <label key={channel} className="flex items-center gap-3 rounded-lg border p-3 text-sm"><Checkbox checked={channels.includes(channel)} onCheckedChange={(checked) => toggle(channel, checked === true)} />{label}</label>)}</div></fieldset>{channels.length === 0 ? <p className="mt-3 text-xs text-status-warn">Nenhum canal marcado: cada regra nova vai precisar de canais escolhidos à mão.</p> : null}</CardContent></Card></div><Button className="mt-6" type="submit" disabled={save.isPending || !senderEmail.trim() || !senderName.trim()}><Save aria-hidden="true" />{save.isPending ? "Salvando…" : "Salvar notificações"}</Button></form>;
}

export function NotificacoesPage() {
  const { tenantId } = useBusinessContext();
  const query = useQuery({ queryKey: ["tenant", tenantId], queryFn: () => unwrap(api.GET("/tenant", { params: { query: {} } })) });
  if (query.isPending) return <PageSkeleton cards={2} />;
  if (query.error) return <><PageHeader title="Notificações" /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;
  return <div><PageHeader title="Notificações" description="Defina o remetente das mensagens e os canais padrão dos alertas." /><NotificationsForm key={`${query.data.id}-${query.data.updated_at ?? "original"}`} tenant={query.data} /></div>;
}
