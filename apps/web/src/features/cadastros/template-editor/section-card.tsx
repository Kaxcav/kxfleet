import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowUp, Copy, GripVertical, ListPlus, MoreVertical, Plus, Trash2 } from "lucide-react";
import {
  Alert, AlertDescription, AlertTitle, Button, Card, CardContent, DropdownMenu, DropdownMenuContent,
  DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Input, Label,
} from "ui";
import { AdvancedCode } from "./advanced-code";
import { ItemCard } from "./item-card";
import type { CustomFieldOption, EditorSection, JumpTarget, NcCategory, SectionCallbacks } from "./types";

interface SectionCardProps {
  section: EditorSection;
  categories: NcCategory[];
  customFields: CustomFieldOption[] | undefined;
  targetsFor(itemId: string): JumpTarget[];
  previousFor(itemId: string): JumpTarget[];
  canMoveUp: boolean;
  canMoveDown: boolean;
  notice?: string;
  onDismissNotice?(): void;
  disabled: boolean;
  callbacks: SectionCallbacks;
}

export function SectionCard({
  section, categories, customFields, targetsFor, previousFor,
  canMoveUp, canMoveDown, notice, onDismissNotice, disabled, callbacks,
}: SectionCardProps) {
  const name = section.label || section.code || "sem nome";
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition } = useSortable({
    id: section.id,
    disabled,
    data: { type: "section", itemCount: section.items.length, label: name },
  });
  return <Card ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }}>
    <CardContent className="pt-6">
      {notice ? (
        <Alert className="mb-4 border-status-warn/30 bg-status-warn/10">
          <AlertTitle>Atenção na seção duplicada</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span>{notice}</span>
            {onDismissNotice ? (
              <Button type="button" size="xs" variant="outline" onClick={onDismissNotice}>
                Entendi
              </Button>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="flex items-start gap-2">
        <Button
          ref={setActivatorNodeRef}
          type="button"
          variant="ghost"
          size="icon"
          className="mt-1 shrink-0 cursor-grab"
          aria-label={`Reordenar seção ${name}`}
          title="Arraste com o mouse ou aperte Espaço, use as setas e aperte Espaço para soltar"
          disabled={disabled}
          {...attributes}
          {...listeners}
        >
          <GripVertical aria-hidden="true" />
        </Button>
        <div className="flex-1">
          <div>
            <Label htmlFor={`${section.id}-label`}>Nome da seção na tela</Label>
            <Input id={`${section.id}-label`} className="mt-2" disabled={disabled} value={section.label} onChange={(event) => callbacks.updateSection(section.id, { label: event.target.value })} placeholder="Segurança" />
            <AdvancedCode id={`${section.id}-code`} value={section.code} disabled={disabled} placeholder="seguranca" onChange={(code) => callbacks.updateSection(section.id, { code })} />
          </div>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="icon" className="mt-1 shrink-0" aria-label={`Mais ações da seção ${name}`} disabled={disabled}>
              <MoreVertical aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onCloseAutoFocus={(event) => event.preventDefault()}>
            <DropdownMenuItem
              disabled={!canMoveUp}
              title={canMoveUp ? undefined : "Já é a primeira seção"}
              onSelect={() => callbacks.moveSection(section.id, "up")}
            >
              <ArrowUp aria-hidden="true" />Mover para cima
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={!canMoveDown}
              title={canMoveDown ? undefined : "Já é a última seção"}
              onSelect={() => callbacks.moveSection(section.id, "down")}
            >
              <ArrowDown aria-hidden="true" />Mover para baixo
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => callbacks.duplicateSection(section.id)}>
              <Copy aria-hidden="true" />Duplicar seção
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={() => callbacks.removeSection(section.id)}>
              <Trash2 aria-hidden="true" />Remover seção
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button type="button" variant="ghost" size="icon" className="mt-1 shrink-0" aria-label={`Duplicar seção ${name}`} disabled={disabled} onClick={() => callbacks.duplicateSection(section.id)}><Copy aria-hidden="true" /></Button>
        <Button type="button" variant="ghost" size="icon" className="mt-1 shrink-0" aria-label={`Remover seção ${name}`} disabled={disabled} onClick={() => callbacks.removeSection(section.id)}><Trash2 aria-hidden="true" /></Button>
      </div>
      <div className="mt-5">
        <SortableContext items={section.items.map((item) => item.id)} strategy={verticalListSortingStrategy}>
          <div className="space-y-3">{section.items.map((item, itemIndex) => <ItemCard key={item.id} item={item} sectionId={section.id} categories={categories} customFields={customFields} jumpTargets={targetsFor(item.id)} previousItems={previousFor(item.id)} canMoveUp={itemIndex > 0} canMoveDown={itemIndex < section.items.length - 1} disabled={disabled} callbacks={callbacks} />)}</div>
        </SortableContext>
        {section.items.length === 0 ? <div className="rounded-lg border border-dashed p-6 text-center"><p className="text-sm text-muted-foreground">Esta seção ainda não tem questões.</p></div> : null}
        <Button className="mt-3" type="button" size="sm" variant="outline" disabled={disabled} onClick={() => callbacks.addItem(section.id)}><Plus aria-hidden="true" />Adicionar questão</Button>
        <Button className="ml-2 mt-3" type="button" size="sm" variant="outline" disabled={disabled} onClick={() => callbacks.openBulkAdd(section.id)}><ListPlus aria-hidden="true" />Adicionar várias questões</Button>
      </div>
    </CardContent>
  </Card>;
}
