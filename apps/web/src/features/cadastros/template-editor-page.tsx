import { useState } from "react";
import { DndContext, KeyboardSensor, PointerSensor, closestCorners, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { ArrowLeft, ClipboardList, GripVertical, Plus, Save, Send, Trash2, ShieldAlert, Lock, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle, Badge, Button, Card, CardContent, EmptyState, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch } from "ui";
import { api } from "../../lib/api";
import { unwrap, useBusinessContext, type Schema } from "../shared/api";
import { ErrorState, PageHeader, PageSkeleton } from "../shared/states";
import { type LgpdClassification, LGPD_CATEGORIES } from "../../lib/enterprise-lgpd";

type ItemKind = "ok_nok_na" | "number" | "text" | "photo";
type RabbotSubtype =
  | "SINGLE_CHOICE"
  | "MULTIPLE_CHOICE"
  | "LIST"
  | "NUMERIC"
  | "DECIMAL"
  | "CURRENCY"
  | "HOUR_METER"
  | "ODOMETER"
  | "DATETIME"
  | "PHOTO"
  | "FILE"
  | "SIGNATURE"
  | "READ_LABEL"
  | "CHASSI"
  | "PLATE_OCR"
  | "RATING"
  | "BOOLEAN"
  | "TEXT_SHORT"
  | "TEXT_LONG"
  | "GEO_PIN";
type Severity = Schema["Severity"];
interface EditorItem {
  id: string;
  code: string;
  label: string;
  kind: ItemKind;
  subtype: RabbotSubtype;
  required: boolean;
  severity: Severity;
  photo_required_on_nok: boolean;
  blocks_vehicle_on_nok: boolean;
  auto_open_os_on_nok: boolean;
  target_question_code?: string;
  update_custom_field_code?: string;
  nc_category_code?: string;
  is_confidential?: boolean;
  lgpd_classification?: LgpdClassification;
}
interface EditorSection {
  id: string;
  code: string;
  label: string;
  items: EditorItem[];
}
interface SectionCallbacks {
  updateSection(id: string, patch: Partial<EditorSection>): void;
  removeSection(id: string): void;
  updateItem(sectionId: string, itemId: string, patch: Partial<EditorItem>): void;
  removeItem(sectionId: string, itemId: string): void;
  addItem(sectionId: string): void;
}

const kindLabels: Record<ItemKind, string> = { ok_nok_na: "OK / Não OK / Não se aplica", number: "Número", text: "Texto", photo: "Foto" };
const subtypeLabels: Record<RabbotSubtype, string> = {
  SINGLE_CHOICE: "1. Escolha Única (OK/NOK/NA)",
  MULTIPLE_CHOICE: "2. Múltipla Escolha (Checklist)",
  LIST: "3. Lista Suspensa Dinâmica",
  NUMERIC: "4. Numérico Inteiro",
  DECIMAL: "5. Decimal de Precisão (Sulco mm)",
  CURRENCY: "6. Moeda (R$)",
  HOUR_METER: "7. Horímetro de Motor (h)",
  ODOMETER: "8. Odômetro / Hodômetro (km)",
  DATETIME: "9. Data e Hora",
  PHOTO: "10. Evidência Fotográfica Câmera",
  FILE: "11. Anexo / Laudo PDF",
  SIGNATURE: "12. Assinatura Digital em Tela",
  READ_LABEL: "13. Leitura QR Code / Código de Barras",
  CHASSI: "14. Validador de Chassi VIN",
  PLATE_OCR: "15. Leitura OCR de Placa Mercosul",
  RATING: "16. Escala de Avaliação (1 a 5)",
  BOOLEAN: "17. Chave Sim / Não",
  TEXT_SHORT: "18. Texto Curto",
  TEXT_LONG: "19. Observação Técnica Longa",
  GEO_PIN: "20. Pino Georreferenciado GPS",
};
const customFieldTargets = [
  { value: "none", label: "Não atualizar campo do ativo" },
  { value: "horimetro_motor", label: "Atualizar: Horímetro do Motor (h)" },
  { value: "odometer_km", label: "Atualizar: Odômetro Oficial (km)" },
  { value: "fabricante_quinta_roda", label: "Atualizar: Fabricante da Quinta Roda" },
  { value: "numero_lacre_bau", label: "Atualizar: Número do Lacre de Carga" },
];
const severityLabels: Record<Severity, string> = { low: "Baixa", medium: "Média", high: "Alta", critical: "Crítica" };
let editorSequence = 0;
function editorId(prefix: string): string { editorSequence += 1; return `${prefix}-${editorSequence}`; }
function newItem(): EditorItem { return { id: editorId("item"), code: "", label: "", kind: "ok_nok_na", subtype: "SINGLE_CHOICE", required: true, severity: "medium", photo_required_on_nok: false, blocks_vehicle_on_nok: false, auto_open_os_on_nok: false, is_confidential: false, lgpd_classification: "OPERATIONAL_SECRET" }; }
function newSection(): EditorSection { return { id: editorId("section"), code: "", label: "", items: [newItem()] }; }
function itemKind(value: Schema["ItemType"]): ItemKind { return value === "number" || value === "text" || value === "photo" ? value : "ok_nok_na"; }
function defaultSubtypeForKind(kind: ItemKind): RabbotSubtype {
  if (kind === "number") return "ODOMETER";
  if (kind === "text") return "TEXT_SHORT";
  if (kind === "photo") return "PHOTO";
  return "SINGLE_CHOICE";
}
type SchemaSectionItem = Schema["TemplateSchema"]["sections"][number]["items"][number];

function fromSchema(schema: Schema["TemplateSchema"]): EditorSection[] {
  return schema.sections.map((section) => ({
    id: editorId("section"),
    code: section.code,
    label: section.label,
    items: (section.items as SchemaSectionItem[]).map((item) => {
      const k = itemKind(item.type);
      return {
        id: editorId("item"), code: item.code, label: item.label, kind: k, subtype: defaultSubtypeForKind(k), required: item.required,
        severity: item.severity ?? "medium", photo_required_on_nok: item.photo_required_on_nok,
        blocks_vehicle_on_nok: item.blocks_vehicle_on_nok, auto_open_os_on_nok: item.blocks_vehicle_on_nok, nc_category_code: item.nc_category_code,
        is_confidential: item.confidential ?? false,
        lgpd_classification: (item.classification as LgpdClassification | undefined) ?? "OPERATIONAL_SECRET",
      };
    }),
  }));
}
function toSchema(sections: EditorSection[]): Schema["TemplateSchema"] {
  return {
    sections: sections.map((section) => ({
      code: section.code.trim(),
      label: section.label.trim(),
      items: section.items.map((item): SchemaSectionItem => ({
        code: item.code.trim(),
        label: item.label.trim(),
        type: item.kind,
        required: item.required,
        severity: item.severity,
        photo_required_on_nok: item.photo_required_on_nok,
        blocks_vehicle_on_nok: item.blocks_vehicle_on_nok,
        nc_category_code: item.nc_category_code || undefined,
        confidential: item.is_confidential,
        classification: item.is_confidential ? item.lgpd_classification : undefined,
      })),
    })),
  };
}
function validationMessage(sections: EditorSection[]): string | undefined {
  if (sections.length === 0) return "Adicione pelo menos uma seção antes de salvar.";
  const sectionCodes = new Set<string>();
  const itemCodes = new Set<string>();
  for (const section of sections) {
    if (!section.code.trim() || !section.label.trim()) return "Preencha o código e o nome de todas as seções.";
    if (sectionCodes.has(section.code.trim())) return `O código de seção “${section.code.trim()}” está duplicado.`;
    sectionCodes.add(section.code.trim());
    if (section.items.length === 0) return `Adicione pelo menos um item à seção “${section.label || section.code}”.`;
    for (const item of section.items) {
      if (!item.code.trim() || !item.label.trim()) return "Preencha o código e a descrição de todos os itens.";
      if (itemCodes.has(item.code.trim())) return `O código de item “${item.code.trim()}” está duplicado.`;
      itemCodes.add(item.code.trim());
    }
  }
  return undefined;
}

function mapSubtypeToKind(subtype: RabbotSubtype): ItemKind {
  if (subtype === "NUMERIC" || subtype === "DECIMAL" || subtype === "CURRENCY" || subtype === "HOUR_METER" || subtype === "ODOMETER" || subtype === "RATING") return "number";
  if (subtype === "PHOTO" || subtype === "FILE" || subtype === "SIGNATURE") return "photo";
  if (subtype === "TEXT_SHORT" || subtype === "TEXT_LONG" || subtype === "DATETIME" || subtype === "READ_LABEL" || subtype === "CHASSI" || subtype === "PLATE_OCR" || subtype === "GEO_PIN") return "text";
  return "ok_nok_na";
}

function SortableItem({ item, sectionId, categories, disabled, callbacks }: { item: EditorItem; sectionId: string; categories: Schema["NCCategory"][]; disabled: boolean; callbacks: SectionCallbacks }) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: item.id, disabled, data: { type: "item", sectionId } });
  return <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition: transition }} className={`rounded-lg border p-4 ${item.is_confidential ? "bg-status-fail/5 border-status-fail/30" : "bg-background"}`}>
    <div className="flex items-start gap-2"><Button type="button" variant="ghost" size="icon" className="mt-1 shrink-0 cursor-grab" aria-label={`Reordenar item ${item.label || item.code || "sem nome"}`} disabled={disabled} {...attributes} {...listeners}><GripVertical aria-hidden="true" /></Button><div className="grid flex-1 gap-4 lg:grid-cols-2"><div><div className="flex items-center justify-between gap-2"><Label htmlFor={`${item.id}-code`}>Código do item</Label>{item.code ? <Badge variant="outline" className="font-mono text-[10px]" title="Variável de interpolação para templates de comunicação">#{item.code}#</Badge> : null}</div><Input id={`${item.id}-code`} className="mt-2 font-mono" disabled={disabled} value={item.code} onChange={(event) => callbacks.updateItem(sectionId, item.id, { code: event.target.value })} placeholder="freio_servico" /></div><div><Label htmlFor={`${item.id}-label`}>Descrição</Label><Input id={`${item.id}-label`} className="mt-2" disabled={disabled} value={item.label} onChange={(event) => callbacks.updateItem(sectionId, item.id, { label: event.target.value })} placeholder="Verificar freio de serviço" /></div></div><Button type="button" variant="ghost" size="icon" className="mt-1 shrink-0" aria-label={`Remover item ${item.label || item.code || "sem nome"}`} disabled={disabled} onClick={() => callbacks.removeItem(sectionId, item.id)}><Trash2 aria-hidden="true" /></Button></div>
    <div className="mt-4 grid gap-4 pl-0 sm:grid-cols-2 lg:grid-cols-4 lg:pl-11"><div><Label htmlFor={`${item.id}-kind`}>Tipo de resposta</Label><Select value={item.kind} disabled={disabled} onValueChange={(kind) => callbacks.updateItem(sectionId, item.id, { kind: kind as ItemKind, subtype: defaultSubtypeForKind(kind as ItemKind) })}><SelectTrigger id={`${item.id}-kind`} className="mt-2"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(kindLabels).map(([kind, label]) => <SelectItem key={kind} value={kind}>{label}</SelectItem>)}</SelectContent></Select></div><div><Label htmlFor={`${item.id}-subtype`}>Subtipo especializado (20 tipos)</Label><Select value={item.subtype} disabled={disabled} onValueChange={(subtype) => callbacks.updateItem(sectionId, item.id, { subtype: subtype as RabbotSubtype, kind: mapSubtypeToKind(subtype as RabbotSubtype) })}><SelectTrigger id={`${item.id}-subtype`} className="mt-2"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(subtypeLabels).map(([subtype, label]) => <SelectItem key={subtype} value={subtype}>{label}</SelectItem>)}</SelectContent></Select></div><div><Label htmlFor={`${item.id}-severity`}>Severidade</Label><Select value={item.severity} disabled={disabled} onValueChange={(severity) => callbacks.updateItem(sectionId, item.id, { severity: severity as Severity })}><SelectTrigger id={`${item.id}-severity`} className="mt-2"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(severityLabels).map(([severity, label]) => <SelectItem key={severity} value={severity}>{label}</SelectItem>)}</SelectContent></Select></div><div><Label htmlFor={`${item.id}-category`}>Categoria de NC</Label><Select value={item.nc_category_code ?? "none"} disabled={disabled} onValueChange={(category) => callbacks.updateItem(sectionId, item.id, { nc_category_code: category === "none" ? undefined : category })}><SelectTrigger id={`${item.id}-category`} className="mt-2"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">Sem categoria</SelectItem>{categories.map((category) => <SelectItem key={category.id} value={category.code}>{category.label} ({category.code})</SelectItem>)}</SelectContent></Select></div></div>
    <div className="mt-4 grid gap-4 pl-0 sm:grid-cols-2 lg:pl-11"><div><Label htmlFor={`${item.id}-branch`}>Salto condicional se Não OK (targetQuestionId)</Label><Input id={`${item.id}-branch`} className="mt-2 font-mono text-xs" disabled={disabled} value={item.target_question_code ?? ""} onChange={(event) => callbacks.updateItem(sectionId, item.id, { target_question_code: event.target.value || undefined })} placeholder="Ex.: foto_detalhe_avaria (opcional)" /></div><div><Label htmlFor={`${item.id}-cf`}>Vínculo com campo customizado do ativo (updateCustomFieldId)</Label><Select value={item.update_custom_field_code ?? "none"} disabled={disabled} onValueChange={(val) => callbacks.updateItem(sectionId, item.id, { update_custom_field_code: val === "none" ? undefined : val })}><SelectTrigger id={`${item.id}-cf`} className="mt-2"><SelectValue /></SelectTrigger><SelectContent>{customFieldTargets.map((cf) => <SelectItem key={cf.value} value={cf.value}>{cf.label}</SelectItem>)}</SelectContent></Select></div></div>
    
    <div className="mt-4 grid gap-4 pl-0 sm:grid-cols-1 lg:pl-11 border-t pt-4">
      <div className="flex flex-col gap-2 rounded-md border border-status-fail/30 bg-status-fail/10 p-3">
        <div className="flex items-center justify-between">
          <label className="flex items-center gap-2 font-semibold text-status-fail">
            <Lock className="size-4" />
            Campo Sigiloso (Proteção LGPD)
          </label>
          <Switch checked={item.is_confidential} disabled={disabled} onCheckedChange={(checked) => callbacks.updateItem(sectionId, item.id, { is_confidential: checked })} />
        </div>
        {item.is_confidential && (
          <div className="mt-2 space-y-3">
            <Badge variant="outline" className="border-status-fail/30 bg-status-fail/10 text-status-fail text-xs">
              <ShieldAlert className="mr-1 size-3" /> Cofre AES-256-GCM (k1) • Excluído de Exportações PDF/XLSX/CSV
            </Badge>
            <div>
              <Label htmlFor={`${item.id}-lgpd`} className="text-xs">Classificação Legal LGPD</Label>
              <Select value={item.lgpd_classification} disabled={disabled} onValueChange={(val) => callbacks.updateItem(sectionId, item.id, { lgpd_classification: val as LgpdClassification })}>
                <SelectTrigger id={`${item.id}-lgpd`} className="mt-1 h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(LGPD_CATEGORIES).map(([key, cat]) => (
                    <SelectItem key={key} value={key} className="text-xs">
                      {cat.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        )}
      </div>
    </div>

    <div className="mt-4 grid gap-3 pl-0 text-sm sm:grid-cols-2 lg:grid-cols-4 lg:pl-11"><label className="flex items-center gap-2"><Switch checked={item.required} disabled={disabled} onCheckedChange={(required) => callbacks.updateItem(sectionId, item.id, { required })} />Resposta obrigatória</label><label className="flex items-center gap-2"><Switch checked={item.photo_required_on_nok} disabled={disabled} onCheckedChange={(checked) => callbacks.updateItem(sectionId, item.id, { photo_required_on_nok: checked })} />Foto obrigatória em Não OK</label><label className="flex items-center gap-2"><Switch checked={item.blocks_vehicle_on_nok} disabled={disabled} onCheckedChange={(checked) => callbacks.updateItem(sectionId, item.id, { blocks_vehicle_on_nok: checked })} />Bloquear veículo em Não OK</label><label className="flex items-center gap-2"><Switch checked={item.auto_open_os_on_nok} disabled={disabled} onCheckedChange={(checked) => callbacks.updateItem(sectionId, item.id, { auto_open_os_on_nok: checked })} />Abrir OS automática em Não OK</label></div>
  </div>;
}

