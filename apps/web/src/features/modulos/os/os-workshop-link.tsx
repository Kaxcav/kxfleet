/** Bloco DIRECIONAMENTO DA OFICINA: escolher a oficina, contatos, gerar/reenviar/cancelar o link e ver a situação do envio. */
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Copy, Plus, Send, X } from "lucide-react";
import { Alert, AlertDescription, AlertTitle, Button, Checkbox, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton } from "ui";
import { opsApi, type ServiceOrderItem } from "../../../lib/ops-api";
import { workshopApi, type WorkshopLinkIssued, type WorkshopLinkState } from "../../../lib/ops/workshop-api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { notify } from "../../shared/notify";
import { ErrorState, formatDateTime } from "../../shared/states";
import { useBusinessContext } from "../../shared/api";
import { osErrorMessage, orderIsClosed } from "./os-logic";
import { canCancelLink, contactsChanged, emailsProblem, issueLinkProblem, linkAction, MAX_CONTACT_EMAILS, normalizeEmails } from "./os-workshop-logic";

const LINK_STATUS_LABELS = { active: "Ativo", expired: "Vencido", cancelled: "Cancelado" } as const;

export interface LinkBlockProps { order: ServiceOrderItem; state: WorkshopLinkState; canOperate: boolean; onChanged(): void }

