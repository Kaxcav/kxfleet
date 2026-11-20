import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { History, KeyRound, Pencil, Plus, Trash2 } from "lucide-react";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, EmptyState, Switch, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "ui";
import { integrationsApi, type Integration, type IntegrationOptions } from "../../../lib/ops/integrations-api";
import { useOsAccess } from "../../modulos/os/os-data";
import { useBusinessContext } from "../../shared/api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { notify } from "../../shared/notify";
import { ErrorState, formatDateTime, PageHeader, PageSkeleton } from "../../shared/states";
import { reportSetupError } from "../manutencao/report-error";
import { HistoryDialog } from "./history-dialog";
import { INTEGRATIONS_KEY, IntegrationFormDialog } from "./integration-form-dialog";
import { eventsSummary, lastDeliverySummary, limitsText, retryPolicyText, SIGNATURE_EXAMPLE, SIGNATURE_HEADERS, SIGNATURE_STEPS, type ExtendedIntegration } from "./integracoes-logic";
import { SecretDialog } from "./secret-dialog";

const OPTIONS_KEY = ["integrations-options"] as const;

function HowItWorks({ options }: { options: IntegrationOptions }) {
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Como funciona</CardTitle></CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p>Quando um dos eventos escolhidos acontece, o sistema envia um aviso (POST em JSON) para o endereço cadastrado. O envio é feito à parte, sem atrasar o que a pessoa estava fazendo no sistema.</p>
        <p>{retryPolicyText(options.policy)}</p>
        <p>{limitsText(options.policy)}</p>
        <p>Cada entrega tem um identificador único ({SIGNATURE_HEADERS.delivery}). Se o seu sistema receber o mesmo identificador duas vezes, pode descartar a repetição. A resposta do seu sistema nunca é mostrada inteira: o histórico guarda só o código e um trecho curto.</p>
        <details className="rounded-md border p-3">
          <summary className="cursor-pointer font-medium">Eventos que podem ser avisados</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {options.events.map((event) => <li key={event.key}><span className="font-medium">{event.label}</span> <span className="font-mono text-xs text-muted-foreground">({event.key})</span>: {event.fields.join(", ")}</li>)}
          </ul>
        </details>
        <details className="rounded-md border p-3">
          <summary className="cursor-pointer font-medium">Como conferir que o aviso veio do HyperFleet</summary>
          <p className="mt-2">Toda entrega leva a assinatura no cabeçalho {SIGNATURE_HEADERS.signature} e o horário em {SIGNATURE_HEADERS.timestamp}. Só quem tem o segredo da integração consegue gerar uma assinatura que confere.</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5">{SIGNATURE_STEPS.map((step) => <li key={step}>{step}</li>)}</ol>
          <pre className="mt-3 overflow-auto rounded-md border bg-muted p-3 text-xs">{SIGNATURE_EXAMPLE}</pre>
        </details>
      </CardContent>
    </Card>
  );
}

