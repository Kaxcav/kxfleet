import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertCircle, Building2, CheckCircle2, ClipboardCheck, Clock3, History, KeyRound, Link2, LockKeyhole, Printer, Send, ShieldCheck, ShoppingCart, Truck, Wrench, XCircle } from "lucide-react";
import { Alert, AlertDescription, AlertTitle, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Checkbox, EmptyState, Input, Label, Skeleton } from "ui";
import { opsApi, type ExternalPortalPayload } from "../../lib/ops-api";
import { ConfirmDialog } from "../shared/confirm-dialog";
import { labelOf, plural, VEHICLE_KIND_LABELS } from "../shared/labels";
import { errorKind } from "../shared/errors";
import { formatDateTime } from "../shared/states";
import {
  BUDGET_STATUS_LABELS, normalizeTimeline, OS_STEP_LABELS, portalAvailability, portalLoadMessage, portalSubmitMessage,
  SCOPE_TITLES, securityCodeReady, serviceOrderHeader,
} from "./portal-utils";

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

interface ScopeFormProps {
  portal: ExternalPortalPayload;
  disabled: boolean;
  pending: boolean;
  onSubmit(payload: Record<string, unknown>): void;
}

/** Checklist por link: a API só devolve os dados do ativo (não há lista de itens nem envio por aqui). */
function VehicleView({ portal }: { portal: ExternalPortalPayload }) {
  const odometer = numberValue(portal.data, "odometer_km");
  return <div className="space-y-5">
    <dl className="grid gap-3 rounded-lg border bg-muted/20 p-4 sm:grid-cols-2">
      <div><dt className="text-xs text-muted-foreground">Placa</dt><dd className="mt-1 font-mono text-lg font-semibold">{text(portal.data, "vehicle_plate")}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Modelo</dt><dd className="mt-1 text-sm font-semibold">{text(portal.data, "vehicle_model")}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Tipo</dt><dd className="mt-1 text-sm font-semibold">{labelOf(VEHICLE_KIND_LABELS, text(portal.data, "vehicle_kind", ""))}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Filial</dt><dd className="mt-1 text-sm font-semibold">{text(portal.data, "unit_name")}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Odômetro</dt><dd className="mt-1 font-mono text-sm font-semibold">{odometer === undefined ? "--" : `${new Intl.NumberFormat("pt-BR").format(odometer)} km`}</dd></div>
    </dl>
    <Alert><ClipboardCheck aria-hidden="true" /><AlertTitle>O checklist não é preenchido por este link</AlertTitle><AlertDescription>Por aqui você só confere os dados do ativo. Para fazer o checklist, use o aplicativo ou entre no sistema com o seu acesso.</AlertDescription></Alert>
  </div>;
}

