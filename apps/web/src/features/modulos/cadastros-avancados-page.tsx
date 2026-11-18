import { useRef, useState, type FormEvent } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Braces, CheckCircle2, ClipboardCheck, FileClock, FileSpreadsheet, Link2, Mail, MessageSquareText, Plus, Send, ShieldCheck, Truck, Upload, UsersRound, Wrench } from "lucide-react";
import {
  Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Checkbox, Dialog,
  DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, EmptyState, Input,
  KpiTile, Label, Progress, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Tabs, TabsContent, TabsList, TabsTrigger,
} from "ui";
import { api } from "../../lib/api";
import { opsApi, type CommTemplate, type CustomFieldDef, type ImportEntity, type ImportResult } from "../../lib/ops-api";
import { unwrap } from "../shared/api";
import { downloadFile } from "../shared/download";
import { UserError } from "../shared/errors";
import { plural } from "../shared/labels";
import { notify } from "../shared/notify";
import { ErrorState, formatDate, formatDateTime, PageSkeleton } from "../shared/states";
import { CADASTROS_TAB_INFO, CNH_CATEGORIES, FIELD_TYPE_LABELS, IMPORT_ENTITY_LABELS, tabFromSearch, TRIGGER_OPTIONS, triggerLabel, type CadastrosTab } from "./cadastros-utils";
import { ModuleHeader } from "./module-page";

const registriesQueryKey = ["ops", "registries"] as const;
type RegistriesData = Awaited<ReturnType<typeof opsApi.listRegistries>>;
type DriverCategory = string;

const entityLabels: Record<CustomFieldDef["entity"], string> = {
  vehicle: "Ativos",
  checklist: "Checklists",
  service_order: "Ordens de Serviço (O.S.)",
  driver: "Condutores",
};
const fieldTypeLabels: Record<"TEXT" | "NUMERIC" | "CURRENCY" | "SINGLE_CHOICE", string> = {
  TEXT: "Texto",
  NUMERIC: "Número inteiro",
  CURRENCY: "Moeda",
  SINGLE_CHOICE: "Escolha única",
};
const driverStatusLabels = { active: "Ativo", blocked: "Bloqueado", inactive: "Inativo" } as const;
const textareaClassName = "min-h-28 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30";

function formatCpfInput(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
  if (digits.length <= 9) return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
}

function maskCpf(value: string): string {
  const digits = value.replace(/\D/g, "");
  return `***.${digits.slice(3, 6)}.${digits.slice(6, 9)}-**`;
}

function slugify(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function DriverDialog({ onClose }: { onClose(): void }) {
  const queryClient = useQueryClient();
  const [validation, setValidation] = useState("");
  const [form, setForm] = useState({ name: "", cpf: "", cnh_number: "", cnh_category: "AE" as DriverCategory, cnh_expires_at: "", unitId: "none", phone: "" });
  const unitsQuery = useQuery({ queryKey: ["cadastros-units"], queryFn: () => unwrap(api.GET("/units", { params: { query: { limit: 100 } } })) });
  const units = unitsQuery.data?.items ?? [];
  const create = useMutation({
    mutationFn: (payload: Parameters<typeof opsApi.createDriver>[0]) => opsApi.createDriver(payload),
    onSuccess: (driver) => {
      queryClient.setQueryData<RegistriesData>(registriesQueryKey, (current) => current ? { ...current, drivers: [driver, ...current.drivers] } : current);
      notify.success(`Condutor ${driver.name} cadastrado.`);
      onClose();
    },
    onError: (error) => notify.error(error, "Não foi possível cadastrar o condutor."),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (form.cpf.replace(/\D/g, "").length !== 11) {
      setValidation("Informe os 11 dígitos do CPF.");
      return;
    }
    if (form.cnh_number.length !== 11) {
      setValidation("Informe os 11 dígitos da CNH.");
      return;
    }
    setValidation("");
    create.mutate({
      name: form.name.trim(),
      cpf_masked: maskCpf(form.cpf),
      cnh_number: form.cnh_number,
      cnh_category: form.cnh_category,
      cnh_expires_at: form.cnh_expires_at,
      unit_id: form.unitId === "none" ? undefined : form.unitId,
      phone: form.phone.trim() || undefined,
    });
  };

  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader><DialogTitle>Novo condutor</DialogTitle><DialogDescription>Cadastre o condutor e a habilitação (CNH) dele. O CPF é guardado protegido.</DialogDescription></DialogHeader>
      <form className="space-y-4" onSubmit={submit}>
        {validation ? <p className="text-sm text-status-fail" role="alert">{validation}</p> : null}
        <div><Label htmlFor="new-driver-name">Nome completo</Label><Input id="new-driver-name" className="mt-2" required value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} /></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><Label htmlFor="new-driver-cpf">CPF</Label><Input id="new-driver-cpf" className="mt-2 font-mono" required inputMode="numeric" autoComplete="off" maxLength={14} placeholder="000.000.000-00" value={form.cpf} onChange={(event) => setForm((current) => ({ ...current, cpf: formatCpfInput(event.target.value) }))} /><p className="mt-1 text-xs text-muted-foreground">Depois de salvo, só aparecem alguns dígitos.</p></div>
          <div><Label htmlFor="new-driver-cnh">CNH</Label><Input id="new-driver-cnh" className="mt-2 font-mono" required inputMode="numeric" minLength={11} maxLength={11} pattern="[0-9]{11}" value={form.cnh_number} onChange={(event) => setForm((current) => ({ ...current, cnh_number: event.target.value.replace(/\D/g, "").slice(0, 11) }))} /></div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><Label htmlFor="new-driver-category">Categoria da CNH</Label><Select value={form.cnh_category} onValueChange={(cnh_category) => setForm((current) => ({ ...current, cnh_category: cnh_category as DriverCategory }))}><SelectTrigger id="new-driver-category" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent>{CNH_CATEGORIES.map((category) => <SelectItem key={category} value={category}>{category}</SelectItem>)}</SelectContent></Select></div>
          <div><Label htmlFor="new-driver-expiry">Validade da CNH</Label><Input id="new-driver-expiry" className="mt-2" required type="date" value={form.cnh_expires_at} onChange={(event) => setForm((current) => ({ ...current, cnh_expires_at: event.target.value }))} /></div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><Label htmlFor="new-driver-unit">Filial</Label><Select value={form.unitId} onValueChange={(unitId) => setForm((current) => ({ ...current, unitId }))}><SelectTrigger id="new-driver-unit" className="mt-2 w-full"><SelectValue placeholder="Selecione a filial" /></SelectTrigger><SelectContent><SelectItem value="none">Sem filial</SelectItem>{units.map((unit) => <SelectItem key={unit.id} value={unit.id}>{unit.name}</SelectItem>)}</SelectContent></Select></div>
          <div><Label htmlFor="new-driver-phone">Telefone</Label><Input id="new-driver-phone" className="mt-2" type="tel" placeholder="(11) 99999-0000" value={form.phone} onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))} /></div>
        </div>
        <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancelar</Button><Button type="submit" disabled={create.isPending}><Plus aria-hidden="true" />{create.isPending ? "Cadastrando…" : "Cadastrar condutor"}</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

