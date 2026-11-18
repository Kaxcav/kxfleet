/** Regulação do orçamento da oficina: decidir item a item, aceitar todos, pedir nova cotação e confirmar. */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Check, Download, RotateCcw, X } from "lucide-react";
import { Alert, AlertDescription, AlertTitle, Badge, Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Label } from "ui";
import { isWrongPhase, workshopApi, type WorkshopAppointment, type WorkshopFile, type WorkshopItem, type WorkshopView } from "../../../lib/ops/workshop-api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { notify } from "../../shared/notify";
import { formatDateTime } from "../../shared/states";
import { formatCurrency } from "../module-utils";
import { osErrorMessage } from "./os-logic";
import { textareaClass } from "./os-ui";
import {
  acceptAllAvailable, appointmentsWithItems, canConfirmRegulation, canRegulate, canRequote, downloadable, fileName, ITEM_KIND_LABELS, itemDecisionLabel,
  outcomeLabel, pendingDecisionsLabel, previousVersions, REQUOTE_MESSAGE_MAX, REQUOTE_SCOPE_LABELS, requoteProblem, VERSION_KIND_LABELS, type RequoteScope,
} from "./os-workshop-logic";

export function FileLinks({ files, label = "Baixar" }: { files: readonly (WorkshopFile | null | undefined)[]; label?: string }) {
  const ready = files.filter(downloadable);
  if (ready.length === 0) return null;
  return <ul className="flex flex-wrap gap-2">{ready.map((file) => <li key={file.id}>
    <Button asChild size="xs" variant="outline"><a href={file.download_url} target="_blank" rel="noreferrer" download={fileName(file)}><Download aria-hidden="true" />{label}<span className="sr-only">: {fileName(file)}</span><span aria-hidden="true" className="max-w-40 truncate font-normal text-muted-foreground">{fileName(file)}</span></a></Button>
  </li>)}</ul>;
}

const DECISION_VARIANT = { pending: "outline", accepted: "secondary", refused: "destructive", requote: "outline" } as const;

function ItemsTable({ items, regulating, busy, onDecide }: {
  items: readonly WorkshopItem[]; regulating: boolean; busy: boolean; onDecide(item: WorkshopItem, decision: "accepted" | "refused" | "pending"): void;
}) {
  return <div className="mt-2 overflow-x-auto"><table className="w-full text-left text-sm">
    <thead><tr className="text-xs text-muted-foreground"><th className="pr-3 py-1 font-medium">Tipo</th><th className="pr-3 font-medium">Descrição</th><th className="pr-3 font-medium">Marca</th><th className="pr-3 text-right font-medium">Qtd</th><th className="pr-3 text-right font-medium">Valor unit.</th><th className="pr-3 text-right font-medium">Total</th><th className="pr-3 font-medium">Decisão</th>{regulating ? <th className="font-medium"><span className="sr-only">Ações</span></th> : null}</tr></thead>
    <tbody>{items.map((item) => <tr key={item.id} className="border-t align-top">
      <td className="pr-3 py-1.5">{ITEM_KIND_LABELS[item.kind]}</td>
      <td className="pr-3">{item.description}{item.flagged ? <Badge className="ml-2" variant="outline">A ajustar</Badge> : null}</td>
      <td className="pr-3">{item.brand || "--"}</td>
      <td className="pr-3 text-right font-mono">{item.quantity}</td>
      <td className="pr-3 text-right font-mono">{item.no_charge ? "Sem custo" : formatCurrency(item.unit_price)}</td>
      <td className="pr-3 text-right font-mono">{item.no_charge ? "Sem custo" : formatCurrency(item.net_total)}</td>
      <td className="pr-3"><Badge variant={DECISION_VARIANT[item.decision]}>{itemDecisionLabel(item.decision)}</Badge></td>
      {regulating ? <td className="whitespace-nowrap">
        {item.decision === "accepted" || item.decision === "refused"
          ? <Button size="xs" variant="ghost" disabled={busy} onClick={() => onDecide(item, "pending")}><RotateCcw aria-hidden="true" />Desfazer<span className="sr-only"> decisão de {item.description}</span></Button>
          : <span className="inline-flex gap-1">
            <Button size="xs" variant="outline" disabled={busy} onClick={() => onDecide(item, "accepted")}><Check aria-hidden="true" />Aceitar<span className="sr-only"> {item.description}</span></Button>
            <Button size="xs" variant="outline" disabled={busy} onClick={() => onDecide(item, "refused")}><X aria-hidden="true" />Recusar item<span className="sr-only">: {item.description}</span></Button>
          </span>}
      </td> : null}
    </tr>)}</tbody></table></div>;
}