/** Portal da oficina: a API devolve o resumo da O.S. e não aceita envio por este link. */
function ServiceOrderView({ portal }: { portal: ExternalPortalPayload }) {
  const started = text(portal.data, "started_at", "");
  const header = serviceOrderHeader(portal.tenant_name, portal.data);
  return <div className="space-y-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <p className="text-sm text-muted-foreground">O.S. <span className="font-mono text-base font-semibold text-foreground">#{header.orderNumber}</span></p>
      <Button className="print:hidden" variant="outline" onClick={() => window.print()}><Printer aria-hidden="true" />Imprimir</Button>
    </div>
    <dl className="grid gap-3 rounded-lg border bg-muted/20 p-4 sm:grid-cols-2">
      <div><dt className="text-xs text-muted-foreground">Empresa:</dt><dd className="mt-1 text-sm font-semibold">{header.company}</dd></div>
      <div><dt className="text-xs text-muted-foreground">CNPJ:</dt><dd className="mt-1 font-mono text-sm font-semibold">{header.cnpj}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Placa:</dt><dd className="mt-1 font-mono text-sm font-semibold">{header.plate}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Modelo:</dt><dd className="mt-1 text-sm font-semibold">{header.model}</dd></div>
    </dl>
    <dl className="grid gap-3 rounded-lg border p-4 sm:grid-cols-2">
      <div><dt className="text-xs text-muted-foreground">Filial</dt><dd className="mt-1 text-sm font-semibold">{text(portal.data, "unit_name")}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Serviço</dt><dd className="mt-1 text-sm font-semibold">{text(portal.data, "title")}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Etapa</dt><dd className="mt-1 text-sm font-semibold">{OS_STEP_LABELS[text(portal.data, "step", "")] ?? "--"}</dd></div>
      {started ? <div><dt className="text-xs text-muted-foreground">Aberta em</dt><dd className="mt-1 text-sm font-semibold"><time dateTime={started}>{formatDateTime(started)}</time></dd></div> : null}
    </dl>
    <Alert className="print:hidden"><Wrench aria-hidden="true" /><AlertTitle>Esta página é só para consulta</AlertTitle><AlertDescription>Por aqui você confere os dados da O.S. Ainda não é possível enviar orçamento, laudo ou nota fiscal por este link; combine com a pessoa que abriu a O.S.</AlertDescription></Alert>
  </div>;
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
      setValidation("Escolha o item que está sendo cotado.");
      return;
    }
    setValidation("");
    // A proposta é gravada por item; o fornecedor é identificado pelo convite, não por campo do formulário.
    onSubmit({
      item_id: itemId,
      unit_price: price,
      lead_days: days,
      brand_offered: brand.trim(),
      in_stock: inStock,
    });
  }

  return <form className="space-y-6" onSubmit={submit}>
    <div className="rounded-lg border bg-muted/20 p-4"><span className="text-xs text-muted-foreground">Cotação para {text(portal.data, "supplier_name", "o fornecedor convidado")}</span><h3 className="mt-1 font-mono text-lg font-semibold">{text(portal.data, "acquisition_code")}</h3><p className="mt-2 text-sm text-muted-foreground">Preencha a sua melhor oferta. Não é preciso cadastro. O envio vale só para este convite.</p></div>
    <div><Label htmlFor="external-quote-item">Item cotado</Label>
      {items.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Esta cotação ainda não tem itens. Volte mais tarde ou avise quem enviou o convite.</p> : <select id="external-quote-item" className="mt-2 h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm" disabled={disabled || pending} value={itemId} onChange={(event) => setItemId(event.target.value)}>
        {items.map((item) => <option key={item.id} value={item.id}>{item.name}{item.sku ? ` · ${item.sku}` : ""} · {plural(item.quantity, "unidade", "unidades")}{item.quoted ? " (você já cotou)" : ""}</option>)}
      </select>}
    </div>
    <div className="grid gap-4 sm:grid-cols-3">
      <div><Label htmlFor="external-quote-price">Preço unitário (R$)</Label><Input id="external-quote-price" className="mt-2 font-mono" required type="number" inputMode="decimal" min={0.01} step={0.01} disabled={disabled || pending} value={unitPrice} onChange={(event) => setUnitPrice(event.target.value)} placeholder="0,00" /></div>
      <div><Label htmlFor="external-quote-lead">Prazo de entrega (dias)</Label><Input id="external-quote-lead" className="mt-2 font-mono" required type="number" inputMode="numeric" min={0} step={1} disabled={disabled || pending} value={leadDays} onChange={(event) => setLeadDays(event.target.value)} /></div>
      <div><Label htmlFor="external-quote-brand">Marca ofertada</Label><Input id="external-quote-brand" className="mt-2" required disabled={disabled || pending} value={brand} onChange={(event) => setBrand(event.target.value)} placeholder="Fabricante da peça" /></div>
    </div>
    <Label className="flex items-center gap-2 font-normal"><Checkbox checked={inStock} disabled={disabled || pending} onCheckedChange={(checked) => setInStock(checked === true)} />Item em estoque, pronto para enviar</Label>
    {validation ? <p className="text-sm text-status-fail" role="alert">{validation}</p> : null}
    <Button className="w-full" type="submit" disabled={disabled || pending || items.length === 0}><Send aria-hidden="true" />{pending ? "Enviando oferta…" : "Enviar cotação"}</Button>
  </form>;
}