function CustomFieldDialog({ onClose }: { onClose(): void }) {
  const queryClient = useQueryClient();
  const [validation, setValidation] = useState("");
  const [form, setForm] = useState({ label: "", code: "", entity: "vehicle" as CustomFieldDef["entity"], group_name: "", field_type: "TEXT" as keyof typeof fieldTypeLabels, auto_updated_by_question: "", options: "", required: false });
  const create = useMutation({
    mutationFn: (payload: Parameters<typeof opsApi.createCustomField>[0]) => opsApi.createCustomField(payload),
    onSuccess: (field) => {
      queryClient.setQueryData<RegistriesData>(registriesQueryKey, (current) => current ? { ...current, custom_fields: [field, ...current.custom_fields] } : current);
      notify.success(`Campo ${field.label} criado em ${entityLabels[field.entity]}.`);
      onClose();
    },
    onError: (error) => notify.error(error, "Não foi possível criar o campo."),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!/^[a-z][a-z0-9_]*$/.test(form.code)) {
      setValidation("Use um código iniciado por letra, apenas com letras minúsculas, números e sublinhado.");
      return;
    }
    setValidation("");
    create.mutate({
      label: form.label.trim(),
      code: form.code,
      entity: form.entity,
      group_name: form.group_name.trim(),
      field_type: form.field_type,
      required: form.required,
      options: form.field_type === "SINGLE_CHOICE" ? form.options.split(",").map((option) => option.trim()).filter(Boolean) : [],
      auto_updated_by_question: form.auto_updated_by_question.trim() || undefined,
    });
  };

  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader><DialogTitle>Novo campo customizado</DialogTitle><DialogDescription>Escolha onde o campo vale, o grupo dele e, se quiser, a questão de checklist que o atualiza sozinha.</DialogDescription></DialogHeader>
      <form className="space-y-4" onSubmit={submit}>
        {validation ? <p className="text-sm text-status-fail" role="alert">{validation}</p> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <div><Label htmlFor="custom-field-label">Nome do campo</Label><Input id="custom-field-label" className="mt-2" required value={form.label} onChange={(event) => setForm((current) => ({ ...current, label: event.target.value, code: current.code || slugify(event.target.value) }))} /></div>
          <div><Label htmlFor="custom-field-code">Código interno (gerado automaticamente)</Label><Input id="custom-field-code" className="mt-2 font-mono" required placeholder="campo_personalizado" value={form.code} onChange={(event) => setForm((current) => ({ ...current, code: event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "") }))} /></div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><Label htmlFor="custom-field-entity">Vale para</Label><Select value={form.entity} onValueChange={(entity) => setForm((current) => ({ ...current, entity: entity as CustomFieldDef["entity"] }))}><SelectTrigger id="custom-field-entity" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(entityLabels).map(([entity, label]) => <SelectItem key={entity} value={entity}>{label}</SelectItem>)}</SelectContent></Select></div>
          <div><Label htmlFor="custom-field-type">Tipo</Label><Select value={form.field_type} onValueChange={(field_type) => setForm((current) => ({ ...current, field_type: field_type as keyof typeof fieldTypeLabels }))}><SelectTrigger id="custom-field-type" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(fieldTypeLabels).map(([type, label]) => <SelectItem key={type} value={type}>{label}</SelectItem>)}</SelectContent></Select></div>
        </div>
        <div><Label htmlFor="custom-field-group">Grupo</Label><Input id="custom-field-group" className="mt-2" required placeholder="Ex.: Dados do motor" value={form.group_name} onChange={(event) => setForm((current) => ({ ...current, group_name: event.target.value }))} /></div>
        <div><Label htmlFor="custom-field-question">Atualizar com a resposta de qual questão? (opcional)</Label><Input id="custom-field-question" className="mt-2 font-mono" placeholder="Código da questão" value={form.auto_updated_by_question} onChange={(event) => setForm((current) => ({ ...current, auto_updated_by_question: event.target.value }))} /><p className="mt-1 text-xs text-muted-foreground">Se preencher, cada checklist que tiver essa questão atualiza este campo sozinho.</p></div>
        {form.field_type === "SINGLE_CHOICE" ? <div><Label htmlFor="custom-field-options">Opções</Label><Input id="custom-field-options" className="mt-2" required placeholder="Opção 1, Opção 2, Opção 3" value={form.options} onChange={(event) => setForm((current) => ({ ...current, options: event.target.value }))} /><p className="mt-1 text-xs text-muted-foreground">Separe as opções por vírgula.</p></div> : null}
        <Label className="flex items-center gap-2 font-normal"><Checkbox checked={form.required} onCheckedChange={(checked) => setForm((current) => ({ ...current, required: checked === true }))} />Campo obrigatório</Label>
        <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancelar</Button><Button type="submit" disabled={create.isPending}><Plus aria-hidden="true" />{create.isPending ? "Criando…" : "Criar campo customizado"}</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

