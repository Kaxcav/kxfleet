import { useState } from "react";
import { X } from "lucide-react";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch } from "ui";
import { HeaderFieldsEditor } from "./header-fields-editor";
import { ASSET_KIND_SUGGESTIONS, PRESENTATION_OPTIONS, USAGE_OPTIONS, addAssetKind, requiresFinalSignature, type SettingsDef } from "./settings";
import { TimeRestrictionEditor } from "./time-restriction-editor";

interface SettingsPanelProps {
  settings: SettingsDef;
  disabled: boolean;
  onChange(patch: Partial<SettingsDef>): void;
}

const kindLabel = (value: string): string => ASSET_KIND_SUGGESTIONS.find((kind) => kind.value === value)?.label ?? value;

/** Tipos de ativo: valores livres (chips), com as sugestões dos kinds que a API conhece. */
function AssetKindsField({ kinds, disabled, onChange }: { kinds: string[]; disabled: boolean; onChange(kinds: string[]): void }) {
  const [draft, setDraft] = useState("");
  const add = (value: string) => { onChange(addAssetKind(kinds, value)); setDraft(""); };
  return <div>
    <Label htmlFor="settings-asset-kinds">Tipos de ativo</Label>
    <div className="mt-2 flex gap-2">
      <Input id="settings-asset-kinds" list="settings-asset-kind-options" disabled={disabled} value={draft} placeholder="Escolha ou digite (vazio = todos)" onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); add(draft); } }} />
      <datalist id="settings-asset-kind-options">{ASSET_KIND_SUGGESTIONS.map((kind) => <option key={kind.value} value={kind.value}>{kind.label}</option>)}</datalist>
      <Button type="button" variant="outline" disabled={disabled || draft.trim() === ""} onClick={() => add(draft)}>Adicionar</Button>
    </div>
    {kinds.length > 0 ? <ul className="mt-2 flex flex-wrap gap-2" aria-label="Tipos de ativo selecionados">
      {kinds.map((kind) => <li key={kind}><Badge variant="secondary" className="gap-1">{kindLabel(kind)}<button type="button" className="rounded-sm hover:bg-background/60 disabled:opacity-50" aria-label={`Remover tipo de ativo ${kindLabel(kind)}`} disabled={disabled} onClick={() => onChange(kinds.filter((value) => value !== kind))}><X className="size-3" aria-hidden="true" /></button></Badge></li>)}
    </ul> : <p className="mt-1 text-xs text-muted-foreground">Sem restrição: o formulário vale para todos os tipos de ativo.</p>}
  </div>;
}

/** Painel "Configurações do formulário": edita `schema.settings` (os campos de origem seguem intactos). */
export function SettingsPanel({ settings, disabled, onChange }: SettingsPanelProps) {
  const usage = settings.usage ?? "internal";
  return <Card className="mb-6">
    <CardHeader><CardTitle>Configurações do formulário</CardTitle></CardHeader>
    <CardContent className="space-y-5">
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="lg:col-span-2">
          <Label htmlFor="settings-description">Descrição</Label>
          <textarea id="settings-description" rows={2} disabled={disabled} value={settings.description ?? ""} onChange={(event) => onChange({ description: event.target.value })} placeholder="Para que serve este formulário (opcional)" className="mt-2 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30" />
        </div>
        <div>
          <Label htmlFor="settings-usage">Uso do formulário</Label>
          <Select value={usage} disabled={disabled} onValueChange={(value) => onChange({ usage: value === "internal" ? undefined : value })}>
            <SelectTrigger id="settings-usage" className="mt-2"><SelectValue /></SelectTrigger>
            <SelectContent>{USAGE_OPTIONS.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div>
          <Label htmlFor="settings-presentation">Apresentação</Label>
          <Select value={settings.presentation ?? "sections"} disabled={disabled} onValueChange={(value) => onChange({ presentation: value === "sections" ? undefined : (value as NonNullable<SettingsDef["presentation"]>) })}>
            <SelectTrigger id="settings-presentation" className="mt-2"><SelectValue /></SelectTrigger>
            <SelectContent>{PRESENTATION_OPTIONS.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
          </Select>
          <p className="mt-1 text-xs text-muted-foreground">No aplicativo: todas as questões de uma seção na mesma tela, ou uma questão por vez.</p>
        </div>
        <AssetKindsField kinds={settings.asset_kinds ?? []} disabled={disabled} onChange={(asset_kinds) => onChange({ asset_kinds })} />
      </div>
      <div className="grid gap-3 text-sm sm:grid-cols-2">
        <label className="flex items-center gap-2"><Switch checked={settings.split_by_plates === true} disabled={disabled} onCheckedChange={(split_by_plates) => onChange({ split_by_plates })} />Criar um checklist para cada placa informada</label>
        <label className="flex items-center gap-2"><Switch checked={requiresFinalSignature(settings)} disabled={disabled} onCheckedChange={(require_final_signature) => onChange({ require_final_signature })} />Exigir assinatura ao finalizar</label>
        <label className="flex items-center gap-2"><Switch checked={settings.only_online === true} disabled={disabled} onCheckedChange={(only_online) => onChange({ only_online })} />Só pode ser preenchido com internet</label>
      </div>
      <TimeRestrictionEditor idPrefix="settings-time" enabled={settings.time_restriction_enabled === true} periods={settings.time_periods ?? []} disabled={disabled} onEnabled={(time_restriction_enabled) => onChange({ time_restriction_enabled })} onPeriods={(time_periods) => onChange({ time_periods })} />
      <HeaderFieldsEditor idPrefix="settings-header" fields={settings.header_fields ?? []} disabled={disabled} onChange={(header_fields) => onChange({ header_fields })} />
    </CardContent>
  </Card>;
}
