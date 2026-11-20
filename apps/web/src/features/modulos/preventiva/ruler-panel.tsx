import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button, Input } from "ui";
import { preventiveApi, type RulerSettings } from "../../../lib/ops/preventive-api";
import { notify } from "../../shared/notify";
import { useOsAccess } from "../os/os-data";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import {
  buildRulerBody, errorText, rulerChanged, rulerStatusNote, rulerToForm, STATUS_COLORS, STATUS_LABELS, validateRuler, type RulerForm,
} from "./logic";
import { FormErrors } from "./shared";

export const OVERVIEW_KEY = "preventiva-visao";

function LimitRow({ title, unit, planned, near, onPlanned, onNear, disabled, ids }: {
  title: string; unit: string; planned: string; near: string; disabled: boolean;
  onPlanned(value: string): void; onNear(value: string): void; ids: [string, string];
}) {
  const row = (status: "prevista" | "perto_de_vencer", id: string, value: string, onChange: (value: string) => void) => (
    <div className="flex items-center gap-2">
      <span aria-hidden="true" className="size-2.5 rounded-full" style={{ backgroundColor: STATUS_COLORS[status] }} />
      <label htmlFor={id} className="w-36 text-sm">{STATUS_LABELS[status]} (até)</label>
      <Input id={id} inputMode="numeric" className="w-28" value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} />
      <span className="text-sm text-muted-foreground">{unit}</span>
    </div>
  );
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-sm font-semibold">{title}</legend>
      <p className="text-xs text-muted-foreground">
        <span aria-hidden="true" className="mr-1 inline-block size-2 rounded-full align-middle" style={{ backgroundColor: STATUS_COLORS.em_dia }} />
        Em dia: acima do limite de Prevista. <span aria-hidden="true" className="mx-1 inline-block size-2 rounded-full align-middle" style={{ backgroundColor: STATUS_COLORS.vencida }} />
        Vencida: abaixo de zero.
      </p>
      {row("prevista", ids[0], planned, onPlanned)}
      {row("perto_de_vencer", ids[1], near, onNear)}
    </fieldset>
  );
}

/** A régua vale para a empresa toda: só o administrador edita ou restaura (o servidor recusa os outros perfis). */
export function rulerEditable(access: { canOperate: boolean; isAdmin: boolean; loading?: boolean }): boolean {
  return !access.loading && access.canOperate && access.isAdmin;
}

export function RulerPanel({ settings, canOperate }: { settings: RulerSettings; canOperate: boolean }) {
  const access = useOsAccess();
  const canEdit = rulerEditable({ canOperate, isAdmin: access.isAdmin, loading: access.loading });
  const queryClient = useQueryClient();
  const base = useId();
  const [form, setForm] = useState<RulerForm>(() => rulerToForm(settings));
  const [errors, setErrors] = useState<string[]>([]);
  const [confirmReset, setConfirmReset] = useState(false);
  const refresh = () => queryClient.invalidateQueries({ queryKey: [OVERVIEW_KEY] });
  const save = useMutation({
    mutationFn: () => preventiveApi.saveRuler(buildRulerBody(form)),
    onSuccess: () => { notify.success("Régua salva."); void refresh(); },
    onError: (error) => setErrors([errorText(error, "Não foi possível salvar a régua.")]),
  });
  const reset = useMutation({
    mutationFn: () => preventiveApi.resetRuler(),
    onSuccess: (next) => { setForm(rulerToForm(next)); setErrors([]); setConfirmReset(false); notify.success("Régua padrão restaurada."); void refresh(); },
    onError: (error) => { setConfirmReset(false); setErrors([errorText(error, "Não foi possível restaurar a régua padrão.")]); },
  });
  const set = (key: keyof RulerForm) => (value: string) => { setForm((current) => ({ ...current, [key]: value })); setErrors([]); };
  const dirty = rulerChanged(form, settings);
  return (
    <section aria-labelledby={`${base}-t`} className="space-y-4 rounded-lg border bg-card p-4">
      <div>
        <h2 id={`${base}-t`} className="text-base font-semibold">Régua da preventiva</h2>
        <p className="text-sm text-muted-foreground">Configure os ranges de KM faltante / tempo restante para classificar o status do ativo.</p>
        <p className="mt-1 text-sm font-medium" role="status">{rulerStatusNote(settings)}</p>
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        <LimitRow title="Régua de KM" unit="km" planned={form.kmPlanned} near={form.kmNear} disabled={!canEdit}
          onPlanned={set("kmPlanned")} onNear={set("kmNear")} ids={[`${base}-kp`, `${base}-kn`]} />
        <LimitRow title="Régua de Tempo" unit="dias" planned={form.daysPlanned} near={form.daysNear} disabled={!canEdit}
          onPlanned={set("daysPlanned")} onNear={set("daysNear")} ids={[`${base}-dp`, `${base}-dn`]} />
      </div>
      <FormErrors errors={errors} />
      {!canEdit && !access.loading ? <p className="text-xs text-muted-foreground">Só o administrador da empresa pode mudar a régua. Você pode ver os limites.</p> : null}
      {canEdit ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={!dirty || save.isPending} onClick={() => {
            const found = validateRuler(form);
            if (found.length > 0) { setErrors(found); return; }
            save.mutate();
          }}>{save.isPending ? "Salvando…" : "Salvar régua"}</Button>
          <Button type="button" variant="outline" disabled={settings.is_default && !dirty} onClick={() => (settings.is_default ? setForm(rulerToForm(settings)) : setConfirmReset(true))}>
            Restaurar padrão
          </Button>
        </div>
      ) : null}
      <ConfirmDialog open={confirmReset} onOpenChange={setConfirmReset} tone="default" pending={reset.isPending}
        title="Restaurar a régua padrão?"
        description={`Os limites voltam para KM ${settings.defaults.km.planned_until}/${settings.defaults.km.near_until} e tempo ${settings.defaults.days.planned_until}/${settings.defaults.days.near_until} dias. A situação dos ativos é recalculada.`}
        confirmLabel="Restaurar padrão" onConfirm={() => reset.mutate()} />
    </section>
  );
}