function AppointmentBlock({ appointment, regulating, busy, onDecide }: {
  appointment: WorkshopAppointment; regulating: boolean; busy: boolean; onDecide(item: WorkshopItem, decision: "accepted" | "refused" | "pending"): void;
}) {
  return <li className="rounded-lg border p-3">
    <div className="flex flex-wrap items-center gap-2">
      <strong className="text-sm">{appointment.name}</strong>
      <Badge variant="secondary">{appointment.category}</Badge>
      {appointment.complementary ? <Badge variant="outline">Complementar</Badge> : null}
      {appointment.critical ? <Badge variant="destructive">Apontamento crítico</Badge> : null}
      <Badge variant="outline">Verificação: {outcomeLabel(appointment.outcome)}</Badge>
    </div>
    {appointment.description ? <p className="mt-1 text-sm text-muted-foreground">{appointment.description}</p> : null}
    {appointment.evidence.length > 0 ? <div className="mt-2"><p className="text-xs font-medium text-muted-foreground">Evidências</p><FileLinks files={appointment.evidence} /></div> : null}
    {appointment.items.length > 0 ? <ItemsTable items={appointment.items} regulating={regulating} busy={busy} onDecide={onDecide} /> : <p className="mt-2 text-xs text-muted-foreground">A oficina não enviou peças nem serviços para este apontamento.</p>}
  </li>;
}

