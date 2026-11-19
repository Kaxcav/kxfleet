import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useRef } from "react";
import { ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, Copy, GripVertical, MoreVertical, Trash2 } from "lucide-react";
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Input, Label, Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue, Switch } from "ui";
import { AdvancedCode } from "./advanced-code";
import { ItemConfigFields } from "./item-config-fields";
import { ITEM_TYPE_GROUPS, canResultNokNow, isDisplayOnly, supportsConfidential, supportsCustomField, usesOptions } from "./item-type-meta";
import { JumpSelect } from "./jump-select";
import { isUniqueKindItem } from "./structure";
import { SEVERITY_LABELS } from "../../shared/labels";
import { LgpdBlock } from "./lgpd-block";
import { OptionsEditor } from "./options-editor";
import type { CustomFieldOption, EditorItem, ItemCallbacks, JumpTarget, NcCategory, Severity } from "./types";

const NO_CUSTOM_FIELD = "__none__";
const ODOMETER = "odometer_km";

interface ItemCardProps {
  item: EditorItem;
  sectionId: string;
  categories: NcCategory[];
  /** Campos customizados do ativo da empresa; `undefined` quando não foi possível carregá-los. */
  customFields: CustomFieldOption[] | undefined;
  jumpTargets: JumpTarget[];
  /** Itens anteriores a este item. */
  previousItems: JumpTarget[];
  canMoveUp: boolean;
  canMoveDown: boolean;
  disabled: boolean;
  callbacks: ItemCallbacks;
}

