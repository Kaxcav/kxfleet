import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label, Switch } from "ui";
import { integrationsApi, type Integration, type IntegrationEventDef } from "../../../lib/ops/integrations-api";
import { notify } from "../../shared/notify";
import { reportSetupError } from "../manutencao/report-error";
import { draftFromIntegration, EMPTY_DRAFT, inputFromDraft, toggleEvent, validateDraft, type IntegrationDraft } from "./integracoes-logic";

export const INTEGRATIONS_KEY = ["integrations"] as const;

interface Props {
  open: boolean;
  /** Integração em edição; nulo = nova. */
  integration: Integration | null;
  events: readonly IntegrationEventDef[];
  onClose(): void;
  /** Chamado ao criar, com o segredo (mostrado uma única vez). */
  onCreated(integration: Integration, secret: string): void;
}

export function IntegrationFormDialog(props: Props) {
  return (
    <Dialog open={props.open} onOpenChange={(next) => { if (!next) props.onClose(); }}>
      {props.open ? <IntegrationForm key={props.integration?.id ?? "nova"} {...props} /> : null}
    </Dialog>
  );
}

function IntegrationForm({ integration, events, onClose, onCreated }: Props) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<IntegrationDraft>(integration ? draftFromIntegration(integration) : EMPTY_DRAFT);
  const [touched, setTouched] = useState(false);
  const problem = validateDraft(draft);
  const patch = (next: Partial<IntegrationDraft>) => setDraft((current) => ({ ...current, ...next }));

  const save = useMutation({
    mutationFn: async () => {
      const input = inputFromDraft(draft);
      if (integration) return { integration: (await integrationsApi.update(integration.id, input)).integration, secret: null };
      return integrationsApi.create(input);
    },
    onSuccess: ({ integration: saved, secret }) => {
      void queryClient.invalidateQueries({ queryKey: INTEGRATIONS_KEY });
      notify.success(integration ? `Integração ${saved.name} salva com sucesso!` : `Integração ${saved.name} criada com sucesso!`);
      onClose();
      if (secret) onCreated(saved, secret);
    },
    onError: (error) => reportSetupError(error, "Erro ao salvar a integração. Tente novamente."),
  });

  const setHeader = (index: number, change: { name?: string; value?: string }) =>
    patch({ headers: draft.headers.map((h, i) => (i === index ? { ...h, ...change } : h)) });

  return (
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
      <form
        className="space-y-5"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setTouched(true);
          if (!problem) save.mutate();
        }}
      >
        <DialogHeader>
          <DialogTitle>{integration ? "Editar integração" : "Nova integração"}</DialogTitle>
          <DialogDescription>Informe o endereço do seu sistema e escolha quais acontecimentos devem ser avisados a ele.</DialogDescription>
        </DialogHeader>

        <div className="space-y-1.5">
          <Label htmlFor="int-name">Nome *</Label>
          <Input id="int-name" value={draft.name} maxLength={80} placeholder="Digite o nome da integração" onChange={(event) => patch({ name: event.target.value })} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="int-url">URL *</Label>
          <Input id="int-url" type="url" inputMode="url" value={draft.url} placeholder="https://sistema.suaempresa.com.br/webhook" onChange={(event) => patch({ url: event.target.value })} />
          <p className="text-xs text-muted-foreground">Só endereços https. Endereços da sua rede interna ou da própria máquina não são aceitos. O sistema envia um POST com o conteúdo em JSON.</p>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Eventos *</legend>
          <p className="text-xs text-muted-foreground">O endereço é avisado sempre que um destes acontecimentos ocorrer na sua empresa.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {events.map((event) => (
              <label key={event.key} htmlFor={`int-ev-${event.key}`} className="flex cursor-pointer items-center gap-2 rounded-md border p-2 text-sm">
                <Checkbox id={`int-ev-${event.key}`} checked={draft.events.includes(event.key)} onCheckedChange={() => patch({ events: toggleEvent(draft.events, event.key) })} />
                {event.label}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Cabeçalhos extras (opcional)</legend>
          <p className="text-xs text-muted-foreground">Enviados em toda entrega, por exemplo uma chave de acesso do seu sistema (Authorization). Os valores ficam guardados em segredo e não aparecem de novo nesta tela.</p>
          {integration && !draft.replaceHeaders ? (
            <div className="space-y-2 rounded-md border p-3 text-sm">
              {integration.header_names.length === 0 ? (
                <p className="text-muted-foreground">Nenhum cabeçalho extra configurado.</p>
              ) : (
                <p>Guardados: <span className="font-mono">{integration.header_names.join(", ")}</span> (valores ocultos).</p>
              )}
              <Button type="button" variant="outline" size="sm" onClick={() => patch({ replaceHeaders: true })}>Trocar cabeçalhos</Button>
            </div>
          ) : (
            <div className="space-y-2">
              {draft.headers.map((header, index) => (
                <div key={index} className="flex items-center gap-2">
                  <Input aria-label={`Nome do cabeçalho ${index + 1}`} value={header.name} placeholder="Nome do header" maxLength={64} onChange={(event) => setHeader(index, { name: event.target.value })} />
                  <Input aria-label={`Valor do cabeçalho ${index + 1}`} value={header.value} placeholder="Valor fixo" maxLength={500} autoComplete="off" onChange={(event) => setHeader(index, { value: event.target.value })} />
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remover cabeçalho ${index + 1}`} onClick={() => patch({ headers: draft.headers.filter((_, i) => i !== index) })}><Trash2 className="size-4" /></Button>
                </div>
              ))}
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" disabled={draft.headers.length >= 10} onClick={() => patch({ headers: [...draft.headers, { name: "", value: "" }] })}><Plus className="size-4" aria-hidden="true" />Adicionar cabeçalho</Button>
                {integration ? <Button type="button" variant="ghost" size="sm" onClick={() => patch({ replaceHeaders: false, headers: [] })}>Manter os que já estão guardados</Button> : null}
              </div>
              {integration && draft.replaceHeaders && draft.headers.length === 0 ? <p className="text-xs text-muted-foreground">Sem nenhuma linha, os cabeçalhos guardados serão apagados.</p> : null}
            </div>
          )}
        </fieldset>

        <div className="flex items-center gap-3">
          <Switch id="int-enabled" checked={draft.enabled} onCheckedChange={(checked) => patch({ enabled: checked })} />
          <Label htmlFor="int-enabled">{draft.enabled ? "Ligada: recebe os eventos escolhidos" : "Desligada: não recebe nada"}</Label>
        </div>

        {touched && problem ? <p role="alert" className="text-sm text-destructive">{problem}</p> : null}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={save.isPending}>{save.isPending ? "Salvando…" : "Salvar"}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
