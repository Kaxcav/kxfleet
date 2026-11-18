/** "Configurar metas das etapas": meta de tempo e limite de vagas por etapa do quadro (só administrador). */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label,
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton,
} from "ui";
import { opsApi, type StepSetting } from "../../../lib/ops-api";
import { useBusinessContext } from "../../shared/api";
import { notify } from "../../shared/notify";
import { ErrorState } from "../../shared/states";
import { DURATION_UNIT_LABELS, draftsFromSettings, osErrorMessage, settingsFromDrafts, type DurationUnit, type StepDraft } from "./os-logic";

export function StepSettingsDialog({ open, onOpenChange }: { open: boolean; onOpenChange(open: boolean): void }) {
  const { tenantId } = useBusinessContext();
  const query = useQuery({ queryKey: ["os-step-settings", tenantId], enabled: open, queryFn: opsApi.getStepSettings });
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Configurar metas das etapas</DialogTitle>
        <DialogDescription>Defina quanto tempo um cartão pode ficar em cada etapa e quantos cabem nela. Etapa sem meta ou sem limite não mostra esses dados no quadro.</DialogDescription>
      </DialogHeader>
      {query.isPending ? <div className="space-y-2" role="status" aria-label="Carregando as metas"><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /></div> : null}
      {query.error ? <ErrorState title="Não foi possível carregar as metas" error={query.error} onRetry={() => void query.refetch()} /> : null}
      {query.data ? <StepSettingsForm settings={query.data.settings} onDone={() => onOpenChange(false)} /> : null}
    </DialogContent>
  </Dialog>;
}

function StepSettingsForm({ settings, onDone }: { settings: StepSetting[]; onDone(): void }) {
  const queryClient = useQueryClient();
  const [drafts, setDrafts] = useState<StepDraft[]>(() => draftsFromSettings(settings));
  const save = useMutation({
    mutationFn: (rows: Parameters<typeof opsApi.saveStepSettings>[0]) => opsApi.saveStepSettings(rows),
    onSuccess: () => {
      notify.success("Metas das etapas salvas.");
      void queryClient.invalidateQueries({ queryKey: ["os-step-settings"] });
      void queryClient.invalidateQueries({ queryKey: ["ops-boards"] });
      onDone();
    },
    onError: (error) => notify.errorText(osErrorMessage(error, "Não foi possível salvar as metas.")),
  });
  const update = (step: string, changes: Partial<StepDraft>) => setDrafts((current) => current.map((draft) => draft.step === step ? { ...draft, ...changes } : draft));
  const submit = () => {
    const result = settingsFromDrafts(drafts);
    if (!result.ok) { notify.errorText(result.message); return; }
    save.mutate(result.settings);
  };
  return <form onSubmit={(event) => { event.preventDefault(); submit(); }}>
    <div className="space-y-4">{drafts.map((draft) => <fieldset key={draft.step} className="rounded-lg border p-3">
      <legend className="px-1 text-sm font-semibold">{draft.title}</legend>
      <div className="grid gap-3 sm:grid-cols-[1fr_9rem_9rem]">
        <div><Label htmlFor={`sla-${draft.step}`}>SLA - Tempo médio na coluna</Label><Input id={`sla-${draft.step}`} inputMode="decimal" className="mt-2" value={draft.slaValue} placeholder="Sem meta" onChange={(event) => update(draft.step, { slaValue: event.target.value })} /></div>
        <div><Label htmlFor={`unit-${draft.step}`}>Unidade</Label>
          <Select value={draft.slaUnit} onValueChange={(unit) => update(draft.step, { slaUnit: unit as DurationUnit })}>
            <SelectTrigger id={`unit-${draft.step}`} className="mt-2 w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{(Object.keys(DURATION_UNIT_LABELS) as DurationUnit[]).map((unit) => <SelectItem key={unit} value={unit}>{DURATION_UNIT_LABELS[unit]}</SelectItem>)}</SelectContent>
          </Select></div>
        <div><Label htmlFor={`wip-${draft.step}`}>Vagas</Label><Input id={`wip-${draft.step}`} inputMode="numeric" className="mt-2" value={draft.wip} placeholder="Sem limite" onChange={(event) => update(draft.step, { wip: event.target.value })} /></div>
      </div>
    </fieldset>)}</div>
    <DialogFooter className="mt-4">
      <Button type="button" variant="outline" onClick={onDone} disabled={save.isPending}>Cancelar</Button>
      <Button type="submit" disabled={save.isPending}>{save.isPending ? "Salvando..." : "Salvar metas"}</Button>
    </DialogFooter>
  </form>;
}
