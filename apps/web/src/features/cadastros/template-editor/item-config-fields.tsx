import { useState } from "react";
import { Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch } from "ui";
import { AppointmentsEditor } from "./appointments-editor";
import { PHOTO_GUIDES, RATING_FORMATS, supportsGuideImage } from "./item-type-meta";
import { isHttpUrl, mediaMinProblem } from "./schema";
import type { ItemConfig, ItemDef, JumpTarget, NcCategory } from "./types";

const UNLIMITED = "__unlimited__";

interface NumberFieldProps {
  id: string;
  label: string;
  value: number | undefined;
  min: number;
  max?: number;
  disabled: boolean;
  onChange(value: number | undefined): void;
}

function NumberField({ id, label, value, min, max, disabled, onChange }: NumberFieldProps) {
  return <div>
    <Label htmlFor={id}>{label}</Label>
    <Input id={id} className="mt-2" type="number" inputMode="numeric" min={min} max={max} disabled={disabled} value={value ?? ""} onChange={(event) => onChange(event.target.value === "" ? undefined : Number(event.target.value))} />
  </div>;
}

function TextField({ id, label, value, placeholder, disabled, onChange }: { id: string; label: string; value: string | undefined; placeholder?: string; disabled: boolean; onChange(value: string | undefined): void }) {
  return <div>
    <Label htmlFor={id}>{label}</Label>
    <Input id={id} className="mt-2" disabled={disabled} value={value ?? ""} placeholder={placeholder} onChange={(event) => onChange(event.target.value || undefined)} />
  </div>;
}

function SwitchField({ label, help, checked, disabled, onChange }: { label: string; help?: string; checked: boolean; disabled: boolean; onChange(checked: boolean): void }) {
  return <div>
    <label className="flex items-center gap-2 text-sm"><Switch checked={checked} disabled={disabled} onCheckedChange={onChange} />{label}</label>
    {help ? <p className="mt-1 text-xs text-muted-foreground">{help}</p> : null}
  </div>;
}

interface ItemConfigFieldsProps {
  itemId: string;
  def: ItemDef;
  categories: NcCategory[];
  /** Itens anteriores a este (destinos válidos de `asset_ref_item_code`). */
  previousItems: JumpTarget[];
  disabled: boolean;
  onConfig(patch: Partial<ItemConfig>): void;
}

/** Campos de `config` do item: os do tipo e, quando o tipo aceita, a imagem de referência. */
export function ItemConfigFields(props: ItemConfigFieldsProps) {
  const { itemId, def, disabled, onConfig } = props;
  return <>
    <TypeConfigFields {...props} />
    {supportsGuideImage(def.type) ? <GuideImageUrl id={`${itemId}-cfg-guide-url`} value={def.config?.guide_image_url} disabled={disabled} onConfig={onConfig} /> : null}
  </>;
}

