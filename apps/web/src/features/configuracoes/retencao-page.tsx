import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { DatabaseBackup, Save, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from "ui";
import { api } from "../../lib/api";
import { unwrap, useBusinessContext, type Schema } from "../shared/api";
import { ErrorState, PageHeader, PageSkeleton } from "../shared/states";

function RetentionForm({ tenant }: { tenant: Schema["Tenant"] }) {
  const queryClient = useQueryClient();
  const settings = tenant.settings ?? { retention_days: 730, checklist_cadence_days: 1 };
  const [days, setDays] = useState(settings.retention_days || 730);
  const save = useMutation({
    mutationFn: () => unwrap(api.PATCH("/tenant", { body: { settings: { ...settings, retention_days: days } } })),
    onSuccess: (saved) => {
      queryClient.setQueryData(["tenant", saved.id], saved);
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      toast.success("Período de retenção atualizado.");
    },
    onError: (error) => toast.error(error.message),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!Number.isInteger(days) || days < 30 || days > 3650) return;
    save.mutate();
  };
  return <div className="max-w-3xl space-y-6"><Alert><ShieldCheck aria-hidden="true" /><AlertTitle>Política de retenção e LGPD</AlertTitle><AlertDescription>Após o prazo, o processo diário expurga fotos e assinaturas armazenadas no R2 e anonimiza geolocalização e assinatura dos checklists. Os registros operacionais e os indicadores históricos são preservados sem esses dados pessoais e evidências.</AlertDescription></Alert><Card><CardHeader><CardTitle className="flex items-center gap-2"><DatabaseBackup aria-hidden="true" />Expurgo de evidências</CardTitle><CardDescription>O padrão é 730 dias. Escolha entre 30 e 3.650 dias, conforme a política de privacidade e as obrigações legais do tenant.</CardDescription></CardHeader><CardContent><form onSubmit={submit}><Label htmlFor="retention-days">Dias de retenção</Label><Input id="retention-days" className="mt-2 max-w-xs font-mono" type="number" min={30} max={3650} step={1} required value={days} onChange={(event) => setDays(Number(event.target.value))} aria-describedby="retention-help retention-error" /><p id="retention-help" className="mt-2 text-sm text-muted-foreground">Equivale a aproximadamente {(days / 365).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} anos. A redução do prazo passa a valer na próxima rotina de expurgo.</p>{(!Number.isInteger(days) || days < 30 || days > 3650) ? <p id="retention-error" className="mt-2 text-xs text-status-fail">Informe um número inteiro entre 30 e 3.650 dias.</p> : null}<Button className="mt-5" type="submit" disabled={save.isPending || !Number.isInteger(days) || days < 30 || days > 3650}><Save aria-hidden="true" />{save.isPending ? "Salvando…" : "Salvar retenção"}</Button></form></CardContent></Card></div>;
}

export function RetencaoPage() {
  const { tenantId } = useBusinessContext();
  const query = useQuery({ queryKey: ["tenant", tenantId], queryFn: () => unwrap(api.GET("/tenant", { params: { query: {} } })) });
  if (query.isPending) return <PageSkeleton cards={1} />;
  if (query.error) return <><PageHeader title="Retenção de dados" /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;
  return <div><PageHeader title="Retenção de dados" description="Defina por quanto tempo as evidências das vistorias ficam disponíveis." /><RetentionForm key={`${query.data.id}-${query.data.updated_at ?? "original"}`} tenant={query.data} /></div>;
}