export function WorkshopLinkBlock({ order, state, canOperate, onChanged }: LinkBlockProps) {
  const { tenantId } = useBusinessContext();
  const closed = orderIsClosed(order);
  const action = linkAction(state, closed, canOperate);
  const centers = useQuery({
    queryKey: ["os-centers", tenantId],
    enabled: action !== "none",
    staleTime: 30_000,
    queryFn: async () => (await opsApi.listServiceOrders({})).service_centers,
  });
  const [chosen, setChosen] = useState(state.workshop_id || order.workshop_id || "");
  const [issued, setIssued] = useState<WorkshopLinkIssued | null>(null);
  const [confirm, setConfirm] = useState<"resend" | "cancel" | null>(null);
  const [problem, setProblem] = useState<string>();
  const [sendEmail, setSendEmail] = useState(true);
  const [contacts, setContacts] = useState<{ forId: string; emails: string[]; whatsapp: string } | null>(null);

  const center = useQuery({
    queryKey: ["os-center", tenantId, chosen],
    enabled: action !== "none" && chosen !== "",
    queryFn: () => workshopApi.center(chosen),
  });
  const draft = contacts?.forId === chosen ? contacts : center.data ? { forId: chosen, emails: center.data.contact_emails, whatsapp: center.data.whatsapp } : null;
  const patchDraft = (changes: Partial<{ emails: string[]; whatsapp: string }>) => {
    if (!draft) return;
    setContacts({ forId: chosen, emails: changes.emails ?? draft.emails, whatsapp: changes.whatsapp ?? draft.whatsapp });
  };

  const saveContacts = useMutation({
    mutationFn: () => workshopApi.updateCenterContacts(chosen, { contact_emails: normalizeEmails(draft?.emails ?? []), whatsapp: (draft?.whatsapp ?? "").trim() }),
    onSuccess: () => { notify.success("Contatos da oficina salvos."); setContacts(null); void center.refetch(); },
    onError: (error) => notify.errorText(osErrorMessage(error, "Não foi possível salvar os contatos.")),
  });

  const issue = useMutation({
    mutationFn: (kind: "issue" | "resend") => {
      const input = {
        service_center_id: chosen && chosen !== order.workshop_id ? chosen : undefined,
        emails: normalizeEmails(draft?.emails ?? []),
        send_email: sendEmail,
      };
      return kind === "issue" ? workshopApi.issueLink(order.id, input) : workshopApi.resendLink(order.id, input);
    },
    onSuccess: (result, kind) => {
      setIssued(result);
      setConfirm(null);
      notify.success(kind === "issue" ? "Link da oficina gerado." : "Link reenviado. O link anterior deixou de valer.");
      onChanged();
    },
    onError: (error) => { setConfirm(null); notify.errorText(osErrorMessage(error, "Não foi possível gerar o link.")); },
  });
  const cancel = useMutation({
    mutationFn: () => workshopApi.cancelLink(order.id),
    onSuccess: () => { setConfirm(null); setIssued(null); notify.success("Link da oficina cancelado."); onChanged(); },
    onError: (error) => { setConfirm(null); notify.errorText(osErrorMessage(error, "Não foi possível cancelar o link.")); },
  });

  const submit = (kind: "issue" | "resend") => {
    const found = issueLinkProblem({ hasWorkshop: Boolean(state.workshop_id || order.workshop_id), chosenId: chosen, emails: draft?.emails ?? [], sendEmail });
    setProblem(found);
    if (found) return;
    if (kind === "resend") setConfirm("resend");
    else issue.mutate("issue");
  };

  const emails = draft?.emails ?? [];
  const emailIssue = emailsProblem(emails);
  const dirty = center.data && draft ? contactsChanged(center.data, { emails, whatsapp: draft.whatsapp }) : false;
  const centerOptions = centers.data ?? [];

  return <section aria-label="Direcionamento da oficina" className="rounded-lg border p-4">
    <h3 className="text-sm font-semibold tracking-wide">DIRECIONAMENTO DA OFICINA</h3>
    <div className="mt-2 rounded-md bg-muted/30 p-3">
      <p className="text-sm font-medium">{state.headline}</p>
      {state.subline ? <p className="text-sm text-muted-foreground">{state.subline}</p> : null}
      {state.current?.status === "active" ? <p className="mt-1 text-xs text-muted-foreground">Vale até <time dateTime={state.current.expires_at}>{formatDateTime(state.current.expires_at)}</time>{state.current.token_last4 ? ` · final ${state.current.token_last4}` : ""}</p> : null}
    </div>

    {state.rows.length > 0 ? <div className="mt-3 overflow-x-auto"><table className="w-full text-left text-sm">
      <thead><tr className="text-xs text-muted-foreground"><th className="pr-4 py-1 font-medium">OFICINA</th><th className="pr-4 font-medium">STATUS</th><th className="pr-4 font-medium">ENVIADO EM</th><th className="font-medium">RESPONDIDO EM</th></tr></thead>
      <tbody>{state.rows.map((row) => <tr key={row.link_id} className="border-t">
        <td className="pr-4 py-1.5">{row.workshop_name}</td>
        <td className="pr-4">{row.status_label}</td>
        <td className="pr-4">{row.sent_at ? <time dateTime={row.sent_at}>{formatDateTime(row.sent_at)}</time> : "--"}</td>
        <td>{row.answered_at ? <time dateTime={row.answered_at}>{formatDateTime(row.answered_at)}</time> : "--"}</td>
      </tr>)}</tbody></table></div> : null}

    {issued ? <Alert className="mt-4" role="status">
      <AlertTitle>Copie o link agora</AlertTitle>
      <AlertDescription>
        <p>Por segurança, este endereço aparece só desta vez. Depois de fechar esta O.S., só dá para reenviar um link novo.</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Input readOnly aria-label="Endereço do link da oficina" className="min-w-0 flex-1 font-mono text-xs" value={issued.url} onFocus={(event) => event.currentTarget.select()} />
          <Button type="button" size="sm" onClick={() => {
            void navigator.clipboard.writeText(issued.url).then(() => notify.success("Link copiado."), () => notify.errorText("Não foi possível copiar. Selecione o endereço e copie à mão."));
          }}><Copy aria-hidden="true" />Copiar</Button>
        </div>
        <p className="mt-2 text-xs">{issued.email.requested
          ? (issued.email.sent_to && issued.email.sent_to.length > 0 ? `Enviado por e-mail para ${issued.email.sent_to.join(", ")}.` : `Não foi enviado por e-mail${issued.email.skipped_reason ? `: ${issued.email.skipped_reason}` : "."}`)
          : "Não foi enviado por e-mail."}</p>
      </AlertDescription>
    </Alert> : null}

    {action !== "none" ? <div className="mt-4 space-y-4 border-t pt-4">
      <div className="max-w-md">
        <Label htmlFor="ws-center">Oficina</Label>
        {centers.isPending ? <Skeleton className="mt-2 h-9 w-full" /> : <Select value={chosen || undefined} disabled={state.current?.status === "active"} onValueChange={(value) => { setChosen(value); setContacts(null); }}>
          <SelectTrigger id="ws-center" className="mt-2 w-full"><SelectValue placeholder="Escolha a oficina" /></SelectTrigger>
          <SelectContent>{centerOptions.map((option) => <SelectItem key={option.id} value={option.id}>{option.name}</SelectItem>)}</SelectContent>
        </Select>}
        {centers.error ? <p className="mt-1 text-xs text-status-fail" role="alert">Não foi possível carregar as oficinas. <Button type="button" variant="link" size="xs" onClick={() => void centers.refetch()}>Tentar novamente</Button></p> : null}
        {!centers.isPending && !centers.error && centerOptions.length === 0 ? <p className="mt-1 text-xs text-muted-foreground">Nenhuma oficina cadastrada. Cadastre uma em Serviços, “Nova oficina”.</p> : null}
      </div>

      {chosen ? center.isPending ? <Skeleton className="h-24 w-full" /> : center.error ? <ErrorState title="Não foi possível carregar os contatos da oficina" error={center.error} onRetry={() => void center.refetch()} /> : draft ? <div className="space-y-3 rounded-md border p-3">
        <p className="text-sm font-medium">Oficina selecionada: {center.data?.name}</p>
        <div>
          <Label htmlFor="ws-email-0">Emails de contato</Label>
          <ul className="mt-2 space-y-2">{(emails.length > 0 ? emails : [""]).map((email, index) => <li key={index} className="flex items-center gap-2">
            <Input id={`ws-email-${index}`} type="email" inputMode="email" autoComplete="off" aria-label={`E-mail de contato ${index + 1}`} className="max-w-sm" value={email} onChange={(event) => patchDraft({ emails: (emails.length > 0 ? emails : [""]).map((value, i) => i === index ? event.target.value : value) })} />
            <Button type="button" size="icon" variant="ghost" aria-label={`Tirar o e-mail ${index + 1}`} onClick={() => patchDraft({ emails: emails.filter((_, i) => i !== index) })}><X aria-hidden="true" /></Button>
          </li>)}</ul>
          <Button type="button" size="sm" variant="outline" className="mt-2" disabled={emails.length >= MAX_CONTACT_EMAILS} onClick={() => patchDraft({ emails: [...emails, ""] })}><Plus aria-hidden="true" />Adicionar email</Button>
        </div>
        <div className="max-w-sm">
          <Label htmlFor="ws-whatsapp">WhatsApp</Label>
          <Input id="ws-whatsapp" inputMode="tel" className="mt-2" placeholder="+55 (19) 99999-0000" value={draft.whatsapp} onChange={(event) => patchDraft({ whatsapp: event.target.value })} />
        </div>
        {emailIssue ? <p className="text-xs text-status-fail" role="alert">{emailIssue}</p> : null}
        {dirty ? <Button type="button" size="sm" variant="outline" disabled={saveContacts.isPending || Boolean(emailIssue)} onClick={() => saveContacts.mutate()}>{saveContacts.isPending ? "Salvando..." : "Salvar contatos na oficina"}</Button> : null}
      </div> : null : null}

      <div className="flex items-center gap-2"><Checkbox id="ws-send" checked={sendEmail} onCheckedChange={(checked) => setSendEmail(checked === true)} /><Label htmlFor="ws-send">Enviar o link por e-mail</Label></div>
      {problem ? <p className="text-sm text-status-fail" role="alert">{problem}</p> : null}
      <div className="flex flex-wrap gap-2">
        {action === "issue" ? <Button disabled={issue.isPending} onClick={() => submit("issue")}><Send aria-hidden="true" />{issue.isPending ? "Gerando..." : "Gerar link"}</Button> : <Button disabled={issue.isPending} onClick={() => submit("resend")}><Send aria-hidden="true" />Reenviar link</Button>}
        {canCancelLink(state, canOperate) ? <Button variant="outline" disabled={cancel.isPending} onClick={() => setConfirm("cancel")}>Cancelar link</Button> : null}
      </div>
    </div> : null}

    {state.current ? <p className="mt-3 text-xs text-muted-foreground">Situação do link atual: {LINK_STATUS_LABELS[state.current.status]}.</p> : null}

    <ConfirmDialog open={confirm === "resend"} onOpenChange={(open) => { if (!open) setConfirm(null); }} tone="default" title="Reenviar o link da oficina?" description="Será gerado um link novo e o anterior deixa de funcionar. O que a oficina já preencheu é mantido." confirmLabel="Reenviar link" pending={issue.isPending} onConfirm={() => issue.mutate("resend")} />
    <ConfirmDialog open={confirm === "cancel"} onOpenChange={(open) => { if (!open) setConfirm(null); }} title="Cancelar o link da oficina?" description="Quem tiver o link perde o acesso a esta O.S. Depois é preciso reenviar um link novo." confirmLabel="Cancelar link" pending={cancel.isPending} onConfirm={() => cancel.mutate()} />
  </section>;
}
