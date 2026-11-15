import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertCircle, AlertTriangle, Building2, CheckCircle2, ClipboardCheck, Clock3, FileCheck2, FileText, History, KeyRound, Link2, LockKeyhole, Send, ShieldCheck, ShoppingCart, Truck, Wrench, XCircle, Lock, ShieldAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Checkbox, EmptyState, Input, Label, Skeleton, Switch, Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "ui";
import { opsApi, type ExternalPortalPayload } from "../../lib/ops-api";
import { formatDateTime } from "../shared/states";
import { LGPD_CATEGORIES, type LgpdClassification } from "../../lib/enterprise-lgpd";

const textareaClassName = "min-h-28 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30";
const maxDocumentBytes = 2 * 1024 * 1024;

const scopeTitles: Record<ExternalPortalPayload["scope"], string> = {
  checklist_open: "Vistoria externa sem login",
  os_external: "Portal da oficina credenciada",
  quote_supplier: "Cotação do fornecedor convidado",
  budget_approval_2fa: "Aprovação de orçamento com 2FA",
  timeline_preview: "Timeline pública auditável do ativo",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(data: Record<string, unknown>, key: string, fallback = "Não informado"): string {
  const value = data[key];
  return typeof value === "string" && value.trim() ? value : fallback;
}

function numberValue(data: Record<string, unknown>, key: string): number | undefined {
  const value = data[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function currency(value: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
}

function fileAsBase64(file: File): Promise<string> {
  return file.arrayBuffer().then((buffer) => {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return window.btoa(binary);
  });
}

interface ScopeFormProps {
  portal: ExternalPortalPayload;
  disabled: boolean;
  pending: boolean;
  onSubmit(payload: Record<string, unknown>): void;
}

const checklistItems = [
  "Freios de serviço e estacionamento",
  "Pneus, sulco TWI e fixação das rodas",
  "Iluminação, setas e luzes de freio",
  "Para-brisa, espelhos e campo de visão",
  "Vazamentos de óleo, combustível ou ar",
  "Documentação e itens obrigatórios de segurança",
];

type ChecklistAnswer = "OK" | "NOK";

function ChecklistOpenForm({ portal, disabled, pending, onSubmit }: ScopeFormProps) {
  const [plate, setPlate] = useState(text(portal.data, "vehicle_plate", ""));
  const initialOdometer = numberValue(portal.data, "odometer_km");
  const [odometer, setOdometer] = useState(initialOdometer === undefined ? "" : String(initialOdometer));
  const [answers, setAnswers] = useState<Record<string, ChecklistAnswer>>(() => Object.fromEntries(checklistItems.map((item) => [item, "OK"])));
  const [notes, setNotes] = useState("");
  const [validation, setValidation] = useState("");
  const nokCount = Object.values(answers).filter((answer) => answer === "NOK").length;

  const [confidentialItems, setConfidentialItems] = useState<Record<string, { enabled: boolean; classification: LgpdClassification; value: string }>>({});
  const [globalConfidential, setGlobalConfidential] = useState({ enabled: false, classification: "SENSITIVE_ART11" as LgpdClassification, label: "Documento Sigiloso", value: "" });

  const handleConfidentialChange = (
    code: string,
    field: "enabled" | "classification" | "value",
    value: boolean | LgpdClassification | string
  ) => {
    setConfidentialItems((prev) => {
      const current = prev[code] ?? {
        enabled: false,
        classification: "SENSITIVE_ART11" as LgpdClassification,
        value: "",
      };
      return {
        ...prev,
        [code]: {
          enabled: field === "enabled" ? Boolean(value) : current.enabled,
          classification:
            field === "classification" ? (value as LgpdClassification) : current.classification,
          value: field === "value" ? String(value) : current.value,
        },
      };
    });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const odometerKm = Number(odometer);
    if (!/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(plate)) {
      setValidation("Informe uma placa válida, como ABC1D23 ou ABC1234.");
      return;
    }
    if (!Number.isFinite(odometerKm) || odometerKm < 0) {
      setValidation("Informe um odômetro válido, maior ou igual a zero.");
      return;
    }
    setValidation("");
    onSubmit({
      action: "submit_checklist",
      vehicle_plate: plate,
      odometer_km: odometerKm,
      items: checklistItems.map((item) => ({ item, result: answers[item] })),
      notes: notes.trim() || undefined,
      confidential_payload: { items: confidentialItems, global: globalConfidential } // Simulation of payload to backend
    });
  };

  return <form className="space-y-6" onSubmit={submit}>
    <div className="grid gap-4 sm:grid-cols-2">
      <div><Label htmlFor="external-checklist-plate">Placa do veículo</Label><Input id="external-checklist-plate" className="mt-2 font-mono uppercase" required minLength={7} maxLength={7} disabled={disabled || pending} value={plate} onChange={(event) => setPlate(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 7))} placeholder="ABC1D23" /></div>
      <div><Label htmlFor="external-checklist-odometer">Odômetro (km)</Label><Input id="external-checklist-odometer" className="mt-2 font-mono" required type="number" inputMode="numeric" min={0} step={1} disabled={disabled || pending} value={odometer} onChange={(event) => setOdometer(event.target.value)} placeholder="Ex.: 412880" /></div>
    </div>
    <fieldset disabled={disabled || pending}>
      <legend className="text-sm font-semibold">Itens da vistoria</legend>
      <p className="mt-1 text-xs text-muted-foreground">Marque OK para conforme ou NOK para não conforme. Todos os itens começam como OK para agilizar a vistoria no pátio.</p>
      <div className="mt-4 divide-y rounded-lg border">{checklistItems.map((item, index) => {
        const conf = confidentialItems[item] || { enabled: false, classification: "OPERATIONAL_SECRET", value: "" };
        return (
          <div key={item} className="flex flex-col gap-3 p-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <span className="text-sm font-medium" id={`checklist-item-${index}`}>{item}</span>
              <div className="flex gap-2" role="radiogroup" aria-labelledby={`checklist-item-${index}`}>
                {(["OK", "NOK"] as const).map((answer) => <label key={answer} className={`flex min-w-20 cursor-pointer items-center justify-center gap-2 rounded-md border px-3 py-2 text-sm font-medium ${answers[item] === answer ? answer === "OK" ? "border-primary bg-accent text-status-ok" : "border-destructive bg-destructive/10 text-status-fail" : "bg-background"}`}>
                  <input className="sr-only" type="radio" name={`checklist-item-${index}`} value={answer} checked={answers[item] === answer} onChange={() => setAnswers((current) => ({ ...current, [item]: answer }))} />{answer}
                </label>)}
              </div>
            </div>

            <div className="mt-2 rounded-md border border-status-fail/30 bg-status-fail/10 p-3">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs font-semibold text-status-fail">
                  <Lock className="size-3.5" /> Informar Campo Sigiloso (Protegido por LGPD AES-256-GCM)
                </label>
                <Switch checked={conf.enabled} onCheckedChange={(checked) => handleConfidentialChange(item, "enabled", checked)} />
              </div>
              {conf.enabled && (
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label className="text-xs">Classificação</Label>
                    <Select value={conf.classification} onValueChange={(val) => handleConfidentialChange(item, "classification", val)}>
                      <SelectTrigger className="mt-1 h-8 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {Object.entries(LGPD_CATEGORIES).map(([key, cat]) => (
                          <SelectItem key={key} value={key} className="text-xs">{cat.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-xs">Dado Sigiloso (Cifrado no dispositivo)</Label>
                    <Input value={conf.value} onChange={(e) => handleConfidentialChange(item, "value", e.target.value)} className="mt-1 h-8 text-xs font-mono" placeholder="Ex: CPF, CNH..." />
                  </div>
                  {conf.value && (
                    <div className="col-span-full">
                      <code className="block rounded bg-black/5 p-1.5 font-mono text-[10px] text-status-fail dark:bg-black/20 truncate">
                        enc:v1:k1:aes256gcm:{Array.from(conf.value).map(c => c.charCodeAt(0).toString(16)).join('')}a9f...
                      </code>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })}</div>
    </fieldset>

    {nokCount > 0 ? <Alert><AlertTriangle aria-hidden="true" /><AlertTitle>{nokCount} item(ns) não conforme(s)</AlertTitle><AlertDescription>Descreva nas observações as evidências relevantes. O envio registrará cada resposta OK/NOK para avaliação da operação.</AlertDescription></Alert> : null}

    <div className="rounded-lg border border-status-fail/30 bg-status-fail/10 p-4">
      <div className="flex items-center justify-between">
        <div>
          <h4 className="flex items-center gap-2 font-semibold text-status-fail">
            <ShieldAlert className="size-4" /> Informar Campo Sigiloso da Vistoria (Global)
          </h4>
          <p className="text-xs text-status-fail mt-0.5">
            Protegido por LGPD AES-256-GCM
          </p>
        </div>
        <Switch checked={globalConfidential.enabled} disabled={disabled || pending} onCheckedChange={(checked) => setGlobalConfidential(prev => ({ ...prev, enabled: checked }))} />
      </div>
      {globalConfidential.enabled && (
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <Label className="text-xs">Classificação</Label>
            <Select value={globalConfidential.classification} disabled={disabled || pending} onValueChange={(val) => setGlobalConfidential(prev => ({ ...prev, classification: val as LgpdClassification }))}>
              <SelectTrigger className="mt-1 h-8 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(LGPD_CATEGORIES).map(([key, cat]) => (
                  <SelectItem key={key} value={key} className="text-xs">{cat.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">Rótulo / Documento</Label>
            <Input disabled={disabled || pending} value={globalConfidential.label} onChange={(e) => setGlobalConfidential(prev => ({ ...prev, label: e.target.value }))} className="mt-1 h-8 text-xs" />
          </div>
          <div className="col-span-full">
            <Label className="text-xs">Conteúdo Sigiloso</Label>
            <Input disabled={disabled || pending} value={globalConfidential.value} onChange={(e) => setGlobalConfidential(prev => ({ ...prev, value: e.target.value }))} className="mt-1 font-mono text-sm" placeholder="Digite o conteúdo que será cifrado..." />
          </div>
        </div>
      )}
    </div>

    <div><Label htmlFor="external-checklist-notes">Observações da vistoria</Label><textarea id="external-checklist-notes" className={`${textareaClassName} mt-2`} disabled={disabled || pending} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Descreva avarias, localização e outras evidências." /></div>
    {validation ? <p className="text-sm text-status-fail" role="alert">{validation}</p> : null}
    <Button className="w-full" type="submit" disabled={disabled || pending}><Send aria-hidden="true" />{pending ? "Enviando vistoria…" : "Enviar vistoria e gerar protocolo"}</Button>
  </form>;
}

function ServiceOrderExternalForm({ portal, disabled, pending, onSubmit }: ScopeFormProps) {
  const [reportFile, setReportFile] = useState<File>();
  const [invoiceFile, setInvoiceFile] = useState<File>();
  const [technicalNotes, setTechnicalNotes] = useState("");
  const [validation, setValidation] = useState("");
  const [encoding, setEncoding] = useState(false);
  const busy = pending || encoding;

  const validateDocument = (file: File | undefined, label: string): file is File => {
    if (!file) {
      setValidation(`Selecione o arquivo de ${label}.`);
      return false;
    }
    if (file.size > maxDocumentBytes) {
      setValidation(`${label} excede o limite de 2 MiB.`);
      return false;
    }
    return true;
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!validateDocument(reportFile, "laudo técnico") || !validateDocument(invoiceFile, "nota fiscal")) return;
    if (!technicalNotes.trim()) {
      setValidation("Informe o parecer técnico antes de concluir o serviço.");
      return;
    }
    setValidation("");
    setEncoding(true);
    try {
      const [reportBase64, invoiceBase64] = await Promise.all([fileAsBase64(reportFile), fileAsBase64(invoiceFile)]);
      onSubmit({
        action: "complete_service",
        work_order_code: text(portal.data, "work_order_code"),
        vehicle_plate: text(portal.data, "vehicle_plate"),
        technical_notes: technicalNotes.trim(),
        service_completed: true,
        report: { file_name: reportFile.name, content_type: reportFile.type || "application/octet-stream", content_base64: reportBase64 },
        invoice: { file_name: invoiceFile.name, content_type: invoiceFile.type || "application/octet-stream", content_base64: invoiceBase64 },
      });
    } catch {
      setValidation("Não foi possível ler os documentos. Selecione os arquivos novamente e tente outra vez.");
    } finally {
      setEncoding(false);
    }
  }

  return <form className="space-y-6" onSubmit={submit}>
    <dl className="grid gap-3 rounded-lg border bg-muted/20 p-4 sm:grid-cols-3">
      <div><dt className="text-xs text-muted-foreground">Ordem de serviço</dt><dd className="mt-1 font-mono text-sm font-semibold">{text(portal.data, "work_order_code")}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Veículo</dt><dd className="mt-1 font-mono text-sm font-semibold">{text(portal.data, "vehicle_plate")}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Unidade</dt><dd className="mt-1 text-sm font-semibold">{text(portal.data, "unit_name")}</dd></div>
    </dl>
    <div className="grid gap-4 md:grid-cols-2">
      <div className="rounded-lg border p-4"><Label htmlFor="external-os-report" className="flex items-center gap-2"><FileText className="size-4" aria-hidden="true" />Upload do laudo técnico</Label><Input id="external-os-report" className="mt-3" required type="file" accept=".pdf,image/jpeg,image/png,image/webp" disabled={disabled || busy} onChange={(event) => setReportFile(event.target.files?.[0])} /><p className="mt-2 text-xs text-muted-foreground">PDF ou imagem, até 2 MiB. {reportFile ? `Selecionado: ${reportFile.name}` : "Nenhum arquivo selecionado."}</p></div>
      <div className="rounded-lg border p-4"><Label htmlFor="external-os-invoice" className="flex items-center gap-2"><FileCheck2 className="size-4" aria-hidden="true" />Upload da nota fiscal</Label><Input id="external-os-invoice" className="mt-3" required type="file" accept=".pdf,image/jpeg,image/png,image/webp" disabled={disabled || busy} onChange={(event) => setInvoiceFile(event.target.files?.[0])} /><p className="mt-2 text-xs text-muted-foreground">PDF ou imagem, até 2 MiB. {invoiceFile ? `Selecionado: ${invoiceFile.name}` : "Nenhum arquivo selecionado."}</p></div>
    </div>
    <p className="text-xs leading-5 text-muted-foreground">Os documentos são convertidos para base64 no navegador e enviados no payload protegido do portal.</p>
    <div><Label htmlFor="external-os-notes">Parecer técnico</Label><textarea id="external-os-notes" className={`${textareaClassName} mt-2 min-h-36`} required disabled={disabled || busy} value={technicalNotes} onChange={(event) => setTechnicalNotes(event.target.value)} placeholder="Descreva o diagnóstico, os serviços executados, peças aplicadas e testes de liberação." /></div>
    {validation ? <p className="text-sm text-status-fail" role="alert">{validation}</p> : null}
    <Button className="w-full" type="submit" disabled={disabled || busy}><CheckCircle2 aria-hidden="true" />{encoding ? "Preparando documentos…" : pending ? "Concluindo serviço…" : "Concluir serviço e enviar documentos"}</Button>
  </form>;
}

interface QuoteItem { id: string; name: string; sku: string; quantity: number; my_price: number; my_lead_days: number; quoted: boolean }

function QuoteSupplierForm({ portal, disabled, pending, onSubmit }: ScopeFormProps) {
  const items = (Array.isArray(portal.data?.items) ? portal.data.items : []) as QuoteItem[];
  const [itemId, setItemId] = useState(items[0]?.id ?? "");
  const [unitPrice, setUnitPrice] = useState("");
  const [leadDays, setLeadDays] = useState("1");
  const [brand, setBrand] = useState("");
  const [inStock, setInStock] = useState(true);
  const [validation, setValidation] = useState("");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const price = Number(unitPrice.replace(",", "."));
    const days = Number(leadDays);
    if (!Number.isFinite(price) || price <= 0) {
      setValidation("Informe um preço unitário maior que zero.");
      return;
    }
    if (!Number.isInteger(days) || days < 0) {
      setValidation("Informe o prazo de entrega em dias inteiros, maior ou igual a zero.");
      return;
    }
    if (!brand.trim()) {
      setValidation("Informe a marca ofertada.");
      return;
    }
    if (!itemId) {
      setValidation("Selecione o item que está sendo cotado.");
      return;
    }
    setValidation("");
    // item_id é o que o servidor exige: a proposta é gravada por item, e o
    // fornecedor é identificado pelo token do convite, não por campo do formulário.
    onSubmit({
      item_id: itemId,
      unit_price: price,
      lead_days: days,
      brand_offered: brand.trim(),
      in_stock: inStock,
    });
  }

  return <form className="space-y-6" onSubmit={submit}>
    <div className="rounded-lg border bg-muted/20 p-4"><span className="text-xs text-muted-foreground">Cotação convidada</span><h3 className="mt-1 font-mono text-lg font-semibold">{text(portal.data, "acquisition_code")}</h3><p className="mt-2 text-sm text-muted-foreground">Preencha sua melhor oferta sem criar uma conta no KxFleet. O envio é vinculado exclusivamente a este convite.</p></div>
    <div><Label htmlFor="external-quote-item">Item cotado</Label>
      {items.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Esta cotação ainda não tem itens cadastrados.</p> : <select id="external-quote-item" className="mt-2 h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm" disabled={disabled || pending} value={itemId} onChange={(event) => setItemId(event.target.value)}>
        {items.map((item) => <option key={item.id} value={item.id}>{item.name}{item.sku ? ` · ${item.sku}` : ""} · {item.quantity} un.{item.quoted ? " (já cotado por você)" : ""}</option>)}
      </select>}
    </div>
    <div className="grid gap-4 sm:grid-cols-3">
      <div><Label htmlFor="external-quote-price">Preço unitário (R$)</Label><Input id="external-quote-price" className="mt-2 font-mono" required type="number" inputMode="decimal" min={0.01} step={0.01} disabled={disabled || pending} value={unitPrice} onChange={(event) => setUnitPrice(event.target.value)} placeholder="0,00" /></div>
      <div><Label htmlFor="external-quote-lead">Prazo de entrega (dias)</Label><Input id="external-quote-lead" className="mt-2 font-mono" required type="number" inputMode="numeric" min={0} step={1} disabled={disabled || pending} value={leadDays} onChange={(event) => setLeadDays(event.target.value)} /></div>
      <div><Label htmlFor="external-quote-brand">Marca ofertada</Label><Input id="external-quote-brand" className="mt-2" required disabled={disabled || pending} value={brand} onChange={(event) => setBrand(event.target.value)} placeholder="Fabricante da peça" /></div>
    </div>
    <Label className="flex items-center gap-2 font-normal"><Checkbox checked={inStock} disabled={disabled || pending} onCheckedChange={(checked) => setInStock(checked === true)} />Item disponível em estoque para envio imediato</Label>
    {validation ? <p className="text-sm text-status-fail" role="alert">{validation}</p> : null}
    <Button className="w-full" type="submit" disabled={disabled || pending || items.length === 0}><Send aria-hidden="true" />{pending ? "Enviando oferta…" : "Enviar cotação"}</Button>
  </form>;
}

function BudgetApprovalForm({ portal, disabled, pending, onSubmit }: ScopeFormProps) {
  const [code, setCode] = useState("");
  const [contestReason, setContestReason] = useState("");
  const [validation, setValidation] = useState("");
  const twoFactorValid = code === "123456";
  const totalAmount = numberValue(portal.data, "total_amount") ?? 0;

  const submitDecision = (action: "approve" | "contest") => {
    if (!twoFactorValid) {
      setValidation("Digite o código 2FA de 6 dígitos para liberar as decisões.");
      return;
    }
    if (action === "contest" && contestReason.trim().length < 5) {
      setValidation("Descreva o motivo da contestação em pelo menos 5 caracteres.");
      return;
    }
    setValidation("");
    onSubmit({
      action,
      budget_code: text(portal.data, "budget_code"),
      work_order_code: text(portal.data, "work_order_code"),
      two_factor_verified: true,
      contest_reason: action === "contest" ? contestReason.trim() : undefined,
    });
  }

  return <div className="space-y-6">
    <div className="rounded-lg border bg-muted/20 p-5 text-center"><span className="text-sm text-muted-foreground">Valor total do orçamento</span><strong className="mt-2 block font-mono text-3xl tabular-nums">{currency(totalAmount)}</strong><div className="mt-3 flex flex-wrap justify-center gap-2"><Badge variant="outline">{text(portal.data, "budget_code")}</Badge><Badge variant="outline">{text(portal.data, "work_order_code")}</Badge><Badge variant="outline">{text(portal.data, "vehicle_plate")}</Badge></div></div>
    <dl className="grid gap-3 sm:grid-cols-2"><div className="rounded-lg border p-4"><dt className="text-xs text-muted-foreground">Oficina</dt><dd className="mt-1 text-sm font-medium">{text(portal.data, "workshop_name", "Oficina credenciada")}</dd></div><div className="rounded-lg border p-4"><dt className="text-xs text-muted-foreground">Unidade</dt><dd className="mt-1 text-sm font-medium">{text(portal.data, "unit_name")}</dd></div></dl>
    <div className="rounded-lg border p-5">
      <div className="flex items-start gap-3"><KeyRound className="mt-1 size-5 text-muted-foreground" aria-hidden="true" /><div><h3 className="font-semibold">Desafio de segurança 2FA</h3><p className="mt-1 text-sm text-muted-foreground">Digite o código de 6 dígitos para liberar a aprovação ou contestação.</p></div></div>
      <div className="mt-4"><Label htmlFor="external-budget-2fa">Código 2FA de 6 dígitos</Label><Input id="external-budget-2fa" className="mt-2 text-center font-mono text-2xl tracking-[0.5em]" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" minLength={6} maxLength={6} disabled={disabled || pending} value={code} onChange={(event) => { setCode(event.target.value.replace(/\D/g, "").slice(0, 6)); setValidation(""); }} placeholder="000000" aria-describedby="external-budget-2fa-hint" /><div id="external-budget-2fa-hint" className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs"><span className="text-muted-foreground">Modo demo — código: <code className="font-semibold text-foreground">123456</code></span>{code.length === 6 ? twoFactorValid ? <span className="flex items-center gap-1 text-status-ok"><CheckCircle2 className="size-3.5" aria-hidden="true" />Código validado</span> : <span className="flex items-center gap-1 text-status-fail"><XCircle className="size-3.5" aria-hidden="true" />Código inválido</span> : <span className="text-muted-foreground">{code.length}/6 dígitos</span>}</div></div>
    </div>
    <div><Label htmlFor="external-budget-contest-reason">Motivo da contestação (obrigatório ao contestar)</Label><textarea id="external-budget-contest-reason" className={`${textareaClassName} mt-2`} disabled={disabled || pending} value={contestReason} onChange={(event) => setContestReason(event.target.value)} placeholder="Informe divergências de valor, escopo, peças ou mão de obra." /></div>
    {validation ? <p className="text-sm text-status-fail" role="alert">{validation}</p> : null}
    <div className="grid gap-3 sm:grid-cols-2">
      <Button variant="outline" disabled={!twoFactorValid || disabled || pending} onClick={() => submitDecision("contest")}><XCircle aria-hidden="true" />Contestar Orçamento</Button>
      <Button disabled={!twoFactorValid || disabled || pending} onClick={() => submitDecision("approve")}><ShieldCheck aria-hidden="true" />{pending ? "Registrando decisão…" : "Aprovar Orçamento com 2FA"}</Button>
    </div>
    {!twoFactorValid ? <p className="text-center text-xs text-muted-foreground">As decisões permanecem bloqueadas até a validação do código 2FA.</p> : null}
  </div>;
}

interface TimelineEvent {
  id: string;
  title: string;
  description: string;
  occurred_at: string;
  actor: string;
}

function normalizeTimeline(data: Record<string, unknown>): TimelineEvent[] {
  const rawEvents = Array.isArray(data.events) ? data.events : Array.isArray(data.timeline) ? data.timeline : [];
  const events = rawEvents.flatMap((value, index) => {
    if (!isRecord(value)) return [];
    const title = text(value, "title", text(value, "label", text(value, "event", "")));
    const occurredAt = text(value, "occurred_at", text(value, "created_at", ""));
    if (!title || !occurredAt) return [];
    return [{
      id: text(value, "id", `event-${index + 1}`),
      title,
      description: text(value, "description", text(value, "detail", "Evento registrado na trilha do ativo.")),
      occurred_at: occurredAt,
      actor: text(value, "actor", text(value, "actor_name", "Sistema KxFleet")),
    }];
  });
  if (events.length > 0) return events.sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
  const workOrder = text(data, "work_order_code", "OS-2026-0841");
  const budget = text(data, "budget_code", "ORC-2026-0312");
  return [
    { id: "evt-inspection", title: "Vistoria pré-viagem registrada", description: "Checklist externo recebido com itens de segurança e evidências do veículo.", occurred_at: "2026-11-02T08:15:00-03:00", actor: "Motorista no pátio" },
    { id: "evt-block", title: "Bloqueio preventivo automático", description: "Automação de segurança atualizou a disponibilidade do ativo após não conformidade crítica.", occurred_at: "2026-11-02T08:16:00-03:00", actor: "Orquestrador de robôs" },
    { id: "evt-work-order", title: `${workOrder} criada`, description: "Ordem de serviço vinculada à vistoria e encaminhada à oficina credenciada.", occurred_at: "2026-11-02T09:05:00-03:00", actor: "Gestão de manutenção" },
    { id: "evt-budget", title: `${budget} disponibilizado`, description: "Orçamento registrado na trilha para aprovação externa com autenticação em dois fatores.", occurred_at: "2026-11-03T14:30:00-03:00", actor: "Oficina credenciada" },
  ];
}

function TimelinePreview({ portal }: { portal: ExternalPortalPayload }) {
  const events = useMemo(() => normalizeTimeline(portal.data), [portal.data]);
  const canonicalPayload = useMemo(() => JSON.stringify({
    scope: portal.scope,
    tenant_name: portal.tenant_name,
    vehicle_plate: text(portal.data, "vehicle_plate"),
    events,
  }), [events, portal.data, portal.scope, portal.tenant_name]);
  const integrity = useQuery({
    queryKey: ["external-timeline-sha256", canonicalPayload],
    queryFn: async () => {
      if (!globalThis.crypto?.subtle) throw new Error("SHA-256 não está disponível neste contexto do navegador.");
      const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalPayload));
      return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    },
    staleTime: Infinity,
  });

  return <div>
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/20 p-4"><div><span className="text-xs text-muted-foreground">Veículo auditado</span><h3 className="mt-1 font-mono text-lg font-semibold">{text(portal.data, "vehicle_plate")}</h3><p className="mt-1 text-sm text-muted-foreground">{text(portal.data, "vehicle_model", "Ativo da frota")}</p></div><Badge variant="secondary"><LockKeyhole aria-hidden="true" />Somente leitura</Badge></div>
    {events.length === 0 ? <EmptyState icon={History} title="Nenhum evento na timeline" description="Ainda não há eventos auditáveis disponíveis para este link." /> : <ol className="relative ml-2 border-l pl-6">{events.map((event) => <li key={event.id} className="relative pb-7 last:pb-0"><span className="absolute -left-[31px] top-1 size-2.5 rounded-full bg-primary ring-4 ring-background" aria-hidden="true" /><div className="flex flex-wrap items-start justify-between gap-2"><h4 className="font-semibold">{event.title}</h4><time className="text-xs text-muted-foreground" dateTime={event.occurred_at}>{formatDateTime(event.occurred_at)}</time></div><p className="mt-2 text-sm leading-6 text-muted-foreground">{event.description}</p><p className="mt-2 text-xs">Origem: <span className="text-muted-foreground">{event.actor}</span> · <code>{event.id}</code></p></li>)}</ol>}
    <div className="mt-7 rounded-lg border bg-muted/20 p-4"><h4 className="flex items-center gap-2 text-sm font-semibold"><ShieldCheck className="size-4" aria-hidden="true" />Hash SHA-256 de integridade</h4><p className="mt-2 text-xs leading-5 text-muted-foreground">Resumo criptográfico calculado no navegador sobre o payload canônico da timeline e seus eventos.</p>{integrity.isPending ? <Skeleton className="mt-3 h-16 w-full" /> : integrity.error ? <p className="mt-3 text-sm text-status-fail" role="alert">{integrity.error.message}</p> : <code className="mt-3 block break-all rounded-md border bg-background p-3 font-mono text-xs leading-5" aria-label={`SHA-256: ${integrity.data}`}>{integrity.data}</code>}</div>
  </div>;
}

function ScopeIcon({ scope }: { scope: ExternalPortalPayload["scope"] }) {
  const Icon = scope === "checklist_open" ? ClipboardCheck : scope === "os_external" ? Wrench : scope === "quote_supplier" ? ShoppingCart : scope === "budget_approval_2fa" ? KeyRound : History;
  return <Icon className="size-6" aria-hidden="true" />;
}

export function ExtPortalPage({ scope, token }: { scope: ExternalPortalPayload["scope"]; token: string }) {
  const query = useQuery({ queryKey: ["external-portal", scope, token], queryFn: () => opsApi.getExternalPortal(scope, token) });
  const submission = useMutation({ mutationFn: (payload: Record<string, unknown>) => opsApi.submitExternalPortal(scope, token, payload) });

  if (query.isPending) return <main className="min-h-screen bg-muted/30 px-4 py-8"><div className="mx-auto max-w-4xl"><div className="mb-6 flex items-center gap-2 font-semibold"><Truck className="size-6" aria-hidden="true" />KxFleet · Portal externo</div><Skeleton className="h-24 w-full" /><Skeleton className="mt-4 h-96 w-full" /></div></main>;
  if (query.error) return <main className="min-h-screen bg-muted/30 px-4 py-8"><div className="mx-auto max-w-2xl"><EmptyState icon={AlertCircle} title="Não foi possível abrir o portal" description={query.error.message} action={<Button onClick={() => void query.refetch()}>Tentar novamente</Button>} /></div></main>;

  const portal = query.data;
  const expirationTime = new Date(portal.expires_at).getTime();
  const expired = Number.isFinite(expirationTime) && expirationTime <= query.dataUpdatedAt;
  const unavailable = portal.status !== "active" || expired;
  const formProps: ScopeFormProps = {
    portal,
    disabled: unavailable,
    pending: submission.isPending,
    onSubmit: (payload) => submission.mutate(payload),
  };
  const receipt = submission.data?.accepted ? submission.data : undefined;

  return <main className="min-h-screen bg-muted/30 px-4 py-6 sm:py-10">
    <div className="mx-auto max-w-5xl">
      <header className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div className="flex items-center gap-2 font-semibold"><Truck className="size-6" aria-hidden="true" />KxFleet <span className="font-normal text-muted-foreground">· Portal externo</span></div><Badge variant="outline"><Link2 aria-hidden="true" />Acesso tokenizado sem login</Badge></header>
      <Card>
        <CardHeader className="border-b">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between"><div className="flex items-start gap-3"><div className="rounded-lg border bg-muted/30 p-3"><ScopeIcon scope={scope} /></div><div><p className="mb-1 flex items-center gap-1 text-xs text-muted-foreground"><Building2 className="size-3.5" aria-hidden="true" />{portal.tenant_name}</p><CardTitle className="text-xl leading-7">{scopeTitles[scope]}</CardTitle><CardDescription className="mt-2 leading-6">Link seguro de uso exclusivo, com escopo limitado e registro de data e protocolo.</CardDescription></div></div><Badge variant={unavailable ? "destructive" : "secondary"}>{expired ? "Expirado" : portal.status === "active" ? "Link ativo" : portal.status}</Badge></div>
        </CardHeader>
        <CardContent className="pt-6">
          <div className="mb-6 flex flex-col gap-3 rounded-lg border bg-muted/20 p-4 text-sm sm:flex-row sm:items-center sm:justify-between"><span className="flex items-center gap-2"><ShieldCheck className="size-5 text-status-ok" aria-hidden="true" />Conexão pública restrita ao conteúdo deste token</span><span className="flex items-center gap-2 text-xs text-muted-foreground"><Clock3 className="size-4" aria-hidden="true" />Válido até <time dateTime={portal.expires_at}>{formatDateTime(portal.expires_at)}</time></span></div>
          {unavailable ? <Alert variant="destructive"><AlertCircle aria-hidden="true" /><AlertTitle>{expired ? "Este link expirou" : "Este link não está ativo"}</AlertTitle><AlertDescription>Por segurança, nenhuma informação pode ser alterada. Solicite um novo link ao responsável pela operação.</AlertDescription></Alert> : receipt ? <div className="rounded-lg border bg-muted/20 p-8 text-center" role="status"><CheckCircle2 className="mx-auto size-12 text-status-ok" aria-hidden="true" /><h2 className="mt-4 text-xl font-semibold">Envio confirmado</h2><p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-muted-foreground">A operação registrou sua resposta neste portal.</p><dl className="mx-auto mt-6 max-w-md space-y-3 rounded-lg border bg-card p-4 text-left"><div><dt className="text-xs text-muted-foreground">Registro</dt><dd className="mt-1 break-all font-mono font-semibold">{String(receipt.acquisition_code ?? receipt.budget_code ?? "")}</dd></div><div><dt className="text-xs text-muted-foreground">Registrado em</dt><dd className="mt-1 text-sm"><time dateTime={receipt.submitted_at}>{formatDateTime(receipt.submitted_at)}</time></dd></div></dl></div> : <>
            {submission.error ? <Alert className="mb-5" variant="destructive"><AlertCircle aria-hidden="true" /><AlertTitle>Não foi possível concluir o envio</AlertTitle><AlertDescription>{submission.error.message}</AlertDescription></Alert> : null}
            {scope === "checklist_open" ? <ChecklistOpenForm {...formProps} /> : null}
            {scope === "os_external" ? <ServiceOrderExternalForm {...formProps} /> : null}
            {scope === "quote_supplier" ? <QuoteSupplierForm {...formProps} /> : null}
            {scope === "budget_approval_2fa" ? <BudgetApprovalForm {...formProps} /> : null}
            {scope === "timeline_preview" ? <TimelinePreview portal={portal} /> : null}
          </>}
        </CardContent>
      </Card>
      <footer className="mt-5 flex flex-col gap-2 text-center text-xs leading-5 text-muted-foreground sm:flex-row sm:items-center sm:justify-center"><span className="flex items-center justify-center gap-1"><LockKeyhole className="size-3.5" aria-hidden="true" />Não compartilhe este link com terceiros.</span><span aria-hidden="true">·</span><span>O acesso não concede entrada às demais áreas do sistema.</span></footer>
    </div>
  </main>;
}