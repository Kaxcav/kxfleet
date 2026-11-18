import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, AlertDescription, Button, Card, CardContent, CardHeader, CardTitle, Checkbox, Label } from "ui";
import { setupApi } from "../../../lib/ops/setup-api";
import { useOsAccess } from "../../modulos/os/os-data";
import { notify } from "../../shared/notify";
import { ErrorState, PageHeader, PageSkeleton } from "../../shared/states";
import { reportSetupError } from "./report-error";
import { toggleAssetField } from "./setup-logic";

const KEY = ["setup-stock-asset-fields"] as const;

/** Setup do Almoxarifado: informações do ativo nos pedidos de peça. */
export function StockSetupPage() {
  const queryClient = useQueryClient();
  const access = useOsAccess();
  const canEdit = access.isAdmin;
  const query = useQuery({ queryKey: KEY, queryFn: setupApi.stockAssetFields });
  const [draft, setDraft] = useState<string[] | null>(null);
  const selected = draft ?? query.data?.selected.map((field) => field.key) ?? [];

  const save = useMutation({
    mutationFn: () => setupApi.saveStockAssetFields(selected),
    onSuccess: (result) => { queryClient.setQueryData(KEY, result); setDraft(null); notify.success("Configuração salva com sucesso!"); },
    onError: (error) => reportSetupError(error, "Erro ao salvar configuração. Tente novamente."),
  });

  if (query.isPending || access.loading) return <PageSkeleton cards={1} />;
  if (query.error || !query.data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Setup do Almoxarifado" />
        <ErrorState error={query.error ?? new Error("campos")} onRetry={() => void query.refetch()} />
      </div>
    );
  }
  const { options, max } = query.data;
  const atLimit = selected.length >= max;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Setup do Almoxarifado"
        description="Informações do ativo nos pedidos de peça."
        actions={canEdit ? <Button type="button" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Salvando…" : "Salvar"}</Button> : undefined}
      />
      {!canEdit ? (
        <Alert><AlertDescription>Só o administrador da empresa pode alterar estas configurações. Você pode consultar o que está definido.</AlertDescription></Alert>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Identificação do ativo no Almoxarifado</CardTitle>
          <p className="text-sm text-muted-foreground">
            Escolha até {max} informações do ativo para o almoxarife reconhecer de qual veículo é o pedido, como a frota. Elas aparecem junto do número da O.S. no painel do almoxarifado.
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          <ul className="grid gap-2 sm:grid-cols-2">
            {options.map((option) => {
              const checked = selected.includes(option.key);
              return (
                <li key={option.key} className="flex items-center gap-2">
                  <Checkbox
                    id={`asset-${option.key}`}
                    checked={checked}
                    disabled={!canEdit || (!checked && atLimit)}
                    onCheckedChange={() => setDraft(toggleAssetField(selected, option.key, max).selected)}
                  />
                  <Label htmlFor={`asset-${option.key}`} className="font-normal">{option.label}</Label>
                </li>
              );
            })}
          </ul>
          {atLimit ? <p className="text-xs text-muted-foreground">Só é permitido escolher até {max} opções</p> : null}
          {canEdit && selected.length > 0 ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => setDraft([])}>Limpar seleção</Button>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
