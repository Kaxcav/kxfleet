import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearch } from "@tanstack/react-router";
import { ArrowLeft, BellPlus, Pencil, Trash2 } from "lucide-react";
import { Controller, useForm, useWatch, type Resolver } from "react-hook-form";
import { schemas } from "contracts/gen/ts/zod";
import { Button, Card, CardContent, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, EmptyState, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch } from "ui";
import { api } from "../../lib/api";
import { bootstrapQueryOptions } from "../../lib/auth";
import { invalidateBusiness, unwrap, useBusinessContext, type AlertRule, type Schema } from "../shared/api";
import { ConfirmDialog } from "../shared/confirm-dialog";
import { CHANNEL_LABELS, plural } from "../shared/labels";
import { notify } from "../shared/notify";
import { ErrorState, PageHeader, PageSkeleton } from "../shared/states";

const typeLabels: Record<Schema["AlertRuleType"], string> = { no_checklist_days: "Sem checklist por dias", nc_rate_above_baseline: "Mais não conformidades que o normal", category_spike: "Aumento súbito em uma categoria", critical_nc: "Não conformidade crítica", vehicle_blocked: "Veículo bloqueado" };
type RuleForm = { name: string; type: Schema["AlertRuleType"]; enabled: boolean; channels: Schema["NotificationChannel"][]; unit_ids: string[]; days?: number; window_days?: number; baseline_days?: number; factor?: number };
const defaults: RuleForm = { name: "", type: "critical_nc", enabled: true, channels: ["inapp", "push"], unit_ids: [] };

