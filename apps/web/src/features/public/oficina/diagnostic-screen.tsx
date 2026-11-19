import { useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Input, Label } from "ui";
import { ErrorNote, FillCard } from "../form-fill/layout";
import { friendlyMessage, isWrongPhase, workshopPublicApi } from "./api";
import { FilePicker } from "./file-picker";
import {
  appointmentDraft, bannerTitle, buildDiagnosticBody, chooseOutcome, discountIssue, draftTotals, evidenceScope, markCompliant,
  patchAppointment, paymentTermIssue, QUOTE_SCOPE, submitSummary, validateDiagnostic, type Issue,
} from "./logic";
import { formatCents } from "./money";
import { RowsEditor } from "./rows-editor";
import type { DraftStatus, Session } from "./use-session";
import type { Outcome, PublicAppointment, PublicState } from "./types";

const OUTCOMES: { value: Outcome; label: string }[] = [
  { value: "compliant", label: "Conforme" },
  { value: "non_compliant", label: "Não conforme" },
  { value: "not_performed", label: "Não realizo" },
];

const DRAFT_TEXT: Record<DraftStatus, string> = {
  idle: "", saving: "Salvando o rascunho…", saved: "Rascunho salvo.", local: "Rascunho guardado só neste aparelho. Ele vai para o sistema quando a rede voltar.",
};

function EvidenceFromClient({ appointment }: { appointment: PublicAppointment }) {
  if (appointment.evidence.length === 0) return null;
  return <ul className="mt-3 flex flex-wrap gap-2" aria-label="Fotos enviadas pelo cliente">
    {appointment.evidence.map((file) => <li key={file.id}>
      {file.content_type.startsWith("image/")
        ? <a href={file.download_url} target="_blank" rel="noreferrer" className="block"><img src={file.download_url} alt={`Foto do problema: ${appointment.name}`} loading="lazy" referrerPolicy="no-referrer" className="size-20 rounded-lg border object-cover" /></a>
        : <a href={file.download_url} target="_blank" rel="noreferrer" className="text-base underline">{file.original_name || "Ver arquivo"}</a>}
    </li>)}
  </ul>;
}

function ProblemCard({ appointment, index, state, session, disabled }: { appointment: PublicAppointment; index: number; state: PublicState; session: Session; disabled: boolean }) {
  const entry = appointmentDraft(session.diagnostic, appointment.id);
  const flagged = appointment.items.filter((item) => item.flagged);
  return <FillCard className="mb-3" >
    <section id={`problem-${appointment.id}`} aria-labelledby={`problem-title-${appointment.id}`}>
      <p className="text-sm text-muted-foreground">Problema {index + 1}</p>
      <h3 id={`problem-title-${appointment.id}`} className="text-lg font-semibold leading-snug">{appointment.name}</h3>
      {appointment.complementary ? <p className="mt-1 text-sm text-muted-foreground">Problema que você encontrou</p> : null}
      {appointment.description ? <p className="mt-1 whitespace-pre-line text-base text-muted-foreground">{appointment.description}</p> : null}
      <EvidenceFromClient appointment={appointment} />
      {flagged.length > 0 ? <p role="note" className="mt-3 flex items-start gap-2 rounded-lg border border-status-warn p-3 text-base"><AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden="true" /><span>O cliente pediu ajuste em: {flagged.map((item) => item.description).join(", ")}.</span></p> : null}

      <div className="mt-4">
        <p className="mb-2 text-base font-medium">Registre fotos de evidência</p>
        <FilePicker uploads={session.uploads} scope={evidenceScope(appointment.id)} purpose="evidence" label="Adicionar foto" maxCount={state.limits.evidence_per_appointment} disabled={disabled} />
      </div>

      <fieldset className="mt-5" disabled={disabled}>
        <legend className="mb-2 text-base font-medium">Resultado deste problema</legend>
        <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label={`Resultado: ${appointment.name}`}>
          {OUTCOMES.map((option) => <Button key={option.value} type="button" role="radio" aria-checked={entry.outcome === option.value}
            variant={entry.outcome === option.value ? "default" : "outline"} className="h-14 text-base"
            onClick={() => session.setDiagnostic((current) => chooseOutcome(current, appointment.id, option.value))}>{option.label}</Button>)}
        </div>
      </fieldset>

      {entry.outcome === "non_compliant" ? <div className="mt-5">
        <p className="mb-2 text-base font-medium">Preencha cada problema</p>
        <RowsEditor idPrefix={`ap-${appointment.id}`} parts={entry.parts} services={entry.services} limits={state.limits} disabled={disabled}
          onChange={(next) => session.setDiagnostic((current) => patchAppointment(current, appointment.id, next))} />
      </div> : null}
      {entry.outcome === "not_performed" ? <p className="mt-3 text-base text-muted-foreground">Você avisou que não realiza este serviço.</p> : null}
      {entry.outcome === "compliant" ? <p className="mt-3 text-base text-muted-foreground">Nada a fazer neste problema.</p> : null}
    </section>
  </FillCard>;
}