export function RegulationBlock({ view, canOperate, onView, onRefresh }: { view: WorkshopView; canOperate: boolean; onView(view: WorkshopView): void; onRefresh(): void }) {
  const regulating = canRegulate(view, canOperate);
  const [confirm, setConfirm] = useState(false);
  const [requoteOpen, setRequoteOpen] = useState(false);
  const failure = (fallback: string) => (error: unknown) => {
    notify.errorText(osErrorMessage(error, fallback));
    if (isWrongPhase(error)) onRefresh();
  };
  const decide = useMutation({
    mutationFn: ({ item, decision }: { item: WorkshopItem; decision: "accepted" | "refused" | "pending" }) => workshopApi.decideItem(view.service_order_id, item.id, decision),
    onSuccess: onView, onError: failure("Não foi possível registrar a decisão."),
  });
  const acceptAll = useMutation({ mutationFn: () => workshopApi.acceptAll(view.service_order_id), onSuccess: (next) => { onView(next); notify.success("Itens sem decisão aceitos."); }, onError: failure("Não foi possível aceitar os itens.") });
  const confirmReg = useMutation({
    mutationFn: () => workshopApi.confirmRegulation(view.service_order_id),
    onSuccess: (next) => { setConfirm(false); onView(next); notify.success("Regulação confirmada. A oficina já pode executar."); },
    onError: (error) => { setConfirm(false); failure("Não foi possível confirmar a regulação.")(error); },
  });
  const busy = decide.isPending || acceptAll.isPending || confirmReg.isPending;
  const rows = appointmentsWithItems(view);
  const versions = previousVersions(view.versions);
  const latest = view.versions.length > 0 ? view.versions.reduce((a, b) => (b.version > a.version ? b : a)) : undefined;
  if (rows.length === 0 && view.versions.length === 0) return null;

  return <section aria-label="Regulação do orçamento" className="rounded-lg border p-4">
    <h3 className="text-sm font-semibold tracking-wide">{view.phase === "regulation" ? "REGULAÇÃO DO ORÇAMENTO" : "ORÇAMENTO DA OFICINA"}</h3>

    {view.quote_request ? <Alert className="mt-3"><AlertTitle>Nova cotação pedida</AlertTitle><AlertDescription>{REQUOTE_SCOPE_LABELS[view.quote_request.scope]}, em <time dateTime={view.quote_request.requested_at}>{formatDateTime(view.quote_request.requested_at)}</time>. Aguardando a oficina reenviar. Mensagem: {view.quote_request.message}</AlertDescription></Alert> : null}
    {view.phase === "regulation" && view.regulation_is_complementary ? <Alert className="mt-3"><AlertTitle>Orçamento complementar</AlertTitle><AlertDescription>A oficina encontrou outro problema durante a execução. Aceite ou recuse os itens e confirme. Neste caso não há nova cotação.</AlertDescription></Alert> : null}

    {latest ? <p className="mt-3 text-sm text-muted-foreground">Versão {latest.version} · {VERSION_KIND_LABELS[latest.kind]} · enviada em <time dateTime={latest.submitted_at}>{formatDateTime(latest.submitted_at)}</time> · Desconto {latest.discount_percent}% · Prazo de pagamento {latest.payment_term_days} dias</p> : null}
    {latest?.external_quote ? <div className="mt-2"><p className="text-xs font-medium text-muted-foreground">Orçamento anexado pela oficina</p><FileLinks files={[latest.external_quote]} /></div> : null}

    {rows.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">Sem itens neste orçamento.</p> : <ul className="mt-3 space-y-3">{rows.map((appointment) => <AppointmentBlock key={appointment.id} appointment={appointment} regulating={regulating} busy={busy} onDecide={(item, decision) => decide.mutate({ item, decision })} />)}</ul>}

    <dl className="mt-4 grid gap-2 rounded-md bg-muted/30 p-3 text-sm sm:grid-cols-4">
      <div><dt className="text-xs text-muted-foreground">Proposto pela oficina</dt><dd className="font-mono">{formatCurrency(view.totals.proposed)}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Total dos itens selecionados</dt><dd className="font-mono font-semibold">{formatCurrency(view.totals.accepted)}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Recusado</dt><dd className="font-mono">{formatCurrency(view.totals.refused)}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Sem decisão</dt><dd className="font-mono">{formatCurrency(view.totals.pending)}</dd></div>
    </dl>

    {regulating ? <div className="mt-4 space-y-2">
      <p className="text-sm text-muted-foreground" role="status">{pendingDecisionsLabel(view.pending_decisions)}</p>
      <div className="flex flex-wrap gap-2">
        {acceptAllAvailable(view) ? <Button variant="outline" disabled={busy} onClick={() => acceptAll.mutate()}>Aceitar todos</Button> : null}
        {canRequote(view, canOperate) ? <Button variant="outline" disabled={busy} onClick={() => setRequoteOpen(true)}>Nova cotação</Button> : null}
        <Button disabled={busy || !canConfirmRegulation(view)} onClick={() => setConfirm(true)}>Confirmar regulação</Button>
      </div>
    </div> : null}

    {versions.length > 0 ? <details className="mt-4 rounded-md border p-3">
      <summary className="cursor-pointer text-sm font-medium">Versões anteriores do orçamento ({versions.length})</summary>
      <div className="mt-3 space-y-4">{versions.map((version) => <div key={version.version}>
        <p className="text-sm font-medium">Versão {version.version} · {VERSION_KIND_LABELS[version.kind]} · <time dateTime={version.submitted_at}>{formatDateTime(version.submitted_at)}</time></p>
        <p className="text-xs text-muted-foreground">Desconto {version.discount_percent}% · Prazo de pagamento {version.payment_term_days} dias · Total {formatCurrency(version.net_total)} ({version.items_count} {version.items_count === 1 ? "item" : "itens"})</p>
        {version.items.length > 0 ? <ItemsTable items={version.items} regulating={false} busy onDecide={() => undefined} /> : null}
        {version.external_quote ? <div className="mt-1"><FileLinks files={[version.external_quote]} /></div> : null}
      </div>)}</div>
    </details> : null}

    <ConfirmDialog open={confirm} onOpenChange={setConfirm} tone="default" title="Confirmar a regulação?" description={`Serão aprovados ${formatCurrency(view.totals.accepted)} e a oficina passa a executar. Itens recusados não serão feitos. Isso não pode ser desfeito.`} confirmLabel="Confirmar regulação" pending={confirmReg.isPending} onConfirm={() => confirmReg.mutate()} />
    {requoteOpen ? <RequoteDialog view={view} onClose={() => setRequoteOpen(false)} onView={(next) => { setRequoteOpen(false); onView(next); }} onFail={failure("Não foi possível pedir a nova cotação.")} /> : null}
  </section>;
}

function RequoteDialog({ view, onClose, onView, onFail }: { view: WorkshopView; onClose(): void; onView(view: WorkshopView): void; onFail(error: unknown): void }) {
  const [scope, setScope] = useState<RequoteScope>("all");
  const [itemIds, setItemIds] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [problem, setProblem] = useState<string>();
  const send = useMutation({
    mutationFn: () => workshopApi.requote(view.service_order_id, { scope, item_ids: scope === "items" ? itemIds : undefined, message: message.trim() }),
    onSuccess: (next) => { notify.success("Nova cotação pedida à oficina."); onView(next); },
    onError: onFail,
  });
  const toggle = (id: string, on: boolean) => setItemIds((current) => on ? [...current, id] : current.filter((value) => value !== id));
  const submit = () => {
    const found = requoteProblem({ scope, itemIds, message });
    setProblem(found);
    if (!found) send.mutate();
  };
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
      <DialogHeader><DialogTitle>Nova cotação</DialogTitle><DialogDescription>A oficina recebe o pedido pelo mesmo link e envia um novo orçamento.</DialogDescription></DialogHeader>
      <fieldset className="space-y-2"><legend className="text-sm font-medium">O que recotar</legend>
        {(Object.keys(REQUOTE_SCOPE_LABELS) as RequoteScope[]).map((value) => <label key={value} className="flex items-center gap-2 text-sm"><input type="radio" name="requote-scope" className="size-4" checked={scope === value} onChange={() => setScope(value)} />{REQUOTE_SCOPE_LABELS[value]}</label>)}
      </fieldset>
      {scope === "items" ? <fieldset className="space-y-2"><legend className="text-sm font-medium">Itens a recotar</legend>
        {view.appointments.flatMap((appointment) => appointment.items.map((item) => <div key={item.id} className="flex items-center gap-2">
          <Checkbox id={`rq-${item.id}`} checked={itemIds.includes(item.id)} onCheckedChange={(checked) => toggle(item.id, checked === true)} />
          <Label htmlFor={`rq-${item.id}`} className="font-normal">{appointment.name}: {ITEM_KIND_LABELS[item.kind]} {item.description}</Label>
        </div>))}
      </fieldset> : null}
      <div><Label htmlFor="rq-message">Mensagem para a oficina *</Label>
        <textarea id="rq-message" rows={3} maxLength={REQUOTE_MESSAGE_MAX} className={`${textareaClass} mt-2`} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Diga o que precisa mudar no orçamento." /></div>
      {problem ? <p className="text-sm text-status-fail" role="alert">{problem}</p> : null}
      <DialogFooter><Button variant="outline" onClick={onClose}>Voltar</Button><Button disabled={send.isPending} onClick={submit}>{send.isPending ? "Enviando..." : "Pedir nova cotação"}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