export function ItemCard({ item, sectionId, categories, customFields, jumpTargets, previousItems, canMoveUp, canMoveDown, disabled, callbacks }: ItemCardProps) {
  const { def } = item;
  const id = item.id;
  // Nome interno do item ao entrar no campo: ao sair, saltos e referências que apontavam para ele são reescritos.
  const codeOnFocus = useRef("");
  const name = def.label || def.code || "sem nome";
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition } = useSortable({
    id: item.id,
    disabled,
    data: { type: "item", sectionId, label: name },
  });
  const display = isDisplayOnly(def.type, def.config);
  const asBlock = def.type === "os_category" && def.config?.use_as_block === true;
  const showNok = canResultNokNow(def.type, def.options, def.config);
  const customKnown = !def.update_custom_field_code || def.update_custom_field_code === ODOMETER || (customFields ?? []).some((field) => field.code === def.update_custom_field_code);
  const helpLength = def.help_text?.length ?? 0;
  const uniqueType = isUniqueKindItem(def);
  return <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={`rounded-lg border p-4 ${def.confidential ? "border-status-fail/30 bg-status-fail/5" : "bg-background"}`}>
    <div className="flex items-start gap-2">
      <Button
        ref={setActivatorNodeRef}
        type="button"
        variant="ghost"
        size="icon"
        className="mt-1 shrink-0 cursor-grab"
        aria-label={`Reordenar item ${name}`}
        title="Arraste com o mouse ou aperte Espaço, use as setas e aperte Espaço para soltar"
        disabled={disabled}
        {...attributes}
        {...listeners}
      >
        <GripVertical aria-hidden="true" />
      </Button>
      <div className="flex-1">
        <div>
          <Label htmlFor={`${id}-label`}>Nome na tela</Label>
          <Input id={`${id}-label`} className="mt-2" disabled={disabled} value={def.label} onChange={(event) => callbacks.updateItem(id, { label: event.target.value })} placeholder="Verificar freio de serviço" />
          <AdvancedCode id={`${id}-code`} value={def.code} disabled={disabled} placeholder="freio_servico" onFocus={() => { codeOnFocus.current = def.code; }} onBlur={() => callbacks.renameItemCode(id, codeOnFocus.current, def.code)} onChange={(code) => callbacks.updateItem(id, { code })} />
        </div>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon" className="mt-1 shrink-0" aria-label={`Mais ações da questão ${name}`} disabled={disabled}><MoreVertical aria-hidden="true" /></Button></DropdownMenuTrigger>
        {/* O foco vai para a questão criada (ou fica onde estava): não devolve ao botão do menu. */}
        <DropdownMenuContent align="end" onCloseAutoFocus={(event) => event.preventDefault()}>
          <DropdownMenuItem
            disabled={!canMoveUp}
            title={canMoveUp ? undefined : "Já é a primeira questão da seção"}
            onSelect={() => callbacks.moveItem(id, "up")}
          >
            <ArrowUp aria-hidden="true" />Mover para cima
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={!canMoveDown}
            title={canMoveDown ? undefined : "Já é a última questão da seção"}
            onSelect={() => callbacks.moveItem(id, "down")}
          >
            <ArrowDown aria-hidden="true" />Mover para baixo
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            disabled={uniqueType}
            title={uniqueType ? "O formulário só pode ter uma questão deste tipo" : undefined}
            onSelect={() => callbacks.duplicateItem(id)}
          >
            <Copy aria-hidden="true" />Duplicar
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => callbacks.addItemNextTo(id, "above")}><ArrowUpToLine aria-hidden="true" />Adicionar questão acima</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => callbacks.addItemNextTo(id, "below")}><ArrowDownToLine aria-hidden="true" />Adicionar questão abaixo</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button type="button" variant="ghost" size="icon" className="mt-1 shrink-0" aria-label={`Remover item ${name}`} disabled={disabled} onClick={() => callbacks.removeItem(id)}><Trash2 aria-hidden="true" /></Button>
    </div>

    <div className="mt-4 grid gap-4 lg:pl-11 sm:grid-cols-2 lg:grid-cols-4">
      <div>
        <Label htmlFor={`${id}-type`}>Tipo de resposta</Label>
        <Select value={def.type} disabled={disabled} onValueChange={(type) => callbacks.changeType(id, type as typeof def.type)}>
          <SelectTrigger id={`${id}-type`} className="mt-2"><SelectValue /></SelectTrigger>
          <SelectContent>{ITEM_TYPE_GROUPS.map((group) => <SelectGroup key={group.label}><SelectLabel>{group.label}</SelectLabel>{group.types.map((type) => <SelectItem key={type.value} value={type.value}>{type.label}</SelectItem>)}</SelectGroup>)}</SelectContent>
        </Select>
      </div>
      {showNok ? <>
        <div>
          <Label htmlFor={`${id}-severity`}>Gravidade</Label>
          <Select value={def.severity ?? "medium"} disabled={disabled} onValueChange={(severity) => callbacks.updateItem(id, { severity: severity as Severity })}>
            <SelectTrigger id={`${id}-severity`} className="mt-2"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(SEVERITY_LABELS).map(([severity, label]) => <SelectItem key={severity} value={severity}>{label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div>
          <Label htmlFor={`${id}-category`}>Categoria de não conformidade</Label>
          <Select value={def.nc_category_code ?? "none"} disabled={disabled} onValueChange={(category) => callbacks.updateItem(id, { nc_category_code: category === "none" ? undefined : category })}>
            <SelectTrigger id={`${id}-category`} className="mt-2"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="none">Sem categoria</SelectItem>{categories.map((category) => <SelectItem key={category.id} value={category.code}>{category.label}</SelectItem>)}{def.nc_category_code && !categories.some((category) => category.code === def.nc_category_code) ? <SelectItem value={def.nc_category_code}>Categoria não encontrada ({def.nc_category_code})</SelectItem> : null}</SelectContent>
          </Select>
        </div>
      </> : null}
      <ItemConfigFields itemId={id} def={def} categories={categories} previousItems={previousItems} disabled={disabled} onConfig={(patch) => callbacks.updateConfig(id, patch)} />
    </div>

    <div className="mt-4 grid gap-4 lg:pl-11 sm:grid-cols-2">
      <div>
        <div className="flex items-center justify-between gap-2"><Label htmlFor={`${id}-help`}>Texto de ajuda</Label><span className="text-xs text-muted-foreground" aria-live="polite">{helpLength}/250</span></div>
        <Input id={`${id}-help`} className="mt-2" maxLength={250} disabled={disabled} value={def.help_text ?? ""} onChange={(event) => callbacks.updateItem(id, { help_text: event.target.value })} placeholder="Orientação exibida abaixo da questão (opcional)" />
      </div>
      {!asBlock ? <JumpSelect id={`${id}-jump`} label="Ir para (depois deste item)" value={def.next_item_code} targets={jumpTargets} disabled={disabled} onChange={(next_item_code) => callbacks.updateItem(id, { next_item_code })} /> : null}
      {supportsCustomField(def.type, def.config) ? <div>
        <Label htmlFor={`${id}-cf`}>Atualizar campo do ativo com a resposta</Label>
        <Select value={def.update_custom_field_code ?? NO_CUSTOM_FIELD} disabled={disabled} onValueChange={(code) => callbacks.updateItem(id, { update_custom_field_code: code === NO_CUSTOM_FIELD ? undefined : code })}>
          <SelectTrigger id={`${id}-cf`} className="mt-2"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_CUSTOM_FIELD}>Não atualizar</SelectItem>
            <SelectItem value={ODOMETER}>Odômetro do ativo</SelectItem>
            {(customFields ?? []).map((field) => <SelectItem key={field.code} value={field.code}>{field.label}</SelectItem>)}
            {!customKnown && def.update_custom_field_code ? <SelectItem value={def.update_custom_field_code}>Campo não encontrado ({def.update_custom_field_code})</SelectItem> : null}
          </SelectContent>
        </Select>
        {customFields === undefined ? <p className="mt-1 text-xs text-muted-foreground">Não foi possível carregar os campos customizados do ativo; só o odômetro está disponível.</p> : null}
      </div> : null}
    </div>

    {usesOptions(def.type) && !asBlock ? <div className="mt-4 lg:pl-11"><OptionsEditor itemId={id} itemType={def.type} options={def.options ?? []} targets={jumpTargets} disabled={disabled} onChange={(options) => callbacks.updateItem(id, { options })} /></div> : null}

    {supportsConfidential(def.type) ? <div className="mt-4 border-t pt-4 lg:pl-11"><LgpdBlock itemId={id} def={def} disabled={disabled} callbacks={callbacks} /></div> : null}

    <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4 lg:pl-11">
      {!display ? <label className="flex items-center gap-2"><Switch checked={def.required !== false} disabled={disabled} onCheckedChange={(required) => callbacks.updateItem(id, { required })} />Resposta obrigatória</label> : null}
      {showNok ? <>
        <label className="flex items-center gap-2"><Switch checked={def.photo_required_on_nok === true} disabled={disabled} onCheckedChange={(checked) => callbacks.updateItem(id, { photo_required_on_nok: checked })} />Exigir foto se reprovado</label>
        <label className="flex items-center gap-2"><Switch checked={def.blocks_vehicle_on_nok === true} disabled={disabled} onCheckedChange={(checked) => callbacks.updateItem(id, { blocks_vehicle_on_nok: checked })} />Bloquear o ativo se reprovado</label>
      </> : null}
    </div>
  </div>;
}