function BudgetApprovalForm({ portal, disabled, pending, onSubmit }: ScopeFormProps) {
  const [code, setCode] = useState("");
  const [decision, setDecision] = useState<"approve" | "reject" | null>(null);
  const totalAmount = numberValue(portal.data, "total_amount") ?? 0;
  const budgetCode = text(portal.data, "budget_code");
  const needsCode = portal.requires_2fa;
  const ready = securityCodeReady(needsCode, code);

  const confirm = () => {
    if (!decision) return;
    onSubmit({ decision, otp_code: needsCode ? code : undefined });
    setDecision(null);
  };

  return <div className="space-y-6">
    <div className="rounded-lg border bg-muted/20 p-5 text-center"><span className="text-sm text-muted-foreground">Valor total do orçamento</span><strong className="mt-2 block font-mono text-3xl tabular-nums">{currency(totalAmount)}</strong><div className="mt-3 flex flex-wrap justify-center gap-2"><Badge variant="outline">{budgetCode}</Badge><Badge variant="outline">{text(portal.data, "work_order_code")}</Badge><Badge variant="outline">{text(portal.data, "vehicle_plate")}</Badge></div></div>
    <dl className="grid gap-3 sm:grid-cols-3"><div className="rounded-lg border p-4"><dt className="text-xs text-muted-foreground">Oficina</dt><dd className="mt-1 text-sm font-medium">{text(portal.data, "workshop_name", "Oficina credenciada")}</dd></div><div className="rounded-lg border p-4"><dt className="text-xs text-muted-foreground">Peças</dt><dd className="mt-1 font-mono text-sm font-medium">{currency(numberValue(portal.data, "total_parts") ?? 0)}</dd></div><div className="rounded-lg border p-4"><dt className="text-xs text-muted-foreground">Mão de obra</dt><dd className="mt-1 font-mono text-sm font-medium">{currency(numberValue(portal.data, "total_labor") ?? 0)}</dd></div></dl>
    {needsCode ? <div className="rounded-lg border p-5">
      <div className="flex items-start gap-3"><KeyRound className="mt-1 size-5 text-muted-foreground" aria-hidden="true" /><div><h3 className="font-semibold">Código de segurança</h3><p className="mt-1 text-sm text-muted-foreground">Digite o código de 6 dígitos do aplicativo de segurança da sua empresa para aprovar ou reprovar.</p></div></div>
      <div className="mt-4"><Label htmlFor="external-budget-code">Código de 6 dígitos</Label><Input id="external-budget-code" className="mt-2 text-center font-mono text-2xl tracking-[0.5em]" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" minLength={6} maxLength={6} disabled={disabled || pending} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="000000" /><p className="mt-2 text-xs text-muted-foreground">{code.length} de 6 dígitos</p></div>
    </div> : null}
    <div className="grid gap-3 sm:grid-cols-2">
      <Button variant="outline" disabled={!ready || disabled || pending} onClick={() => setDecision("reject")}><XCircle aria-hidden="true" />Reprovar orçamento</Button>
      <Button disabled={!ready || disabled || pending} onClick={() => setDecision("approve")}><ShieldCheck aria-hidden="true" />{pending ? "Registrando decisão…" : "Aprovar orçamento"}</Button>
    </div>
    {!ready ? <p className="text-center text-xs text-muted-foreground">Digite o código de segurança para liberar os botões.</p> : null}
    {decision ? <ConfirmDialog open onOpenChange={(open) => { if (!open) setDecision(null); }} title={decision === "approve" ? `Aprovar o orçamento ${budgetCode}?` : `Reprovar o orçamento ${budgetCode}?`} description={decision === "approve" ? `Você está aprovando ${currency(totalAmount)}. A decisão fica registrada e não pode ser desfeita por este link.` : "O orçamento será marcado como reprovado. A decisão fica registrada e não pode ser desfeita por este link."} confirmLabel={decision === "approve" ? "Aprovar orçamento" : "Reprovar orçamento"} tone={decision === "approve" ? "default" : "danger"} pending={pending} onConfirm={confirm} /> : null}
  </div>;
}