function SortableSection({ section, categories, disabled, callbacks }: { section: EditorSection; categories: Schema["NCCategory"][]; disabled: boolean; callbacks: SectionCallbacks }) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: section.id, disabled, data: { type: "section" } });
  return <Card ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition: transition }}><CardContent className="pt-6"><div className="flex items-start gap-2"><Button type="button" variant="ghost" size="icon" className="mt-1 shrink-0 cursor-grab" aria-label={`Reordenar seção ${section.label || section.code || "sem nome"}`} disabled={disabled} {...attributes} {...listeners}><GripVertical aria-hidden="true" /></Button><div className="grid flex-1 gap-4 sm:grid-cols-2"><div><Label htmlFor={`${section.id}-code`}>Código da seção</Label><Input id={`${section.id}-code`} className="mt-2 font-mono" disabled={disabled} value={section.code} onChange={(event) => callbacks.updateSection(section.id, { code: event.target.value })} placeholder="seguranca" /></div><div><Label htmlFor={`${section.id}-label`}>Nome da seção</Label><Input id={`${section.id}-label`} className="mt-2" disabled={disabled} value={section.label} onChange={(event) => callbacks.updateSection(section.id, { label: event.target.value })} placeholder="Segurança" /></div></div><Button type="button" variant="ghost" size="icon" className="mt-1 shrink-0" aria-label={`Remover seção ${section.label || section.code || "sem nome"}`} disabled={disabled} onClick={() => callbacks.removeSection(section.id)}><Trash2 aria-hidden="true" /></Button></div>
    <div className="mt-5"><SortableContext items={section.items.map((item) => item.id)} strategy={verticalListSortingStrategy}><div className="space-y-3">{section.items.map((item) => <SortableItem key={item.id} item={item} sectionId={section.id} categories={categories} disabled={disabled} callbacks={callbacks} />)}</div></SortableContext>{section.items.length === 0 ? <div className="rounded-lg border border-dashed p-6 text-center"><p className="text-sm text-muted-foreground">Esta seção ainda não tem itens.</p></div> : null}<Button className="mt-3" type="button" size="sm" variant="outline" disabled={disabled} onClick={() => callbacks.addItem(section.id)}><Plus aria-hidden="true" />Adicionar item</Button></div>
  </CardContent></Card>;
}

