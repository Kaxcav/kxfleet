import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Plus, Trash2 } from "lucide-react";
import { Button, Card, CardContent, Input, Label } from "ui";
import { ItemCard } from "./item-card";
import type { CustomFieldOption, EditorSection, JumpTarget, NcCategory, SectionCallbacks } from "./types";

interface SectionCardProps {
  section: EditorSection;
  categories: NcCategory[];
  customFields: CustomFieldOption[] | undefined;
  targetsFor(itemId: string): JumpTarget[];
  previousFor(itemId: string): JumpTarget[];
  disabled: boolean;
  callbacks: SectionCallbacks;
}

export function SectionCard({ section, categories, customFields, targetsFor, previousFor, disabled, callbacks }: SectionCardProps) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: section.id, disabled, data: { type: "section" } });
  const name = section.label || section.code || "sem nome";
  return <Card ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }}>
    <CardContent className="pt-6">
      <div className="flex items-start gap-2">
        <Button type="button" variant="ghost" size="icon" className="mt-1 shrink-0 cursor-grab" aria-label={`Reordenar seção ${name}`} disabled={disabled} {...attributes} {...listeners}><GripVertical aria-hidden="true" /></Button>
        <div className="grid flex-1 gap-4 sm:grid-cols-2">
          <div><Label htmlFor={`${section.id}-code`}>Código da seção</Label><Input id={`${section.id}-code`} className="mt-2 font-mono" disabled={disabled} value={section.code} onChange={(event) => callbacks.updateSection(section.id, { code: event.target.value })} placeholder="seguranca" /></div>
          <div><Label htmlFor={`${section.id}-label`}>Nome da seção</Label><Input id={`${section.id}-label`} className="mt-2" disabled={disabled} value={section.label} onChange={(event) => callbacks.updateSection(section.id, { label: event.target.value })} placeholder="Segurança" /></div>
        </div>
        <Button type="button" variant="ghost" size="icon" className="mt-1 shrink-0" aria-label={`Remover seção ${name}`} disabled={disabled} onClick={() => callbacks.removeSection(section.id)}><Trash2 aria-hidden="true" /></Button>
      </div>
      <div className="mt-5">
        <SortableContext items={section.items.map((item) => item.id)} strategy={verticalListSortingStrategy}>
          <div className="space-y-3">{section.items.map((item) => <ItemCard key={item.id} item={item} sectionId={section.id} categories={categories} customFields={customFields} jumpTargets={targetsFor(item.id)} previousItems={previousFor(item.id)} disabled={disabled} callbacks={callbacks} />)}</div>
        </SortableContext>
        {section.items.length === 0 ? <div className="rounded-lg border border-dashed p-6 text-center"><p className="text-sm text-muted-foreground">Esta seção ainda não tem itens.</p></div> : null}
        <Button className="mt-3" type="button" size="sm" variant="outline" disabled={disabled} onClick={() => callbacks.addItem(section.id)}><Plus aria-hidden="true" />Adicionar item</Button>
      </div>
    </CardContent>
  </Card>;
}