/** Integrações: avisos por webhook para o sistema da empresa. Ler: todos; gravar: administrador. */
export function IntegracoesPage() {
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const access = useOsAccess();
  const canEdit = access.isAdmin;
  const list = useQuery({ queryKey: [...INTEGRATIONS_KEY, tenantId], queryFn: integrationsApi.list });
  const options = useQuery({ queryKey: OPTIONS_KEY, queryFn: integrationsApi.options, staleTime: 5 * 60_000 });
  const [formFor, setFormFor] = useState<Integration | "nova" | null>(null);
  const [secret, setSecret] = useState<{ name: string; value: string } | null>(null);
  const [historyOf, setHistoryOf] = useState<Integration | null>(null);
  const [removing, setRemoving] = useState<Integration | null>(null);
  const [rotating, setRotating] = useState<Integration | null>(null);

  const refresh = () => void queryClient.invalidateQueries({ queryKey: INTEGRATIONS_KEY });
  const toggle = useMutation({
    mutationFn: (item: Integration) =>
      integrationsApi.update(item.id, { name: item.name, url: item.url, events: item.events, enabled: !item.enabled }),
    onSuccess: ({ integration }) => { refresh(); notify.success(integration.enabled ? `Integração ${integration.name} ligada.` : `Integração ${integration.name} desligada.`); },
    onError: (error) => reportSetupError(error, "Não foi possível mudar a integração."),
  });
  const remove = useMutation({
    mutationFn: (item: Integration) => integrationsApi.remove(item.id),
    onSuccess: () => { refresh(); setRemoving(null); notify.success("Integração excluída com sucesso!"); },
    onError: (error) => { setRemoving(null); reportSetupError(error, "Erro ao excluir a integração. Tente novamente."); },
  });
  const rotate = useMutation({
    mutationFn: (item: Integration) => integrationsApi.rotateSecret(item.id),
    onSuccess: ({ integration, secret: value }) => { refresh(); setRotating(null); setSecret({ name: integration.name, value }); },
    onError: (error) => { setRotating(null); reportSetupError(error, "Não foi possível trocar o segredo."); },
  });

  if (list.isPending || options.isPending || access.loading) return <PageSkeleton cards={1} />;
  if (list.error || !list.data || options.error || !options.data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Integrações" />
        <ErrorState error={list.error ?? options.error ?? new Error("integrações")} onRetry={() => { void list.refetch(); void options.refetch(); }} />
      </div>
    );
  }
  const items = list.data.items;
  const { events, policy } = options.data;
  const atLimit = items.length >= policy.max_integrations;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Integrações"
        description="Avise o sistema da sua empresa, por webhook, quando algo acontece aqui: por exemplo, quando uma ordem de serviço é aberta."
        actions={canEdit ? (
          <Button type="button" disabled={atLimit} title={atLimit ? `O limite é de ${policy.max_integrations} integrações.` : undefined} onClick={() => setFormFor("nova")}>
            <Plus className="size-4" aria-hidden="true" />Nova integração
          </Button>
        ) : undefined}
      />

      {items.length === 0 ? (
        <EmptyState
          title="Nenhuma integração configurada"
          description="Configure uma integração para enviar automaticamente os eventos da sua empresa, como a abertura e o fechamento de ordens de serviço, para o seu sistema externo."
          action={canEdit ? <Button type="button" onClick={() => setFormFor("nova")}>Criar primeira integração</Button> : undefined}
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nome</TableHead>
              <TableHead>URL da integração</TableHead>
              <TableHead>Eventos</TableHead>
              <TableHead>Última entrega</TableHead>
              <TableHead>Ligada</TableHead>
              <TableHead className="sticky right-0 z-10 bg-background shadow-[-1px_0_0_0_var(--border)]"><span className="sr-only">Ações</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(items as ExtendedIntegration[]).map((item) => {
              const last = lastDeliverySummary(item, formatDateTime);
              const summary = eventsSummary(item.events, events);
              return (
                <TableRow key={item.id} className="group">
                  <TableCell className="font-medium">{item.name}</TableCell>
                  <TableCell className="font-mono text-xs">
                    <span className="block max-w-48 truncate 2xl:max-w-64" title={item.url}>{item.url}</span>
                  </TableCell>
                  <TableCell className="text-sm">
                    <span className="block max-w-48 truncate 2xl:max-w-64" title={summary}>{summary}</span>
                  </TableCell>
                  <TableCell className="text-sm">
                    {last ? (
                      <div className="space-y-1">
                        <Badge variant={last.variant}>{last.badge}</Badge>{" "}
                        <div className="text-xs text-muted-foreground">{last.dateText}</div>
                      </div>
                    ) : <span className="text-muted-foreground">Nenhuma ainda</span>}
                  </TableCell>
                  <TableCell>
                    <Switch aria-label={`Integração ${item.name} ligada`} checked={item.enabled} disabled={!canEdit || toggle.isPending} onCheckedChange={() => toggle.mutate(item)} />
                  </TableCell>
                  <TableCell className="sticky right-0 z-10 bg-background whitespace-nowrap text-right shadow-[-1px_0_0_0_var(--border)] group-hover:bg-muted">
                    <Button type="button" variant="ghost" size="sm" onClick={() => setHistoryOf(item)}><History className="size-4" aria-hidden="true" />Histórico</Button>
                    {canEdit ? (
                      <>
                        <Button type="button" variant="ghost" size="icon-sm" aria-label={`Editar ${item.name}`} onClick={() => setFormFor(item)}><Pencil className="size-4" /></Button>
                        <Button type="button" variant="ghost" size="icon-sm" aria-label={`Trocar o segredo de ${item.name}`} onClick={() => setRotating(item)}><KeyRound className="size-4" /></Button>
                        <Button type="button" variant="ghost" size="icon-sm" aria-label={`Excluir ${item.name}`} onClick={() => setRemoving(item)}><Trash2 className="size-4" /></Button>
                      </>
                    ) : null}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      <HowItWorks options={options.data} />

      <IntegrationFormDialog
        open={formFor !== null}
        integration={formFor === "nova" ? null : formFor}
        events={events}
        onClose={() => setFormFor(null)}
        onCreated={(created, value) => setSecret({ name: created.name, value })}
      />
      <SecretDialog open={secret !== null} name={secret?.name ?? ""} secret={secret?.value ?? ""} onClose={() => setSecret(null)} />
      <HistoryDialog integration={historyOf} policy={policy} canOperate={canEdit} onClose={() => { setHistoryOf(null); refresh(); }} />
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => { if (!open) setRemoving(null); }}
        variant="typed"
        confirmWord="EXCLUIR"
        title="Excluir integração"
        description={<>Você está prestes a excluir a integração <strong>{removing?.name}</strong>. Essa exclusão é permanente: o histórico de entregas dela também é apagado e não poderá ser revertido.</>}
        confirmLabel="Excluir"
        pending={remove.isPending}
        onConfirm={() => { if (removing) remove.mutate(removing); }}
      />
      <ConfirmDialog
        open={rotating !== null}
        onOpenChange={(open) => { if (!open) setRotating(null); }}
        title={`Trocar o segredo de ${rotating?.name ?? ""}?`}
        description="Um novo segredo será gerado e mostrado uma única vez. O segredo atual deixa de valer na hora: atualize o seu sistema, senão ele passará a recusar os avisos."
        confirmLabel="Trocar segredo"
        tone="default"
        pending={rotate.isPending}
        onConfirm={() => { if (rotating) rotate.mutate(rotating); }}
      />
    </div>
  );
}