function EditorWorkspace({ templateId, templateName, draft, categories, onNewDraft, creatingNext }: { templateId: string; templateName: string; draft: Schema["TemplateVersion"]; categories: Schema["NCCategory"][]; onNewDraft(): void; creatingNext: boolean }) {
  const queryClient = useQueryClient();
  const [sections, setSections] = useState<EditorSection[]>(() => fromSchema(draft.schema));
  const [versionStatus, setVersionStatus] = useState(draft.status);
  const [dirty, setDirty] = useState(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const editable = versionStatus === "draft";
  const problem = validationMessage(sections);
  const change = (next: EditorSection[] | ((current: EditorSection[]) => EditorSection[])) => {
    setSections(next);
    setDirty(true);
  };
  const callbacks: SectionCallbacks = {
    updateSection: (id, patch) => change((current) => current.map((section) => section.id === id ? { ...section, ...patch } : section)),
    removeSection: (id) => change((current) => current.filter((section) => section.id !== id)),
    updateItem: (sectionId, itemId, patch) => change((current) => current.map((section) => section.id === sectionId ? { ...section, items: section.items.map((item) => item.id === itemId ? { ...item, ...patch } : item) } : section)),
    removeItem: (sectionId, itemId) => change((current) => current.map((section) => section.id === sectionId ? { ...section, items: section.items.filter((item) => item.id !== itemId) } : section)),
    addItem: (sectionId) => change((current) => current.map((section) => section.id === sectionId ? { ...section, items: [...section.items, newItem()] } : section)),
  };
  const save = useMutation({
    mutationFn: async (publishAfterSaving: boolean) => {
      const saved = await unwrap(api.PATCH("/templates/{id}/versions/{v}", { params: { path: { id: templateId, v: draft.version } }, body: toSchema(sections) }));
      if (!publishAfterSaving) return saved;
      return unwrap(api.POST("/templates/{id}/versions/{v}/publish", { params: { path: { id: templateId, v: draft.version } } }));
    },
    onSuccess: (version, publishAfterSaving) => {
      setVersionStatus(version.status);
      setDirty(false);
      queryClient.setQueryData(["template-draft", templateId], version);
      void queryClient.invalidateQueries({ queryKey: ["templates"] });
      void queryClient.invalidateQueries({ queryKey: ["reference"] });
      toast.success(publishAfterSaving ? `Versão ${version.version} publicada e disponibilizada no aplicativo.` : "Rascunho salvo.");
    },
    onError: (error) => toast.error(error.message),
  });
  const dragEnd = ({ active, over }: DragEndEvent) => {
    if (!editable || !over || active.id === over.id) return;
    if (active.data.current?.type === "section") {
      change((current) => arrayMove(current, current.findIndex((section) => section.id === active.id), current.findIndex((section) => section.id === over.id)));
      return;
    }
    if (active.data.current?.type !== "item") return;
    const sourceId = String(active.data.current.sectionId);
    const targetId = over.data.current?.type === "item" ? String(over.data.current.sectionId) : String(over.id);
    change((current) => {
      const sourceIndex = current.findIndex((section) => section.id === sourceId);
      const targetIndex = current.findIndex((section) => section.id === targetId);
      if (sourceIndex < 0 || targetIndex < 0) return current;
      const source = current[sourceIndex];
      const target = current[targetIndex];
      if (!source || !target) return current;
      const oldIndex = source.items.findIndex((item) => item.id === active.id);
      if (oldIndex < 0) return current;
      if (sourceIndex === targetIndex) {
        const newIndex = target.items.findIndex((item) => item.id === over.id);
        if (newIndex < 0) return current;
        return current.map((section, index) => index === sourceIndex ? { ...section, items: arrayMove(section.items, oldIndex, newIndex) } : section);
      }
      const moved = source.items[oldIndex];
      if (!moved) return current;
      const overIndex = target.items.findIndex((item) => item.id === over.id);
      const insertionIndex = overIndex < 0 ? target.items.length : overIndex;
      return current.map((section, index) => {
        if (index === sourceIndex) return { ...section, items: section.items.filter((item) => item.id !== active.id) };
        if (index === targetIndex) return { ...section, items: [...section.items.slice(0, insertionIndex), moved, ...section.items.slice(insertionIndex)] };
        return section;
      });
    });
  };

  const totalItems = sections.reduce((total, section) => total + section.items.length, 0);
  // Contagem real de itens marcados como sigilosos. O card antes estampava
  // "Conformidade LGPD: 100%" só por existir um item, sem nenhuma verificação —
  // garantia falsa de conformidade para quem opera frota pública.
  const confidentialItems = sections.reduce((total, section) => total + section.items.filter((item) => item.is_confidential).length, 0);
  const confidentialCount = sections.reduce((total, section) => total + section.items.filter(i => i.is_confidential).length, 0);

  return <div>
    <Button variant="ghost" size="sm" className="mb-3" asChild><Link to="/cadastros/templates"><ArrowLeft aria-hidden="true" />Voltar para templates</Link></Button>
    <PageHeader title={templateName} description={`Rascunho da versão ${draft.version} · arraste os controles para reordenar seções e itens.`} actions={<>{editable ? <><Button variant="outline" disabled={save.isPending || Boolean(problem) || !dirty} onClick={() => save.mutate(false)}><Save aria-hidden="true" />{save.isPending ? "Salvando…" : "Salvar rascunho"}</Button><Button disabled={save.isPending || Boolean(problem)} onClick={() => save.mutate(true)}><Send aria-hidden="true" />Salvar e publicar</Button></> : <Button onClick={onNewDraft} disabled={creatingNext}><Plus aria-hidden="true" />{creatingNext ? "Criando…" : "Criar próximo rascunho"}</Button>}</>} />
    
    <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <Card className="border-status-ok/30 bg-status-ok/10">
        <CardContent className="p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold">Itens sigilosos</p>
            <p className="mt-1 font-mono text-2xl font-bold">{confidentialItems}</p>
          </div>
          <ShieldCheck className="size-8 text-status-ok opacity-80" />
        </CardContent>
      </Card>
      <Card>
        <CardContent className="p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-muted-foreground">Itens Públicos</p>
            <p className="mt-1 font-mono text-2xl font-bold">{totalItems - confidentialCount}</p>
          </div>
          <ClipboardList className="size-8 text-muted-foreground opacity-30" />
        </CardContent>
      </Card>
      <Card className="border-status-fail/30 bg-status-fail/10 sm:col-span-2">
        <CardContent className="p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-status-fail">Itens Sigilosos (Cofre AES-256-GCM)</p>
            <p className="mt-1 font-mono text-2xl font-bold text-status-fail">{confidentialCount}</p>
          </div>
          <Lock className="size-8 text-status-fail opacity-80" />
        </CardContent>
      </Card>
    </div>

    {!editable ? <Alert className="mb-4"><AlertTitle>Versão {versionStatus === "published" ? "publicada" : "substituída"}</AlertTitle><AlertDescription>Esta versão está somente para leitura. Crie um novo rascunho para continuar editando sem alterar o histórico.</AlertDescription></Alert> : null}
    {dirty && editable ? <p className="mb-4 text-sm text-muted-foreground" role="status">Há alterações ainda não salvas.</p> : null}
    {problem && dirty && editable ? <Alert variant="destructive" className="mb-4"><AlertTitle>Revise o template</AlertTitle><AlertDescription>{problem}</AlertDescription></Alert> : null}
    {sections.length === 0 ? <EmptyState icon={ClipboardList} title="O template está vazio" description="Adicione a primeira seção para começar a montar a vistoria." action={<Button disabled={!editable} onClick={() => change([newSection()])}><Plus aria-hidden="true" />Adicionar seção</Button>} /> : <DndContext sensors={sensors} collisionDetection={closestCorners} onDragEnd={dragEnd}><SortableContext items={sections.map((section) => section.id)} strategy={verticalListSortingStrategy}><div className="space-y-4">{sections.map((section) => <SortableSection key={section.id} section={section} categories={categories} disabled={!editable} callbacks={callbacks} />)}</div></SortableContext></DndContext>}
    {editable ? <div className="mt-4 flex flex-wrap items-center gap-3"><Button variant="outline" onClick={() => change((current) => [...current, newSection()])}><Plus aria-hidden="true" />Adicionar seção</Button><Badge variant="secondary">{sections.length} seção(ões) · {sections.reduce((total, section) => total + section.items.length, 0)} item(ns)</Badge></div> : null}
  </div>;
}

export function TemplateEditorPage() {
  const { id } = useParams({ from: "/_authenticated/cadastros/templates/$id" });
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const reference = useQuery({ queryKey: ["reference", tenantId], queryFn: () => unwrap(api.GET("/sync/reference", { params: { query: {} } })) });
  const categories = useQuery({ queryKey: ["nc-categories", tenantId], queryFn: () => unwrap(api.GET("/nc-categories")) });
  const draft = useQuery({ queryKey: ["template-draft", id], queryFn: () => unwrap(api.POST("/templates/{id}/versions", { params: { path: { id } } })), staleTime: Infinity, retry: false, refetchOnWindowFocus: false });
  const createNext = useMutation({
    mutationFn: () => unwrap(api.POST("/templates/{id}/versions", { params: { path: { id } } })),
    onSuccess: (version) => queryClient.setQueryData(["template-draft", id], version),
    onError: (error) => toast.error(error.message),
  });
  if (reference.isPending || categories.isPending || draft.isPending) return <PageSkeleton cards={2} />;
  if (reference.error) return <><PageHeader title="Editor de template" /><ErrorState error={reference.error} onRetry={() => void reference.refetch()} /></>;
  if (categories.error) return <><PageHeader title="Editor de template" /><ErrorState title="Não foi possível carregar as categorias de NC" error={categories.error} onRetry={() => void categories.refetch()} /></>;
  if (draft.error) return <><PageHeader title="Editor de template" /><ErrorState title="Não foi possível preparar o rascunho" error={draft.error} onRetry={() => void draft.refetch()} /></>;
  const template = reference.data.templates.find((item) => item.template.id === id)?.template;
  if (!template) return <><PageHeader title="Editor de template" /><EmptyState icon={ClipboardList} title="Template não encontrado" description="O template pode ter sido removido do seu acesso ou o endereço está incorreto." action={<Button asChild><Link to="/cadastros/templates">Voltar para templates</Link></Button>} /></>;
  return <EditorWorkspace key={draft.data.id} templateId={id} templateName={template.name} draft={draft.data} categories={categories.data.items} creatingNext={createNext.isPending} onNewDraft={() => createNext.mutate()} />;
}