function TimelineView({ portal }: { portal: ExternalPortalPayload }) {
  const events = useMemo(() => normalizeTimeline(portal.data), [portal.data]);
  return <div>
    <div className="mb-6 rounded-lg border bg-muted/20 p-4"><span className="text-xs text-muted-foreground">Ativo</span><h3 className="mt-1 font-mono text-lg font-semibold">{text(portal.data, "vehicle_plate")}</h3><p className="mt-1 text-sm text-muted-foreground">{text(portal.data, "vehicle_model", "Modelo não informado")}</p></div>
    {events.length === 0 ? <EmptyState icon={History} title="Ainda não há eventos para mostrar" description="Quando este ativo tiver Ordens de Serviço (O.S.) ou não conformidades, elas aparecem aqui." /> : <ol className="relative ml-2 border-l pl-6">{events.map((event) => <li key={event.id} className="relative pb-7 last:pb-0"><span className="absolute -left-[31px] top-1 size-2.5 rounded-full bg-primary ring-4 ring-background" aria-hidden="true" /><div className="flex flex-wrap items-start justify-between gap-2"><h4 className="font-semibold">{event.title}</h4><time className="text-xs text-muted-foreground" dateTime={event.occurred_at}>{formatDateTime(event.occurred_at)}</time></div>{event.description ? <p className="mt-2 text-sm leading-6 text-muted-foreground">{event.description}</p> : null}{event.outcome ? <p className="mt-2 text-xs">Situação: <span className="text-muted-foreground">{event.outcome}</span></p> : null}</li>)}</ol>}
  </div>;
}

function ScopeIcon({ scope }: { scope: ExternalPortalPayload["scope"] }) {
  const Icon = scope === "checklist_open" ? ClipboardCheck : scope === "os_external" ? Wrench : scope === "quote_supplier" ? ShoppingCart : scope === "budget_approval_2fa" ? KeyRound : History;
  return <Icon className="size-6" aria-hidden="true" />;
}

const SCOPE_DESCRIPTIONS: Record<ExternalPortalPayload["scope"], string> = {
  checklist_open: "Dados do ativo ligado a este link.",
  os_external: "Resumo da Ordem de Serviço (O.S.) ligada a este link.",
  quote_supplier: "Envie o preço de cada item do pedido de compra.",
  budget_approval_2fa: "Veja o orçamento e decida se aprova ou reprova.",
  timeline_preview: "Ordens de Serviço (O.S.) e não conformidades deste ativo.",
};