export function AlertRulesPage() {
  const queryClient = useQueryClient();
  const search = useSearch({ strict: false });
  const { tenantId } = useBusinessContext();
  const rules = useQuery({ queryKey: ["alert-rules", tenantId], queryFn: () => unwrap(api.GET("/alert-rules", { params: { query: { limit: 100 } } })) });
  const bootstrap = useQuery(bootstrapQueryOptions(search.tenant));
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<AlertRule | undefined>();
  const [toDelete, setToDelete] = useState<AlertRule | undefined>();
  const form = useForm<RuleForm>({ resolver: zodResolver(schemas.AlertRuleInput) as Resolver<RuleForm>, defaultValues: defaults });
  const ruleType = useWatch({ control: form.control, name: "type" });
  const selectedChannels = useWatch({ control: form.control, name: "channels" });
  const selectedUnits = useWatch({ control: form.control, name: "unit_ids" });
  const save = useMutation({ mutationFn: (input: RuleForm) => {
    const rawParams: Record<string, number> = {};
    if (input.days !== undefined && Number.isFinite(input.days)) rawParams.days = input.days;
    if (input.window_days !== undefined && Number.isFinite(input.window_days)) rawParams.window_days = input.window_days;
    if (input.baseline_days !== undefined && Number.isFinite(input.baseline_days)) rawParams.baseline_days = input.baseline_days;
    if (input.factor !== undefined && Number.isFinite(input.factor)) rawParams.factor = input.factor;
    const params = rawParams as Schema["AlertRuleInput"]["params"];
    const shared = { name: input.name, enabled: input.enabled, channels: input.channels, unit_ids: input.unit_ids, params };
    if (editing) return unwrap(api.PATCH("/alert-rules/{id}", { params: { path: { id: editing.id } }, body: shared }));
    return unwrap(api.POST("/alert-rules", { body: { ...shared, type: input.type } }));
  }, onSuccess: (_, variables) => { notify.success(editing ? `Regra "${editing.name}" atualizada.` : `Regra "${variables.name}" criada.`); setOpen(false); setEditing(undefined); form.reset(defaults); invalidateBusiness(queryClient); }, onError: (error) => notify.error(error, "Não foi possível salvar a regra.") });
  const toggle = useMutation({ mutationFn: (rule: AlertRule) => unwrap(api.PATCH("/alert-rules/{id}", { params: { path: { id: rule.id } }, body: { enabled: !rule.enabled } })), onSuccess: (_, rule) => { notify.success(rule.enabled ? `Regra "${rule.name}" desativada.` : `Regra "${rule.name}" ativada.`); invalidateBusiness(queryClient); }, onError: (error) => notify.error(error, "Não foi possível alterar a regra.") });
  const remove = useMutation({ mutationFn: async (rule: AlertRule) => { const { error, response } = await api.DELETE("/alert-rules/{id}", { params: { path: { id: rule.id } }, parseAs: "text" }); if (error) throw new Error(`Falha ao excluir regra (${response.status})`); }, onSuccess: (_, rule) => { notify.success(`Regra "${rule.name}" excluída.`); setToDelete(undefined); invalidateBusiness(queryClient); }, onError: (error) => notify.error(error, "Não foi possível excluir a regra.") });
  const openCreate = () => { setEditing(undefined); form.reset(defaults); setOpen(true); };
  const openEdit = (rule: AlertRule) => { const params = rule.params ?? {}; const value = (key: string) => typeof params[key] === "number" ? params[key] as number : undefined; setEditing(rule); form.reset({ name: rule.name, type: rule.type, enabled: rule.enabled, channels: rule.channels, unit_ids: rule.unit_ids, days: value("days"), window_days: value("window_days"), baseline_days: value("baseline_days"), factor: value("factor") }); setOpen(true); };
  return <div>
    <Button variant="ghost" size="sm" className="mb-3" asChild><Link to="/alertas"><ArrowLeft aria-hidden="true" />Voltar para alertas</Link></Button>
    <PageHeader title="Regras de alertas" description="Escolha quando o sistema deve avisar e quem recebe." actions={<Button onClick={openCreate}><BellPlus aria-hidden="true" />Nova regra</Button>} />
    {rules.isPending ? <PageSkeleton cards={3} /> : rules.error ? <ErrorState error={rules.error} onRetry={() => void rules.refetch()} /> : rules.data.items.length === 0 ? <EmptyState icon={BellPlus} title="Nenhuma regra configurada" description="Crie a primeira regra para o sistema avisar quando algo fugir do normal." action={<Button onClick={openCreate}>Nova regra</Button>} /> : <div className="grid gap-4 lg:grid-cols-2">{rules.data.items.map((rule) => <Card key={rule.id}><CardContent className="pt-6"><div className="flex items-start justify-between gap-3"><div><h2 className="font-semibold">{rule.name}</h2><p className="mt-1 text-sm text-muted-foreground">{typeLabels[rule.type]}</p></div><Switch checked={rule.enabled} onCheckedChange={() => toggle.mutate(rule)} aria-label={`${rule.enabled ? "Desativar" : "Ativar"} regra ${rule.name}`} /></div><div className="mt-4 flex flex-wrap gap-2 text-xs text-muted-foreground"><span className="rounded-full bg-muted px-2 py-1">{rule.channels.map((channel) => CHANNEL_LABELS[channel as keyof typeof CHANNEL_LABELS] ?? "--").join(" · ")}</span><span className="rounded-full bg-muted px-2 py-1">{rule.unit_ids.length === 0 ? "Todas as filiais" : plural(rule.unit_ids.length, "filial", "filiais")}</span></div><div className="mt-4 flex gap-2"><Button size="sm" variant="outline" onClick={() => openEdit(rule)}><Pencil aria-hidden="true" />Editar</Button><Button size="sm" variant="ghost" disabled={remove.isPending} onClick={() => setToDelete(rule)}><Trash2 aria-hidden="true" />Excluir</Button></div></CardContent></Card>)}</div>}
    <ConfirmDialog open={toDelete !== undefined} onOpenChange={(next) => { if (!next) setToDelete(undefined); }} title={`Excluir a regra "${toDelete?.name ?? ""}"?`} description="O sistema deixa de avisar por esta regra. Não dá para desfazer." confirmLabel="Excluir regra" pending={remove.isPending} onConfirm={() => { if (toDelete) remove.mutate(toDelete); }} />
    <Dialog open={open} onOpenChange={setOpen}><DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"><DialogHeader><DialogTitle>{editing ? "Editar regra" : "Nova regra"}</DialogTitle><DialogDescription>O sistema confere esta regra sozinho e avisa pelos canais escolhidos.</DialogDescription></DialogHeader><form className="space-y-5" onSubmit={form.handleSubmit((values) => save.mutate(values))}>
      <div><Label htmlFor="rule-name">Nome</Label><Input id="rule-name" className="mt-2" {...form.register("name", { required: true, minLength: 3 })} />{form.formState.errors.name ? <p className="mt-1 text-xs text-status-fail">Informe um nome com pelo menos 3 caracteres.</p> : null}</div>
      <div>
        <Label htmlFor="rule-type">Condição</Label>
        <Controller
          control={form.control}
          name="type"
          render={({ field }) => (
            <Select value={field.value} onValueChange={field.onChange} disabled={Boolean(editing)}>
              <SelectTrigger id="rule-type" className="mt-2"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(typeLabels).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
            </Select>
          )}
        />
      </div>
      {ruleType === "no_checklist_days" ? <div><Label htmlFor="rule-days">Dias sem checklist</Label><Input id="rule-days" type="number" min={1} className="mt-2" {...form.register("days", { valueAsNumber: true, required: true, min: 1 })} /></div> : null}
      {ruleType === "nc_rate_above_baseline" || ruleType === "category_spike" ? <div className="grid gap-4 sm:grid-cols-3"><div><Label htmlFor="rule-window">Período (dias)</Label><Input id="rule-window" type="number" min={1} className="mt-2" {...form.register("window_days", { valueAsNumber: true })} /></div><div><Label htmlFor="rule-baseline">Dias de comparação (média normal)</Label><Input id="rule-baseline" type="number" min={1} className="mt-2" {...form.register("baseline_days", { valueAsNumber: true })} /></div><div><Label htmlFor="rule-factor">Fator</Label><Input id="rule-factor" type="number" min={1} step="0.1" className="mt-2" {...form.register("factor", { valueAsNumber: true })} /></div></div> : null}
      <fieldset><legend className="text-sm font-medium">Como avisar</legend><div className="mt-3 flex flex-wrap gap-4">{(["inapp", "push", "email"] as const).map((channel) => <label key={channel} className="flex items-center gap-2 text-sm"><Checkbox checked={selectedChannels.includes(channel)} onCheckedChange={(checked) => { const current = form.getValues("channels"); form.setValue("channels", checked ? [...new Set([...current, channel])] : current.filter((item) => item !== channel)); }} />{CHANNEL_LABELS[channel]}</label>)}</div></fieldset>
      <fieldset><legend className="text-sm font-medium">Filiais</legend><p className="text-xs text-muted-foreground">Nenhuma seleção significa todas as filiais.</p><div className="mt-3 grid gap-3 sm:grid-cols-2">{bootstrap.data?.units.map((unit) => <label key={unit.id} className="flex items-center gap-2 text-sm"><Checkbox checked={selectedUnits.includes(unit.id)} onCheckedChange={(checked) => { const current = form.getValues("unit_ids"); form.setValue("unit_ids", checked ? [...current, unit.id] : current.filter((id) => id !== unit.id)); }} />{unit.name}</label>)}</div></fieldset>
      <Controller control={form.control} name="enabled" render={({ field }) => <label className="flex items-center gap-3 text-sm"><Switch checked={field.value} onCheckedChange={field.onChange} />Regra ativa</label>} />
      <DialogFooter><Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancelar</Button><Button type="submit" disabled={save.isPending}>{save.isPending ? "Salvando…" : "Salvar regra"}</Button></DialogFooter>
    </form></DialogContent></Dialog>
  </div>;
}