/** Campos de `config` específicos do tipo do item. Só renderiza o que faz sentido para o tipo. */
function TypeConfigFields({ itemId, def, categories, previousItems, disabled, onConfig }: ItemConfigFieldsProps) {
  const config: ItemConfig = def.config ?? {};
  const type = def.type;
  const id = (suffix: string) => `${itemId}-cfg-${suffix}`;

  if (type === "text" || type === "long_text" || type === "scan_code" || type === "plate_chassis" || type === "number") {
    return <>
      <NumberField id={id("min")} label="Mínimo de caracteres" min={0} value={config.min_length} disabled={disabled} onChange={(min_length) => onConfig({ min_length })} />
      <NumberField id={id("max")} label="Máximo de caracteres" min={1} value={config.max_length} disabled={disabled} onChange={(max_length) => onConfig({ max_length })} />
      {type === "plate_chassis" ? <><MediaLimit id={id("media")} value={config.media_limit} min={config.media_min} disabled={disabled} onConfig={onConfig} /><PhotoGuide id={id("guide")} value={config.photo_guide} disabled={disabled} onConfig={onConfig} /></> : null}
    </>;
  }
  if (type === "date_only" || type === "date_time") {
    return <>
      <div className="flex items-end"><SwitchField label="Bloquear data anterior a hoje" checked={config.block_past_date === true} disabled={disabled} onChange={(block_past_date) => onConfig({ block_past_date })} /></div>
      <NumberField id={id("days")} label="Janela máxima (dias a partir de hoje)" min={0} value={config.limit_days} disabled={disabled} onChange={(limit_days) => onConfig({ limit_days })} />
    </>;
  }
  if (type === "photo" || type === "video") {
    return <><MediaLimit id={id("media")} value={config.media_limit} min={config.media_min} disabled={disabled} onConfig={onConfig} /><PhotoGuide id={id("guide")} value={config.photo_guide} disabled={disabled} onConfig={onConfig} /></>;
  }
  if (type === "attachment") return <MediaLimit id={id("media")} value={config.media_limit} min={config.media_min} disabled={disabled} onConfig={onConfig} />;
  if (type === "rating") {
    return <>
      <div>
        <Label htmlFor={id("format")}>Formato da avaliação</Label>
        <Select value={config.rating_format ?? "stars"} disabled={disabled} onValueChange={(rating_format) => onConfig({ rating_format })}>
          <SelectTrigger id={id("format")} className="mt-2"><SelectValue /></SelectTrigger>
          <SelectContent>{RATING_FORMATS.map((format) => <SelectItem key={format.value} value={format.value}>{format.label}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <TextField id={id("left")} label="Texto da ponta esquerda" value={config.rating_left_label} placeholder="Ruim" disabled={disabled} onChange={(rating_left_label) => onConfig({ rating_left_label })} />
      <TextField id={id("right")} label="Texto da ponta direita" value={config.rating_right_label} placeholder="Ótimo" disabled={disabled} onChange={(rating_right_label) => onConfig({ rating_right_label })} />
    </>;
  }
  if (type === "dropdown") {
    return <>
      <TextField id={id("link-label")} label="Texto do link de apoio" value={config.link_label} disabled={disabled} onChange={(link_label) => onConfig({ link_label })} />
      <TextField id={id("link-url")} label="Endereço (link) de apoio" value={config.link_url} placeholder="https://" disabled={disabled} onChange={(link_url) => onConfig({ link_url })} />
    </>;
  }
  if (type === "os_category") {
    return <>
      <div className="flex items-end"><SwitchField label="Usar como bloco" help="Os itens abaixo herdam a categoria escolhida." checked={config.use_as_block === true} disabled={disabled} onChange={(use_as_block) => onConfig(use_as_block ? { use_as_block } : { use_as_block: false, fixed_category_code: undefined })} /></div>
      <div className="flex items-end"><SwitchField label="Usar como tratativa da O.S." help="A resposta registra como o problema foi resolvido." checked={config.resolution === true} disabled={disabled} onChange={(resolution) => onConfig({ resolution })} /></div>
      {config.use_as_block ? <div>
        <Label htmlFor={id("fixed")}>Categoria fixa</Label>
        <Select value={config.fixed_category_code ?? ""} disabled={disabled} onValueChange={(fixed_category_code) => onConfig({ fixed_category_code })}>
          <SelectTrigger id={id("fixed")} className="mt-2"><SelectValue placeholder="Escolha a categoria de não conformidade" /></SelectTrigger>
          <SelectContent>{categories.map((category) => <SelectItem key={category.id} value={category.code}>{category.label}</SelectItem>)}</SelectContent>
        </Select>
      </div> : null}
      <AssetRefSelect id={id("asset-ref")} value={config.asset_ref_item_code} targets={previousItems} disabled={disabled} onConfig={onConfig} />
    </>;
  }
  if (type === "os_appointment") {
    return <>
      <div className="sm:col-span-2 lg:col-span-4"><AppointmentsEditor itemId={itemId} appointments={config.appointments ?? []} disabled={disabled} onChange={(appointments) => onConfig({ appointments })} /></div>
      <SwitchField label="Permitir apontamentos livres" checked={config.allow_dynamic_appointments === true} disabled={disabled} onChange={(allow_dynamic_appointments) => onConfig({ allow_dynamic_appointments })} />
      <SwitchField label="Exigir descrição em apontamento não OK" checked={config.note_required_on_nok === true} disabled={disabled} onChange={(note_required_on_nok) => onConfig({ note_required_on_nok })} />
      <SwitchField label="Campo de descrição geral" checked={config.description_enabled === true} disabled={disabled} onChange={(description_enabled) => onConfig({ description_enabled })} />
    </>;
  }
  if (type === "part_items") {
    return <>
      <TextField id={id("part-list")} label="Lista de peças" value={config.part_list_code} disabled={disabled} onChange={(part_list_code) => onConfig({ part_list_code })} />
      <div className="flex items-end"><SwitchField label="Habilitar busca na lista" checked={config.part_search === true} disabled={disabled} onChange={(part_search) => onConfig({ part_search })} /></div>
    </>;
  }
  return null;
}

function MediaLimit({ id, value, min, disabled, onConfig }: { id: string; value: number | undefined; min: number | undefined; disabled: boolean; onConfig(patch: Partial<ItemConfig>): void }) {
  const problem = mediaMinProblem(min, value);
  return <>
    <div>
      <Label htmlFor={id}>Limite de arquivos</Label>
      <Select value={value === undefined ? UNLIMITED : String(value)} disabled={disabled} onValueChange={(next) => onConfig({ media_limit: next === UNLIMITED ? undefined : Number(next) })}>
        <SelectTrigger id={id} className="mt-2"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={UNLIMITED}>Ilimitado</SelectItem>
          {[1, 2, 3, 4, 5].map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
    <div>
      <Label htmlFor={`${id}-min`}>Quantidade mínima</Label>
      <Input id={`${id}-min`} className="mt-2" type="number" inputMode="numeric" min={1} max={value} disabled={disabled} value={min ?? ""} aria-invalid={problem ? true : undefined} aria-describedby={`${id}-min-help`} onChange={(event) => onConfig({ media_min: event.target.value === "" ? undefined : Number(event.target.value) })} />
      <p id={`${id}-min-help`} className={problem ? "mt-1 text-xs text-destructive" : "mt-1 text-xs text-muted-foreground"}>{problem ?? "Deixe vazio para não exigir mínimo. Mínimo igual ao limite exige a quantidade exata de arquivos."}</p>
    </div>
  </>;
}

function PhotoGuide({ id, value, disabled, onConfig }: { id: string; value: string | undefined; disabled: boolean; onConfig(patch: Partial<ItemConfig>): void }) {
  return <div>
    <Label htmlFor={id}>Guia de enquadramento</Label>
    <Select value={value ?? "none"} disabled={disabled} onValueChange={(photo_guide) => onConfig({ photo_guide })}>
      <SelectTrigger id={id} className="mt-2"><SelectValue /></SelectTrigger>
      <SelectContent>{PHOTO_GUIDES.map((guide) => <SelectItem key={guide.value} value={guide.value}>{guide.label}</SelectItem>)}</SelectContent>
    </Select>
  </div>;
}

const NO_REF = "__none__";

/** Item ANTERIOR que identifica o ativo da O.S. (só itens anteriores como opção). */
function AssetRefSelect({ id, value, targets, disabled, onConfig }: { id: string; value: string | undefined; targets: JumpTarget[]; disabled: boolean; onConfig(patch: Partial<ItemConfig>): void }) {
  const known = !value || targets.some((target) => target.code === value);
  return <div>
    <Label htmlFor={id}>Item que identifica o ativo</Label>
    <Select value={value ?? NO_REF} disabled={disabled} onValueChange={(next) => onConfig({ asset_ref_item_code: next === NO_REF ? undefined : next })}>
      <SelectTrigger id={id} className="mt-2"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={NO_REF}>Nenhum</SelectItem>
        {targets.map((target) => <SelectItem key={target.code} value={target.code}>{target.label}</SelectItem>)}
        {!known && value ? <SelectItem value={value}>Item que não vem antes deste ({value})</SelectItem> : null}
      </SelectContent>
    </Select>
  </div>;
}

/** Endereço da imagem de exemplo exibida ao vistoriador, com pré-visualização. */
function GuideImageUrl({ id, value, disabled, onConfig }: { id: string; value: string | undefined; disabled: boolean; onConfig(patch: Partial<ItemConfig>): void }) {
  const [failed, setFailed] = useState<string>();
  const url = value?.trim() ?? "";
  const valid = url === "" || isHttpUrl(url);
  return <div className="sm:col-span-2">
    <Label htmlFor={id}>Endereço (link) da imagem de exemplo</Label>
    <Input id={id} className="mt-2" type="url" inputMode="url" disabled={disabled} value={value ?? ""} placeholder="https://" aria-invalid={!valid} onChange={(event) => onConfig({ guide_image_url: event.target.value || undefined })} />
    {!valid ? <p className="mt-1 text-xs text-status-fail" role="alert">Informe um endereço começando com http:// ou https://.</p> : null}
    {url !== "" && valid ? failed === url
      ? <p className="mt-2 text-xs text-muted-foreground">Não foi possível carregar a imagem deste endereço.</p>
      : <img src={url} alt="Pré-visualização da imagem de exemplo" className="mt-2 max-h-32 rounded-md border bg-muted object-contain" onError={() => setFailed(url)} /> : null}
  </div>;
}