function BulkCompliant({ appointments, session, disabled }: { appointments: PublicAppointment[]; session: Session; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const toggle = (id: string) => setPicked((list) => (list.includes(id) ? list.filter((other) => other !== id) : [...list, id]));
  return <>
    <Button type="button" variant="outline" className="h-12 w-full text-base" disabled={disabled} onClick={() => { setPicked([]); setOpen(true); }}>Marcar vários como conforme</Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>Marcar vários como conforme</DialogTitle><DialogDescription>Escolha os problemas em que não há nada a fazer.</DialogDescription></DialogHeader>
        <ul className="space-y-1">{appointments.map((appointment) => <li key={appointment.id}>
          <Label className="flex min-h-12 items-center gap-3 text-base font-normal"><Checkbox className="size-6" checked={picked.includes(appointment.id)} onCheckedChange={() => toggle(appointment.id)} />{appointment.name}</Label>
        </li>)}</ul>
        <div className="flex gap-3">
          <Button type="button" variant="outline" className="h-12 flex-1 text-base" onClick={() => setOpen(false)}>Cancelar</Button>
          <Button type="button" className="h-12 flex-1 text-base" disabled={picked.length === 0} onClick={() => { session.setDiagnostic((current) => markCompliant(current, picked)); setOpen(false); }}>Marcar como conforme</Button>
        </div>
      </DialogContent>
    </Dialog>
  </>;
}

function AnotherProblem({ token, disabled, onAdded }: { token: string; disabled: boolean; onAdded(appointment: PublicAppointment): void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const add = useMutation({
    mutationFn: () => workshopPublicApi.addAppointment(token, { name: name.trim(), description: description.trim() }),
    onSuccess: (appointment) => { onAdded(appointment); setName(""); setDescription(""); setOpen(false); },
  });
  return <FillCard className="mb-3">
    <h3 className="text-lg font-semibold">Encontrou outro problema?</h3>
    <p className="mt-1 text-base text-muted-foreground">Se viu algo além do que o cliente apontou, acrescente aqui para orçar também.</p>
    {open ? <form className="mt-4 space-y-3" onSubmit={(event) => { event.preventDefault(); if (name.trim()) add.mutate(); }}>
      <div><Label htmlFor="other-name" className="text-base">Qual é o problema?</Label><Input id="other-name" className="mt-1 h-12 text-base" maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></div>
      <div><Label htmlFor="other-desc" className="text-base">Detalhes (opcional)</Label><Input id="other-desc" className="mt-1 h-12 text-base" maxLength={1000} value={description} onChange={(event) => setDescription(event.target.value)} /></div>
      {add.error ? <ErrorNote>{friendlyMessage(add.error, "Não foi possível acrescentar o problema. Tente de novo.")}</ErrorNote> : null}
      <div className="flex gap-3">
        <Button type="button" variant="outline" className="h-12 flex-1 text-base" onClick={() => setOpen(false)}>Cancelar</Button>
        <Button type="submit" className="h-12 flex-1 text-base" disabled={!name.trim() || add.isPending}>{add.isPending ? "Acrescentando…" : "Acrescentar problema"}</Button>
      </div>
    </form> : <Button type="button" variant="outline" className="mt-3 h-12 w-full text-base" disabled={disabled} onClick={() => setOpen(true)}>Acrescentar outro problema</Button>}
  </FillCard>;
}

interface Props {
  token: string;
  state: PublicState;
  session: Session;
  /** Atualiza a tela com o que o servidor diz agora. */
  onRefresh(): void;
  onAppointmentAdded(appointment: PublicAppointment): void;
}

/** Fase "Diagnóstico": a oficina orça cada problema e envia. */
export function DiagnosticScreen({ token, state, session, onRefresh, onAppointmentAdded }: Props) {
  const requote = state.banner && (state.banner.kind === "requote_all" || state.banner.kind === "requote_items") ? state.banner : null;
  const [started, setStarted] = useState(() => session.restored || requote !== null);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<string>();
  const issuesRef = useRef<HTMLDivElement>(null);
  const ids = state.appointments.map((appointment) => appointment.id);
  const totals = draftTotals(session.diagnostic, ids);

  const submit = useMutation({
    mutationFn: () => workshopPublicApi.submitDiagnostic(token, buildDiagnosticBody(session.diagnostic, state.appointments,
      { quote: session.uploads.idsOf(QUOTE_SCOPE)[0] ?? "", evidence: (id) => session.uploads.idsOf(evidenceScope(id)) }, session.clientId("diagnostic"))),
    onSuccess: () => { session.forgetClientId("diagnostic"); session.discard(); setConfirming(false); onRefresh(); },
    onError: (error) => {
      setConfirming(false);
      if (isWrongPhase(error)) { onRefresh(); return; }
      setMessage(friendlyMessage(error));
    },
  });

  const start = () => {
    const found = validateDiagnostic(session.diagnostic, state.appointments, state.limits, session.uploads.busy);
    setMessage(undefined);
    setIssues(found);
    if (found.length > 0) {
      requestAnimationFrame(() => issuesRef.current?.focus());
      return;
    }
    setConfirming(true);
  };

  if (!started) {
    return <FillCard>
      <h2 className="text-xl font-semibold leading-snug">Esta é a sua Ordem de Serviço</h2>
      <p className="mt-2 text-base text-muted-foreground">Estes são os problemas que você precisa orçar:</p>
      <ul className="mt-3 list-disc space-y-1 pl-6 text-base">{state.appointments.map((appointment) => <li key={appointment.id}>{appointment.name}</li>)}</ul>
      <p className="mt-4 text-base text-muted-foreground">Para responder, clique em</p>
      <Button type="button" className="mt-2 h-14 w-full text-base font-semibold" onClick={() => setStarted(true)}>Começar orçamento</Button>
    </FillCard>;
  }

  const summary = submitSummary(session.diagnostic, ids);
  const blocked = submit.isPending;
  const discountError = discountIssue(session.diagnostic.discount);
  const termError = paymentTermIssue(session.diagnostic.paymentTerm);
  return <div>
    {requote ? <div role="status" className="mb-3 rounded-xl border border-status-warn bg-card p-4"><p className="text-lg font-semibold">{bannerTitle(requote)}</p>{requote.message ? <p className="mt-1 whitespace-pre-line text-base">{requote.message}</p> : null}</div> : null}
    {session.restored ? <p role="status" className="mb-3 rounded-xl border bg-card p-3 text-base">Recuperamos o que você já tinha preenchido.</p> : null}

    {state.appointments.length === 0 ? <FillCard className="mb-3"><h2 className="text-lg font-semibold">Nenhum problema listado</h2><p className="mt-2 text-sm text-muted-foreground">O cliente não listou problemas nesta Ordem de Serviço. Use “Acrescentar outro problema” para orçar o que você encontrou.</p></FillCard> : <FillCard className="mb-3"><h2 className="text-lg font-semibold">Preencha cada problema</h2><div className="mt-3"><BulkCompliant appointments={state.appointments} session={session} disabled={blocked} /></div></FillCard>}

    {state.appointments.map((appointment, index) => <ProblemCard key={appointment.id} appointment={appointment} index={index} state={state} session={session} disabled={blocked} />)}

    <AnotherProblem token={token} disabled={blocked || state.appointments.length >= state.limits.appointments} onAdded={onAppointmentAdded} />

    <FillCard className="mb-3">
      <h3 className="text-lg font-semibold">Já tem orçamento feito em outro sistema?</h3>
      <div className="mt-3"><FilePicker uploads={session.uploads} scope={QUOTE_SCOPE} purpose="quote" label="Anexar orçamento" maxCount={1} multiple={false} disabled={blocked} /></div>
    </FillCard>

    <FillCard className="mb-3">
      <h3 className="text-lg font-semibold">Condições do orçamento</h3>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="cond-discount" className="text-base">Desconto (%)</Label>
          <Input
            id="cond-discount"
            className="mt-1 h-12 text-base"
            inputMode="decimal"
            placeholder="0"
            disabled={blocked}
            aria-invalid={discountError !== null}
            aria-describedby={discountError ? "cond-discount-err" : undefined}
            value={session.diagnostic.discount}
            onChange={(event) => session.setDiagnostic((current) => ({ ...current, discount: event.target.value }))}
          />
          {discountError ? <p id="cond-discount-err" role="alert" className="mt-1 text-sm text-destructive">{discountError}</p> : null}
        </div>
        <div>
          <Label htmlFor="cond-term" className="text-base">Prazo de pagamento em dias</Label>
          <Input
            id="cond-term"
            className="mt-1 h-12 text-base"
            inputMode="numeric"
            placeholder="0"
            disabled={blocked}
            aria-invalid={termError !== null}
            aria-describedby={termError ? "cond-term-err" : undefined}
            value={session.diagnostic.paymentTerm}
            onChange={(event) => session.setDiagnostic((current) => ({ ...current, paymentTerm: event.target.value.replace(/\D/g, "").slice(0, 3) }))}
          />
          {termError ? <p id="cond-term-err" role="alert" className="mt-1 text-sm text-destructive">{termError}</p> : null}
        </div>
      </div>
    </FillCard>

    <FillCard className="mb-3">
      <h3 className="text-lg font-semibold">Pronto? Envie o diagnóstico</h3>
      <p className="mt-2 text-base">Total do orçamento: <strong className="font-mono text-lg">{formatCents(totals.net)}</strong></p>
      <p className="text-sm text-muted-foreground">Este valor é só uma prévia. O sistema confere o total ao receber.</p>
      {DRAFT_TEXT[session.draftStatus] ? <p role="status" className="mt-2 text-sm text-muted-foreground">{DRAFT_TEXT[session.draftStatus]}</p> : null}
      {issues.length > 0 ? <div ref={issuesRef} tabIndex={-1} role="alert" className="mt-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-base text-destructive outline-none">
        <p className="font-semibold">Falta ajustar:</p>
        <ul className="mt-1 list-disc space-y-1 pl-5">{issues.map((issue, index) => <li key={index}>{issue.message}</li>)}</ul>
      </div> : null}
      {message ? <ErrorNote>{message}</ErrorNote> : null}
      <Button type="button" className="mt-4 h-14 w-full text-base font-semibold" disabled={blocked || discountError !== null || termError !== null} onClick={start}>Salvar e enviar diagnóstico</Button>
    </FillCard>

    <Dialog open={confirming} onOpenChange={(open) => { if (!open && !submit.isPending) setConfirming(false); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Enviar o diagnóstico?</DialogTitle><DialogDescription>Depois de enviar, o cliente analisa o orçamento e você não poderá mudar.</DialogDescription></DialogHeader>
        <ul className="space-y-1 text-base">
          <li>Conforme: {summary.compliant}</li>
          <li>Não conforme: {summary.nonCompliant} ({summary.parts} {summary.parts === 1 ? "peça" : "peças"}, {summary.services} {summary.services === 1 ? "serviço" : "serviços"})</li>
          <li>Não realizo: {summary.notPerformed}</li>
        </ul>
        <p className="text-lg">Total: <strong className="font-mono">{summary.total}</strong></p>
        <div className="flex gap-3">
          <Button type="button" variant="outline" className="h-12 flex-1 text-base" disabled={submit.isPending} onClick={() => setConfirming(false)}>Voltar</Button>
          <Button type="button" className="h-12 flex-1 text-base" disabled={submit.isPending} onClick={() => submit.mutate()}>{submit.isPending ? "Enviando diagnóstico…" : "Confirmar e enviar"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  </div>;
}