const templateTokens = [
  { token: "{{vehicle_plate}}", key: "vehicle_plate" },
  { token: "#{{codeLabel}}#", key: "codeLabel" },
  { token: "|form_web_url|", key: "form_web_url" },
  { token: "|client_view_url|", key: "client_view_url" },
  { token: "|document_url|", key: "document_url" },
];
// Valores de exemplo usados só para pré-visualizar o template (não são registros reais).
// O link verdadeiro é gerado quando a mensagem é de fato enviada.
const defaultPreviewValues: Record<string, string> = {
  vehicle_plate: "(placa)",
  unit_name: "(filial)",
  codeLabel: "(código)",
  supplier_name: "(fornecedor)",
  acquisition_code: "(aquisição)",
  budget_code: "(orçamento)",
  total_amount: "(valor)",
  form_web_url: "https://exemplo.hyperfleet/checklist/aberto/{token}",
  client_view_url: "https://exemplo.hyperfleet/timeline-publica/{token}",
  document_url: "https://exemplo.hyperfleet/os-externa/{token}",
};

function variableKey(variable: string): string {
  return variable.replaceAll("|", "").replace(/[{}#]/g, "").trim();
}

function renderTemplate(template: string, values: Record<string, string>): string {
  return template
    .replace(/\{\{\s*([\w.]+)\s*\}\}/g, (match, key: string) => values[key] ?? match)
    .replace(/\|([a-zA-Z0-9_]+)\|/g, (match, key: string) => values[key] ?? match);
}

type CommChannel = "email" | "sms" | "push";

const commChannelLabels: Record<CommChannel, string> = {
  email: "E-mail",
  sms: "SMS",
  push: "Notificação no celular",
};

function TemplateStudio({ templates }: { templates: CommTemplate[] }) {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState(templates[0]?.id ?? "");
  const [subject, setSubject] = useState(templates[0]?.subject ?? "");
  const [body, setBody] = useState(templates[0]?.body_template ?? "");
  const [values, setValues] = useState<Record<string, string>>(defaultPreviewValues);
  const [newForm, setNewForm] = useState({
    name: "",
    channel: "email" as CommChannel,
    event_trigger: "",
    subject: "",
    body_template: "",
    variables: "",
  });
  const [sendDialogOpen, setSendDialogOpen] = useState(false);
  const [sendTo, setSendTo] = useState("");
  const [sendVars, setSendVars] = useState<Record<string, string>>({});

  const selected = templates.find((template) => template.id === selectedId) ?? templates[0];
  const selectedTemplateVars = selected
    ? Array.from(new Set(selected.variables.map(variableKey).filter(Boolean)))
    : [];

  const createTemplate = useMutation({
    mutationFn: (payload: Partial<CommTemplate>) => opsApi.createCommTemplate(payload),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: registriesQueryKey });
      setNewForm({ name: "", channel: "email", event_trigger: "", subject: "", body_template: "", variables: "" });
      setSelectedId(created.id);
      setSubject(created.subject);
      setBody(created.body_template);
      setValues(defaultPreviewValues);
      notify.success(`Template ${created.name} criado.`);
    },
    onError: (error: unknown) => notify.error(error, "Não foi possível criar o template."),
  });

  const sendEmail = useMutation({
    mutationFn: () => {
      if (!selected) return Promise.reject(new UserError("Escolha um template antes de enviar."));
      const varsObject = Object.fromEntries(selectedTemplateVars.map((key) => [key, sendVars[key] ?? ""]));
      return opsApi.sendCommTemplate(selected.id, sendTo.trim(), varsObject);
    },
    onSuccess: () => {
      notify.success(`E-mail de teste enviado para ${sendTo.trim()}.`);
      setSendDialogOpen(false);
      setSendTo("");
      setSendVars({});
    },
    onError: (error: unknown) => notify.error(error, "Não foi possível enviar o e-mail de teste."),
  });

  const submitNewTemplate = (event: FormEvent) => {
    event.preventDefault();
    if (!newForm.name.trim()) return;
    createTemplate.mutate({
      name: newForm.name.trim(),
      channel: newForm.channel,
      event_trigger: newForm.event_trigger.trim(),
      subject: newForm.subject.trim(),
      body_template: newForm.body_template,
      variables: newForm.variables.split(",").map((item) => item.trim()).filter(Boolean),
    });
  };

  const selectTemplate = (template: CommTemplate) => {
    setSelectedId(template.id);
    setSubject(template.subject);
    setBody(template.body_template);
    setValues(defaultPreviewValues);
  };

  const openSendDialog = () => {
    const initialVars: Record<string, string> = {};
    for (const key of selectedTemplateVars) {
      initialVars[key] = "";
    }
    setSendVars(initialVars);
    setSendTo("");
    setSendDialogOpen(true);
  };

  const submitSendEmail = (event: FormEvent) => {
    event.preventDefault();
    if (!selected || !sendTo.trim()) return;
    sendEmail.mutate();
  };

  const variables = selected
    ? Array.from(new Set([...selected.variables.map(variableKey), ...templateTokens.map((item) => item.key)]))
    : [];
  const renderedSubject = renderTemplate(subject, values);
  const renderedBody = renderTemplate(body, values);

  return <div className="space-y-6">
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Plus className="size-5" aria-hidden="true" />Novo template</CardTitle>
        <CardDescription>Cadastre um modelo de e-mail, SMS ou notificação no celular para o sistema enviar.</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={submitNewTemplate}>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <Label htmlFor="new-tpl-name">Nome</Label>
              <Input id="new-tpl-name" className="mt-2" required placeholder="Ex.: Alerta de bloqueio" value={newForm.name} onChange={(event) => setNewForm((current) => ({ ...current, name: event.target.value }))} />
            </div>
            <div>
              <Label htmlFor="new-tpl-channel">Canal</Label>
              <Select value={newForm.channel} onValueChange={(channel) => setNewForm((current) => ({ ...current, channel: channel as CommChannel }))}>
                <SelectTrigger id="new-tpl-channel" className="mt-2 w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(Object.keys(commChannelLabels) as CommChannel[]).map((channel) => (
                    <SelectItem key={channel} value={channel}>{commChannelLabels[channel]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="new-tpl-trigger">Quando enviar</Label>
              <Select value={newForm.event_trigger || "manual"} onValueChange={(trigger) => setNewForm((current) => ({ ...current, event_trigger: trigger === "manual" ? "" : trigger }))}>
                <SelectTrigger id="new-tpl-trigger" className="mt-2 w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="manual">Envio manual</SelectItem>
                  {TRIGGER_OPTIONS.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="new-tpl-subject">Assunto</Label>
              <Input id="new-tpl-subject" className="mt-2" placeholder="Olá {{nome}}" value={newForm.subject} onChange={(event) => setNewForm((current) => ({ ...current, subject: event.target.value }))} />
            </div>
            <div>
              <Label htmlFor="new-tpl-variables">Campos variáveis (separe por vírgula)</Label>
              <Input id="new-tpl-variables" className="mt-2 font-mono" placeholder="nome, placa" value={newForm.variables} onChange={(event) => setNewForm((current) => ({ ...current, variables: event.target.value }))} />
            </div>
          </div>
          <div>
            <Label htmlFor="new-tpl-body">Texto da mensagem</Label>
            <textarea id="new-tpl-body" className={`${textareaClassName} mt-2 font-mono`} placeholder="<p>Ativo {{placa}} atualizado.</p>" value={newForm.body_template} onChange={(event) => setNewForm((current) => ({ ...current, body_template: event.target.value }))} />
          </div>
          <div className="flex justify-end">
            <Button type="submit" disabled={createTemplate.isPending || !newForm.name.trim()}>
              <Plus aria-hidden="true" />
              {createTemplate.isPending ? "Criando…" : "Criar template"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>

    {!selected ? <EmptyState icon={MessageSquareText} title="Nenhum template cadastrado" description="Cadastre o primeiro template no formulário acima. Ele aparece aqui, com a prévia da mensagem." /> : (
      <div className="grid items-start gap-6 xl:grid-cols-[280px_1fr]">
        <div className="space-y-2" role="list" aria-label="Templates">
          {templates.map((template) => <button key={template.id} type="button" role="listitem" onClick={() => selectTemplate(template)} className={`w-full rounded-lg border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ring ${template.id === selected.id ? "border-primary bg-accent" : "bg-card hover:bg-accent/50"}`} aria-pressed={template.id === selected.id}>
            <span className="flex items-center justify-between gap-2"><strong className="text-sm">{template.name}</strong>{template.channel === "email" ? <Mail className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /> : <MessageSquareText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}</span>
            <span className="mt-2 block text-xs text-muted-foreground">{commChannelLabels[template.channel as CommChannel] ?? "Outro canal"} · {triggerLabel(template.event_trigger)}</span>
          </button>)}
        </div>
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <CardTitle className="flex items-center gap-2"><Braces className="size-5" aria-hidden="true" />Editor e variáveis</CardTitle>
                  <CardDescription className="mt-2">O que você mudar aqui vale só para a prévia; o template salvo não muda. Atualizado em {formatDateTime(selected.updated_at)}.</CardDescription>
                </div>
                {selected.channel === "email" ? (
                  <Button type="button" variant="outline" onClick={openSendDialog}>
                    <Send aria-hidden="true" />
                    Enviar e-mail de teste
                  </Button>
                ) : (
                  <p className="text-xs text-muted-foreground" role="note">O envio de teste só existe para templates de e-mail.</p>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div><Label htmlFor="template-subject">Assunto</Label><Input id="template-subject" className="mt-2" value={subject} onChange={(event) => setSubject(event.target.value)} /></div>
              <div><Label htmlFor="template-body">Texto da mensagem</Label><textarea id="template-body" className={`${textareaClassName} mt-2 min-h-36 font-mono`} value={body} onChange={(event) => setBody(event.target.value)} /></div>
              <div><span className="text-sm font-medium">Inserir campo variável</span><div className="mt-2 flex flex-wrap gap-2">{templateTokens.map((item) => <Button key={item.token} type="button" size="sm" variant="outline" onClick={() => setBody((current) => `${current}${current.endsWith(" ") || current.length === 0 ? "" : " "}${item.token}`)}><code>{item.token}</code></Button>)}</div></div>
              <fieldset><legend className="text-sm font-medium">Valores de exemplo da prévia</legend><div className="mt-3 grid gap-3 sm:grid-cols-2">{variables.map((variable) => <div key={variable}><Label htmlFor={`preview-${variable}`} className="font-mono text-xs">{variable}</Label><Input id={`preview-${variable}`} className="mt-1 text-xs" value={values[variable] ?? ""} onChange={(event) => setValues((current) => ({ ...current, [variable]: event.target.value }))} /></div>)}</div></fieldset>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Prévia da mensagem</CardTitle><CardDescription>{commChannelLabels[selected.channel as CommChannel] ?? "Outro canal"} · mostra como a mensagem fica com os valores acima.</CardDescription></CardHeader>
            <CardContent><div className="rounded-lg border bg-muted/30 p-4"><p className="border-b pb-3 text-sm font-semibold">{renderedSubject || "Sem assunto"}</p><p className="whitespace-pre-wrap pt-4 text-sm leading-6">{renderedBody || "O conteúdo aparecerá aqui."}</p></div></CardContent>
          </Card>
        </div>
      </div>
    )}

    <Dialog open={sendDialogOpen} onOpenChange={setSendDialogOpen}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Enviar e-mail de teste</DialogTitle>
          <DialogDescription>Envie o template salvo &ldquo;{selected?.name}&rdquo; para um e-mail, preenchendo os campos variáveis.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={submitSendEmail}>
          <div>
            <Label htmlFor="send-test-to">Destinatário</Label>
            <Input id="send-test-to" className="mt-2" type="email" required placeholder="nome@empresa.com.br" value={sendTo} onChange={(event) => setSendTo(event.target.value)} />
          </div>
          {selectedTemplateVars.length > 0 ? (
            <div className="space-y-3">
              <span className="text-sm font-medium">Campos variáveis do template</span>
              <div className="grid gap-3 sm:grid-cols-2">
                {selectedTemplateVars.map((variable) => (
                  <div key={variable}>
                    <Label htmlFor={`send-var-${variable}`} className="font-mono text-xs">{variable}</Label>
                    <Input id={`send-var-${variable}`} className="mt-1 text-xs" value={sendVars[variable] ?? ""} onChange={(event) => setSendVars((current) => ({ ...current, [variable]: event.target.value }))} />
                  </div>
                ))}
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setSendDialogOpen(false)}>Cancelar</Button>
            <Button type="submit" disabled={sendEmail.isPending || !sendTo.trim()}>
              <Send aria-hidden="true" />
              {sendEmail.isPending ? "Enviando…" : "Enviar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </div>;
}

const publicPortals = [
  { title: "Checklist no pátio", description: "O condutor abre o checklist pelo QR do ativo, sem entrar no sistema.", origin: "QR impresso do ativo, em Ativos.", icon: ClipboardCheck },
  { title: "Link da oficina", description: "A oficina credenciada acompanha e conclui a Ordem de Serviço (O.S.).", origin: "Criado junto com a O.S., em Serviços.", icon: Wrench },
  { title: "Cotação de preço", description: "O fornecedor envia a proposta de cada item, sem cadastro.", origin: "Convite de cotação, em Aquisição de Peças.", icon: Truck },
  { title: "Aprovação de orçamento", description: "O aprovador decide sobre o orçamento da O.S. fora do sistema.", origin: "Criado junto com o orçamento, em Aquisição de Peças.", icon: ShieldCheck },
  { title: "Histórico do ativo", description: "Histórico de O.S. e não conformidades do ativo.", origin: "QR impresso do ativo, em Ativos.", icon: FileClock },
];

function PublicPortalLinks() {
  return <div>
    <div className="mb-5 rounded-lg border bg-muted/20 p-4">
      <h3 className="flex items-center gap-2 font-semibold"><Link2 className="size-5" aria-hidden="true" />Links para quem é de fora da empresa</h3>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">Cada link abre sem senha e dá acesso apenas àquele registro. Não existe link genérico: o endereço nasce junto com a O.S., a cotação, o orçamento ou o ativo. Um endereço inventado não abre nada.</p>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">Para exigir também um código enviado ao celular na aprovação de orçamentos, ligue o código de segurança de orçamentos em Configurações.</p>
    </div>
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{publicPortals.map((portal) => {
      const Icon = portal.icon;
      return <article key={portal.title} className="flex flex-col rounded-lg border bg-card p-4">
        <Icon className="size-6 text-muted-foreground" aria-hidden="true" />
        <h4 className="mt-3 font-semibold">{portal.title}</h4>
        <p className="mt-1 text-sm text-muted-foreground">{portal.description}</p>
        <p className="mt-3 text-xs text-muted-foreground">Onde pegar o link: {portal.origin}</p>
      </article>;
    })}</div>
  </div>;
}

function ImportResultPanel({ result }: { result: ImportResult }) {
  const { job, errors } = result;
  return <div className="space-y-3 rounded-lg border bg-muted/20 p-4">
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <Badge variant={job.status === "completed" ? "secondary" : "destructive"}>{job.status === "completed" ? "Concluído" : "Falhou"}</Badge>
      <span className="font-mono tabular-nums">{plural(job.processed_rows, "linha importada", "linhas importadas")}</span>
      <span aria-hidden="true">·</span>
      <span className="font-mono tabular-nums">{plural(job.error_rows, "com erro", "com erro")}</span>
      <span aria-hidden="true">·</span>
      <span className="text-muted-foreground">{plural(job.total_rows, "linha", "linhas")} no total</span>
    </div>
    {errors.length > 0
      ? <div className="max-h-56 overflow-auto"><Table><TableHeader><TableRow><TableHead className="w-24">Linha</TableHead><TableHead>Erro</TableHead></TableRow></TableHeader><TableBody>{errors.map((rowError) => <TableRow key={rowError.line}><TableCell className="font-mono tabular-nums">{rowError.line}</TableCell><TableCell>{rowError.message}</TableCell></TableRow>)}</TableBody></Table></div>
      : <p className="text-sm text-muted-foreground">Todas as linhas foram importadas sem erros.</p>}
  </div>;
}

function ImportPanel() {
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [entity, setEntity] = useState<ImportEntity>("vehicles");
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);

  const importMutation = useMutation({
    mutationFn: () => {
      if (!file) throw new UserError("Escolha um arquivo .csv ou .xlsx.");
      return opsApi.importRegistry(entity, file);
    },
    onSuccess: (res) => {
      setResult(res);
      if (res.job.error_rows > 0) notify.warning(`${plural(res.job.processed_rows, "linha importada", "linhas importadas")} e ${plural(res.job.error_rows, "linha com erro", "linhas com erro")}. Veja os erros abaixo e importe de novo só as linhas corrigidas.`);
      else notify.success(`${plural(res.job.processed_rows, "linha importada", "linhas importadas")}.`);
      setFile(null);
      if (inputRef.current) inputRef.current.value = "";
      void queryClient.invalidateQueries({ queryKey: registriesQueryKey });
    },
    onError: (error: Error) => notify.error(error, "Não foi possível importar o arquivo."),
  });

  const downloadMutation = useMutation({
    mutationFn: () => downloadFile(opsApi.importTemplateUrl(entity), `modelo_${entity}.xlsx`),
    onError: (error: Error) => notify.error(error, "Não foi possível baixar o modelo."),
  });

  const entityLabel = entity === "vehicles" ? "ativos" : "condutores";

  return <Card>
    <CardHeader><CardTitle className="flex items-center gap-2"><Upload className="size-5" aria-hidden="true" />Importar {entityLabel} em massa</CardTitle><CardDescription>Baixe o modelo, preencha com os seus dados e envie um arquivo .csv ou .xlsx (até 5 MB e 5.000 linhas). A filial é encontrada pelo código ou pelo nome. As linhas com erro são listadas e não impedem as demais de entrar.</CardDescription></CardHeader>
    <CardContent className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-[minmax(0,14rem)_1fr]">
        <div><Label htmlFor="import-entity">O que importar</Label><Select value={entity} onValueChange={(value) => { setEntity(value as ImportEntity); setResult(null); }}><SelectTrigger id="import-entity" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="vehicles">Ativos</SelectItem><SelectItem value="drivers">Condutores</SelectItem></SelectContent></Select></div>
        <div><Label htmlFor="import-file">Arquivo</Label><Input ref={inputRef} id="import-file" className="mt-2" type="file" accept=".csv,.xlsx" onChange={(event) => { setFile(event.target.files?.[0] ?? null); setResult(null); }} /></div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => downloadMutation.mutate()} disabled={downloadMutation.isPending}><FileSpreadsheet aria-hidden="true" />Baixar modelo</Button>
        <Button onClick={() => importMutation.mutate()} disabled={!file || importMutation.isPending}><Upload aria-hidden="true" />{importMutation.isPending ? "Importando…" : "Importar"}</Button>
      </div>
      {result ? <ImportResultPanel result={result} /> : null}
    </CardContent>
  </Card>;
}

export function CadastrosAvancadosPage() {
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const activeTab = tabFromSearch(search.tab);
  const tabInfo = CADASTROS_TAB_INFO[activeTab];
  const setActiveTab = (value: string) => { void navigate({ to: "/modulos/cadastros-avancados", search: (previous) => ({ ...previous, tab: tabFromSearch(value) }), replace: true }); };
  const [driverDialogOpen, setDriverDialogOpen] = useState(false);
  const [fieldDialogOpen, setFieldDialogOpen] = useState(false);
  const query = useQuery({ queryKey: registriesQueryKey, queryFn: () => opsApi.listRegistries() });
  const header = <ModuleHeader slug="cadastros-avancados" title={tabInfo.title} description={tabInfo.description} actions={activeTab === "drivers" ? <Button onClick={() => setDriverDialogOpen(true)}><Plus aria-hidden="true" />Novo condutor</Button> : undefined} />;

  if (query.isPending) return <>{header}<PageSkeleton cards={4} /></>;
  if (query.error) return <>{header}<ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

  const { drivers, custom_fields, comm_templates, uploads } = query.data;
  const processedRows = uploads.reduce((total, upload) => total + upload.processed_rows, 0);

  return <div>
    {header}
    <section aria-label="Resumo dos cadastros" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTile label="Condutores cadastrados" value={drivers.length} intent="neutral" />
      <KpiTile label="Campos customizados" value={custom_fields.length} intent="neutral" />
      <KpiTile label="Templates" value={comm_templates.length} intent="neutral" />
      <KpiTile label="Linhas importadas" value={processedRows} intent={uploads.some((upload) => upload.error_rows > 0) ? "warn" : "ok"} />
    </section>

    <Tabs className="mt-6" value={activeTab satisfies CadastrosTab} onValueChange={setActiveTab}>
      <TabsList className="h-auto w-full justify-start overflow-x-auto">
        <TabsTrigger className="flex-none" value="drivers"><UsersRound aria-hidden="true" />Condutores</TabsTrigger>
        <TabsTrigger className="flex-none" value="fields"><Braces aria-hidden="true" />Campos customizados</TabsTrigger>
        <TabsTrigger className="flex-none" value="templates"><MessageSquareText aria-hidden="true" />Templates</TabsTrigger>
        <TabsTrigger className="flex-none" value="uploads"><Upload aria-hidden="true" />Uploads</TabsTrigger>
        <TabsTrigger className="flex-none" value="links"><Link2 aria-hidden="true" />Links externos</TabsTrigger>
      </TabsList>

      <TabsContent value="drivers" className="mt-4">
        <Card>
          <CardHeader><div className="flex flex-wrap items-start justify-between gap-3"><div><CardTitle className="flex items-center gap-2"><UsersRound className="size-5" aria-hidden="true" />Condutores</CardTitle><CardDescription className="mt-2">Habilitação (CNH), nota de segurança e checklists realizados de cada condutor.</CardDescription></div><Button variant="outline" onClick={() => setDriverDialogOpen(true)}><Plus aria-hidden="true" />Novo condutor</Button></div></CardHeader>
          <CardContent>{drivers.length === 0 ? <EmptyState icon={UsersRound} title="Nenhum condutor cadastrado" description="Cadastre o primeiro condutor para acompanhar a CNH e a nota de segurança." action={<Button onClick={() => setDriverDialogOpen(true)}><Plus aria-hidden="true" />Novo condutor</Button>} /> : <Table><TableHeader><TableRow><TableHead>Nome</TableHead><TableHead>CPF</TableHead><TableHead>CNH</TableHead><TableHead>Categoria</TableHead><TableHead>Validade da CNH</TableHead><TableHead>Nota de segurança</TableHead><TableHead>Checklists realizados</TableHead><TableHead>Situação</TableHead></TableRow></TableHeader><TableBody>{drivers.map((driver) => <TableRow key={driver.id}><TableCell><strong>{driver.name}</strong><span className="block text-xs text-muted-foreground">{driver.unit_name}</span></TableCell><TableCell className="font-mono text-xs">{driver.cpf_masked}</TableCell><TableCell className="font-mono text-xs">{driver.cnh_number}</TableCell><TableCell><Badge variant="outline">{driver.cnh_category}</Badge></TableCell><TableCell><time dateTime={driver.cnh_expires_at}>{formatDate(driver.cnh_expires_at)}</time></TableCell><TableCell><Badge variant={driver.score >= 90 ? "secondary" : driver.score >= 80 ? "outline" : "destructive"}>{driver.score}/100</Badge></TableCell><TableCell className="font-mono tabular-nums">{driver.inspections_count}</TableCell><TableCell><Badge variant={driver.status === "active" ? "secondary" : driver.status === "blocked" ? "destructive" : "outline"}>{driverStatusLabels[driver.status]}</Badge></TableCell></TableRow>)}</TableBody></Table>}</CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="fields" className="mt-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/20 p-4"><div><h3 className="font-semibold">Campos customizados</h3><p className="mt-1 text-sm text-muted-foreground">Campos organizados por onde valem. Alguns são atualizados sozinhos pelas respostas dos checklists.</p></div><Button onClick={() => setFieldDialogOpen(true)}><Plus aria-hidden="true" />Novo campo customizado</Button></div>
        {(Object.keys(entityLabels) as CustomFieldDef["entity"][]).map((entity) => {
          const fields = custom_fields.filter((field) => field.entity === entity);
          const groups = Array.from(new Set(fields.map((field) => field.group_name)));
          return <Card key={entity}>
            <CardHeader><div className="flex flex-wrap items-center justify-between gap-3"><div><CardTitle>{entityLabels[entity]}</CardTitle><CardDescription className="mt-2">{plural(fields.length, "campo", "campos")}</CardDescription></div><div className="flex flex-wrap gap-2">{groups.map((group) => <Badge key={group} variant="secondary">{group}</Badge>)}</div></div></CardHeader>
            <CardContent>{fields.length === 0 ? <EmptyState title={`Nenhum campo para ${entityLabels[entity].toLowerCase()}`} description="Crie um campo customizado e escolha esta opção em “Vale para”." action={<Button variant="outline" onClick={() => setFieldDialogOpen(true)}>Criar campo</Button>} /> : <Table><TableHeader><TableRow><TableHead>Campo</TableHead><TableHead>Grupo</TableHead><TableHead>Tipo</TableHead><TableHead>Obrigatório</TableHead><TableHead>Opções</TableHead><TableHead>Atualização automática</TableHead></TableRow></TableHeader><TableBody>{fields.map((field) => <TableRow key={field.id}><TableCell><strong>{field.label}</strong><code className="mt-1 block text-xs text-muted-foreground">{field.code}</code></TableCell><TableCell>{field.group_name}</TableCell><TableCell><Badge variant="outline">{FIELD_TYPE_LABELS[field.field_type] ?? "Outro"}</Badge></TableCell><TableCell>{field.required ? <Badge variant="secondary">Sim</Badge> : "Não"}</TableCell><TableCell>{field.options.length > 0 ? <div className="flex max-w-56 flex-wrap gap-1">{field.options.map((option) => <Badge key={option} variant="outline">{option}</Badge>)}</div> : "--"}</TableCell><TableCell>{field.auto_updated_by_question ? <div><Badge variant="secondary"><CheckCircle2 aria-hidden="true" />Atualizado pelo checklist</Badge><span className="mt-1 block text-xs text-muted-foreground">Questão: {field.auto_updated_by_question}</span></div> : <span className="text-muted-foreground">Manual</span>}</TableCell></TableRow>)}</TableBody></Table>}</CardContent>
          </Card>;
        })}
      </TabsContent>

      <TabsContent value="templates" className="mt-4"><TemplateStudio templates={comm_templates} /></TabsContent>

      <TabsContent value="uploads" className="mt-4 space-y-4">
        <ImportPanel />
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><FileSpreadsheet className="size-5" aria-hidden="true" />Histórico das importações</CardTitle><CardDescription>Cada arquivo enviado, com as linhas importadas e os erros.</CardDescription></CardHeader>
          <CardContent>{uploads.length === 0 ? <EmptyState icon={Upload} title="Nenhuma importação feita" description="Use a área acima para importar o primeiro arquivo. O histórico aparece aqui." /> : <Table><TableHeader><TableRow><TableHead>Arquivo</TableHead><TableHead>Tipo</TableHead><TableHead>Andamento</TableHead><TableHead>Total de linhas</TableHead><TableHead>Erros</TableHead><TableHead>Situação</TableHead><TableHead>Importado em</TableHead></TableRow></TableHeader><TableBody>{uploads.map((upload) => {
            const progress = upload.total_rows > 0 ? (upload.processed_rows / upload.total_rows) * 100 : 0;
            return <TableRow key={upload.id}><TableCell><strong className="block max-w-72 truncate" title={upload.filename}>{upload.filename}</strong></TableCell><TableCell><Badge variant="outline">{IMPORT_ENTITY_LABELS[upload.entity] ?? "Outro"}</Badge></TableCell><TableCell><div className="min-w-36"><span className="font-mono text-xs tabular-nums">{upload.processed_rows}/{upload.total_rows}</span><Progress className="mt-2" value={progress} aria-label={`${upload.processed_rows} de ${upload.total_rows} linhas processadas`} /></div></TableCell><TableCell className="font-mono tabular-nums">{upload.total_rows}</TableCell><TableCell><Badge variant={upload.error_rows > 0 ? "destructive" : "secondary"}>{upload.error_rows}</Badge></TableCell><TableCell><Badge variant={upload.status === "completed" ? "secondary" : upload.status === "failed" ? "destructive" : "outline"}>{upload.status === "completed" ? "Concluído" : upload.status === "failed" ? "Falhou" : "Processando"}</Badge></TableCell><TableCell><time dateTime={upload.created_at}>{formatDateTime(upload.created_at)}</time></TableCell></TableRow>;
          })}</TableBody></Table>}</CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="links" className="mt-4"><PublicPortalLinks /></TabsContent>
    </Tabs>
    {driverDialogOpen ? <DriverDialog onClose={() => setDriverDialogOpen(false)} /> : null}
    {fieldDialogOpen ? <CustomFieldDialog onClose={() => setFieldDialogOpen(false)} /> : null}
  </div>;
}