export function ExtPortalPage({ scope, token }: { scope: ExternalPortalPayload["scope"]; token: string }) {
  const query = useQuery({ queryKey: ["external-portal", scope, token], queryFn: () => opsApi.getExternalPortal(scope, token) });
  const submission = useMutation({ mutationFn: (payload: Record<string, unknown>) => opsApi.submitExternalPortal(scope, token, payload) });

  if (query.isPending) return <main className="min-h-screen bg-muted/30 px-4 py-8"><div className="mx-auto max-w-4xl"><div className="mb-6 flex items-center gap-2 font-semibold"><Truck className="size-6" aria-hidden="true" />kxfleet</div><Skeleton className="h-24 w-full" /><Skeleton className="mt-4 h-96 w-full" /></div></main>;
  if (query.error) {
    // Link que não vale mais responde "não encontrado": tentar de novo não adianta, só pedir outro.
    const gone = errorKind(query.error) === "not_found";
    return <main className="min-h-screen bg-muted/30 px-4 py-8"><div className="mx-auto max-w-2xl"><EmptyState icon={AlertCircle} title={gone ? "Este link não está mais valendo" : "Não foi possível abrir este link"} description={portalLoadMessage(query.error)} action={gone ? undefined : <Button onClick={() => void query.refetch()}>Tentar de novo</Button>} /></div></main>;
  }

  const portal = query.data;
  const availability = portalAvailability(scope, portal.status, portal.expires_at, query.dataUpdatedAt);
  const formProps: ScopeFormProps = {
    portal,
    disabled: availability.unavailable,
    pending: submission.isPending,
    onSubmit: (payload) => submission.mutate(payload),
  };
  const receipt = submission.data?.accepted ? submission.data : undefined;
  const receiptStatus = typeof receipt?.status === "string" ? receipt.status : "";
  const receiptReference = String(receipt?.acquisition_code ?? receipt?.budget_code ?? "");

  return <main className="min-h-screen bg-muted/30 px-4 py-6 sm:py-10">
    <div className="mx-auto max-w-5xl">
      <header className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div className="flex items-center gap-2 font-semibold"><Truck className="size-6" aria-hidden="true" />{scope === "os_external" ? portal.tenant_name : "kxfleet"}</div><Badge className="print:hidden" variant="outline"><Link2 aria-hidden="true" />Link de acesso único, sem senha</Badge></header>
      <Card>
        <CardHeader className="border-b">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between"><div className="flex items-start gap-3"><div className="rounded-lg border bg-muted/30 p-3"><ScopeIcon scope={scope} /></div><div><p className="mb-1 flex items-center gap-1 text-xs text-muted-foreground"><Building2 className="size-3.5" aria-hidden="true" />{portal.tenant_name}</p><CardTitle className="text-xl leading-7">{SCOPE_TITLES[scope]}</CardTitle><CardDescription className="mt-2 leading-6">{SCOPE_DESCRIPTIONS[scope]}</CardDescription></div></div><Badge variant={availability.unavailable ? "destructive" : "secondary"}>{availability.label}</Badge></div>
        </CardHeader>
        <CardContent className="pt-6">
          <div className="mb-6 flex flex-col gap-3 rounded-lg border bg-muted/20 p-4 text-sm sm:flex-row sm:items-center sm:justify-between print:hidden"><span className="flex items-center gap-2"><ShieldCheck className="size-5 text-status-ok" aria-hidden="true" />Este link só abre este documento</span><span className="flex items-center gap-2 text-xs text-muted-foreground"><Clock3 className="size-4" aria-hidden="true" />{portal.expires_at ? <>Vale até <time dateTime={portal.expires_at}>{formatDateTime(portal.expires_at)}</time></> : "Este link não tem data de validade"}</span></div>
          {availability.unavailable && (scope === "quote_supplier" || scope === "budget_approval_2fa") ? <Alert variant="destructive"><AlertCircle aria-hidden="true" /><AlertTitle>{availability.label}</AlertTitle><AlertDescription>{availability.reason} Por segurança, nada pode ser alterado por este link.</AlertDescription></Alert> : receipt ? <div className="rounded-lg border bg-muted/20 p-8 text-center" role="status"><CheckCircle2 className="mx-auto size-12 text-status-ok" aria-hidden="true" /><h2 className="mt-4 text-xl font-semibold">{scope === "budget_approval_2fa" ? "Decisão registrada" : "Cotação enviada"}</h2><p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-muted-foreground">{scope === "budget_approval_2fa" ? "A sua decisão sobre o orçamento foi registrada. Guarde o número abaixo." : "A sua proposta foi recebida. Guarde o número abaixo."}</p><dl className="mx-auto mt-6 max-w-md space-y-3 rounded-lg border bg-card p-4 text-left"><div><dt className="text-xs text-muted-foreground">{scope === "budget_approval_2fa" ? "Orçamento" : "Cotação"}</dt><dd className="mt-1 break-all font-mono font-semibold">{receiptReference}</dd></div>{receiptStatus ? <div><dt className="text-xs text-muted-foreground">Situação</dt><dd className="mt-1 text-sm">{BUDGET_STATUS_LABELS[receiptStatus] ?? receiptStatus}</dd></div> : null}<div><dt className="text-xs text-muted-foreground">Registrado em</dt><dd className="mt-1 text-sm"><time dateTime={String(receipt.submitted_at)}>{formatDateTime(String(receipt.submitted_at))}</time></dd></div></dl></div> : <>
            {availability.unavailable ? <Alert className="mb-5"><AlertCircle aria-hidden="true" /><AlertTitle>{availability.label}</AlertTitle><AlertDescription>{availability.reason}</AlertDescription></Alert> : null}
            {submission.error ? <Alert className="mb-5" variant="destructive"><AlertCircle aria-hidden="true" /><AlertTitle>Não foi possível concluir o envio</AlertTitle><AlertDescription>{portalSubmitMessage(submission.error)}</AlertDescription></Alert> : null}
            {scope === "checklist_open" ? <VehicleView portal={portal} /> : null}
            {scope === "os_external" ? <ServiceOrderView portal={portal} /> : null}
            {scope === "quote_supplier" ? <QuoteSupplierForm {...formProps} /> : null}
            {scope === "budget_approval_2fa" ? <BudgetApprovalForm {...formProps} /> : null}
            {scope === "timeline_preview" ? <TimelineView portal={portal} /> : null}
          </>}
        </CardContent>
      </Card>
      <footer className="mt-5 flex flex-col gap-2 text-center text-xs leading-5 text-muted-foreground sm:flex-row sm:items-center sm:justify-center"><span className="flex items-center justify-center gap-1"><LockKeyhole className="size-3.5" aria-hidden="true" />Não compartilhe este link com terceiros.</span><span aria-hidden="true">·</span><span>Este link não dá acesso às outras áreas do sistema.</span></footer>
    </div>
  </main>;
}
