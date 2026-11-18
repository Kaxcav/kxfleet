import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { DatabaseBackup, Save, ShieldCheck } from "lucide-react";
import { Alert, AlertDescription, AlertTitle, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from "ui";
import { api } from "../../lib/api";
import { unwrap, useBusinessContext, type Schema } from "../shared/api";
import { ConfirmDialog } from "../shared/confirm-dialog";
import { notify } from "../shared/notify";
import { ErrorState, PageHeader, PageSkeleton } from "../shared/states";

function RetentionForm({ tenant }: { tenant: Schema["Tenant"] }) {
  const queryClient = useQueryClient();
  const settings = tenant.settings ?? { retention_days: 730, checklist_cadence_days: 1 };
  const initialDays = settings.retention_days || 730;
  const [days, setDays] = useState(initialDays);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const save = useMutation({
    mutationFn: () => unwrap(api.PATCH("/tenant", { body: { settings: { ...settings, retention_days: days } } })),
    onSuccess: (saved) => {
      queryClient.setQueryData(["tenant", saved.id], saved);
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      setConfirmOpen(false);
      notify.success("Prazo de guarda atualizado.");
    },
    onError: (error) => notify.error(error, "Não foi possível atualizar o prazo de guarda."),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!Number.isInteger(days) || days < 30 || days > 3650) return;
    // Reduzir o prazo apaga, na próxima rotina, o que já passou do novo limite: pede confirmação.
    if (days < initialDays) setConfirmOpen(true);
    else save.mutate();
  };
  return <div className="max-w-3xl space-y-6"><Alert><ShieldCheck aria-hidden="true" /><AlertTitle>O que acontece depois do prazo</AlertTitle><AlertDescription>Depois deste prazo, o sistema apaga automaticamente as fotos e assinaturas dos checklists e remove o local registrado. Os números e indicadores continuam. Essa exclusão não tem volta.</AlertDescription></Alert><Card><CardHeader><CardTitle className="flex items-center gap-2"><DatabaseBackup aria-hidden="true" />Prazo de guarda</CardTitle><CardDescription>O padrão é 730 dias (2 anos). Você pode escolher de 30 dias a 10 anos (3.650 dias).</CardDescription></CardHeader><CardContent><form onSubmit={submit}><Label htmlFor="retention-days">Guardar por quantos dias</Label><Input id="retention-days" className="mt-2 max-w-xs font-mono" type="number" min={30} max={3650} step={1} required value={days} onChange={(event) => setDays(Number(event.target.value))} aria-describedby="retention-help retention-error" /><p id="retention-help" className="mt-2 text-sm text-muted-foreground">Equivale a aproximadamente {(days / 365).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} anos. Se você reduzir o prazo, o que passar do novo limite é apagado na próxima limpeza automática.</p>{(!Number.isInteger(days) || days < 30 || days > 3650) ? <p id="retention-error" className="mt-2 text-sm text-status-fail">Informe um número inteiro entre 30 e 3.650 dias.</p> : null}<Button className="mt-5" type="submit" disabled={save.isPending || !Number.isInteger(days) || days < 30 || days > 3650}><Save aria-hidden="true" />{save.isPending ? "Salvando…" : "Salvar prazo"}</Button></form><ConfirmDialog open={confirmOpen} onOpenChange={setConfirmOpen} title={`Reduzir o prazo para ${days} dias?`} description={`Isso apaga na próxima limpeza tudo que tem mais de ${days} dias: fotos e assinaturas dos checklists. Não tem volta.`} confirmLabel="Reduzir e apagar" pending={save.isPending} onConfirm={() => save.mutate()} /></CardContent></Card></div>;
}

export function RetencaoPage() {
  const { tenantId } = useBusinessContext();
  const query = useQuery({ queryKey: ["tenant", tenantId], queryFn: () => unwrap(api.GET("/tenant", { params: { query: {} } })) });
  if (query.isPending) return <PageSkeleton cards={1} />;
  if (query.error) return <><PageHeader title="Guarda de fotos e dados" /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;
  return <div><PageHeader title="Guarda de fotos e dados" description="Defina por quanto tempo as fotos e assinaturas dos checklists ficam guardadas." /><RetentionForm key={`${query.data.id}-${query.data.updated_at ?? "original"}`} tenant={query.data} /></div>;
}
