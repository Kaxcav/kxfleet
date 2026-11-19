import { useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Input, Label } from "ui";
import { ErrorNote, FillCard } from "../form-fill/layout";
import { friendlyMessage, isWrongPhase, workshopPublicApi } from "./api";
import { FilePicker } from "./file-picker";
import { FinalizeSection } from "./finalize-section";
import {
  applyExecuted, approvedGroups, bannerTitle, buildComplementaryBody, complementaryTotal, discountIssue, emptyComplementary,
  executionProgress, notExecutedReasonIssue, paymentTermIssue, validateComplementary, type Issue,
} from "./logic";
import { formatCents, reaisToCents } from "./money";
import { RowsEditor } from "./rows-editor";
import type { PublicItem, PublicState } from "./types";
import type { Session } from "./use-session";

interface Props {
  token: string;
  state: PublicState;
  session: Session;
  patchState(update: (current: PublicState) => PublicState): void;
  onRefresh(): void;
}

function ItemRow({ token, item, session, onItem, onWrongPhase }: { token: string; item: PublicItem; session: Session; onItem(item: PublicItem, execution: PublicState["execution"]): void; onWrongPhase(): void }) {
  const scope = `execution:${item.id}`;
  const linked = useRef(new Set<string>());
  const [message, setMessage] = useState<string>();
  const [editingReason, setEditingReason] = useState(false);
  const [reasonText, setReasonText] = useState(item.not_executed_reason ?? "");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const mark = useMutation({
    mutationFn: (input: { executed: boolean; evidence?: string; notExecuted?: boolean; reason?: string }) =>
      workshopPublicApi.markExecuted(
        token,
        item.id,
        input.executed,
        input.evidence,
        input.notExecuted ? { notExecuted: true, reason: input.reason } : undefined,
      ),
    onSuccess: (result) => {
      setMessage(undefined);
      setEditingReason(false);
      setReasonError(null);
      onItem(result.item, result.execution);
    },
    onError: (error) => { if (isWrongPhase(error)) onWrongPhase(); else setMessage(friendlyMessage(error)); },
  });
  const file = session.uploads.filesOf(scope).find((candidate) => candidate.status === "done" && candidate.uploadId);

  // A foto do serviço, depois de enviada, é ligada ao item (e o item fica marcado como executado).
  useEffect(() => {
    const uploadId = file?.uploadId;
    if (!uploadId || linked.current.has(uploadId)) return;
    linked.current.add(uploadId);
    mark.mutate({ executed: true, evidence: uploadId }, { onSuccess: () => session.uploads.clearScope(scope) });
  }, [file?.uploadId, mark, scope, session.uploads]);

  const saveNotExecuted = () => {
    const issue = notExecutedReasonIssue(reasonText);
    if (issue) {
      setReasonError(issue);
      return;
    }
    mark.mutate({ executed: false, notExecuted: true, reason: reasonText.trim() });
  };

  const label = `${item.kind === "part" ? `${item.quantity} × ` : ""}${item.description}${item.brand ? ` (${item.brand})` : ""}`;
  return <li className="rounded-xl border bg-background p-3">
    <Label className="flex min-h-12 items-start gap-3 text-base font-normal">
      <Checkbox className="mt-0.5 size-7" checked={item.executed} disabled={mark.isPending} onCheckedChange={(checked) => mark.mutate({ executed: checked === true })} />
      <span className="min-w-0 flex-1 break-words">{label}<span className="block text-sm text-muted-foreground">{item.kind === "part" ? "Peça" : "Serviço"} · {item.no_charge ? "Sem custo" : formatCents(reaisToCents(item.net_total))}</span></span>
    </Label>
    {item.not_executed && !editingReason ? <div className="mt-2 rounded-lg border border-muted-foreground/30 bg-muted/50 p-3 text-sm">
      <p className="font-medium">Não executado: <span className="font-normal">{item.not_executed_reason}</span></p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" disabled={mark.isPending} onClick={() => { setReasonText(item.not_executed_reason ?? ""); setReasonError(null); setEditingReason(true); }}>Alterar motivo</Button>
        <Button type="button" variant="ghost" size="sm" disabled={mark.isPending} onClick={() => mark.mutate({ executed: false })}>Desmarcar</Button>
      </div>
    </div> : null}
    {!item.executed && !item.not_executed && !editingReason ? <div className="mt-2">
      <Button type="button" variant="outline" className="h-11 text-base" disabled={mark.isPending} onClick={() => { setReasonText(""); setReasonError(null); setEditingReason(true); }}>Não executado</Button>
    </div> : null}
    {editingReason ? <div className="mt-3 rounded-lg border p-3">
      <Label htmlFor={`not-exec-${item.id}`} className="text-base">Motivo de não ter executado</Label>
      <Input
        id={`not-exec-${item.id}`}
        className="mt-1 h-12 text-base"
        maxLength={200}
        placeholder="Ex.: peça indisponível ou serviço dispensado"
        aria-invalid={reasonError !== null}
        value={reasonText}
        onChange={(event) => { setReasonText(event.target.value); if (reasonError) setReasonError(null); }}
      />
      {reasonError ? <p role="alert" className="mt-1 text-sm text-destructive">{reasonError}</p> : null}
      <div className="mt-3 flex gap-2">
        <Button type="button" variant="outline" className="h-11 flex-1 text-base" disabled={mark.isPending} onClick={() => { setEditingReason(false); setReasonError(null); }}>Cancelar</Button>
        <Button type="button" className="h-11 flex-1 text-base" disabled={mark.isPending} onClick={saveNotExecuted}>{mark.isPending ? "Salvando…" : "Confirmar motivo"}</Button>
      </div>
    </div> : null}
    {item.execution_evidence ? <p className="mt-2 text-base">
      <a className="underline" href={item.execution_evidence.download_url} target="_blank" rel="noreferrer">Ver a foto registrada</a>
    </p> : null}
    {!item.not_executed ? <div className="mt-3">
      <p className="mb-2 text-base font-medium">Registre o serviço com foto</p>
      <FilePicker uploads={session.uploads} scope={scope} purpose="execution" label={item.execution_evidence ? "Trocar a foto" : "Adicionar foto"} maxCount={1} multiple={false} disabled={mark.isPending} />
    </div> : null}
    {message ? <ErrorNote>{message}</ErrorNote> : null}
  </li>;
}

function ComplementaryDialog({ token, state, session, open, onOpenChange, onSent, onWrongPhase }: {
  token: string; state: PublicState; session: Session; open: boolean; onOpenChange(open: boolean): void; onSent(): void; onWrongPhase(): void;
}) {
  const [fallback] = useState(() => emptyComplementary());
  const draft = session.complementary ?? fallback;
  const [issues, setIssues] = useState<Issue[]>([]);
  const send = useMutation({
    mutationFn: () => workshopPublicApi.submitComplementary(token, buildComplementaryBody(draft, session.uploads.idsOf("comp-evidence"), "", session.clientId("complementary"))),
    onSuccess: () => { session.forgetClientId("complementary"); session.setComplementary(null); session.uploads.clearScope("comp-evidence"); onOpenChange(false); onSent(); },
    onError: (error) => { if (isWrongPhase(error)) { onOpenChange(false); onWrongPhase(); } },
  });
  const patch = (change: Partial<typeof draft>) => session.setComplementary({ ...draft, ...change });
  const discountError = discountIssue(draft.discount);
  const termError = paymentTermIssue(draft.paymentTerm);
  const submit = () => {
    const found = validateComplementary(draft, state.limits, session.uploads.busy);
    setIssues(found);
    if (found.length === 0) send.mutate();
  };
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[92dvh] overflow-y-auto">
      <DialogHeader><DialogTitle>Apontamento complementar</DialogTitle><DialogDescription>Encontrou algo a mais durante o serviço? Envie o orçamento deste problema para o cliente aprovar. A execução fica parada até ele responder.</DialogDescription></DialogHeader>
      <div className="space-y-4">
        <div><Label htmlFor="comp-name" className="text-base">Qual é o problema?</Label><Input id="comp-name" className="mt-1 h-12 text-base" maxLength={state.limits.name} value={draft.name} onChange={(event) => patch({ name: event.target.value })} /></div>
        <div><Label htmlFor="comp-desc" className="text-base">Detalhes (opcional)</Label><Input id="comp-desc" className="mt-1 h-12 text-base" maxLength={1000} value={draft.description} onChange={(event) => patch({ description: event.target.value })} /></div>
        <div><p className="mb-2 text-base font-medium">Registre fotos de evidência</p><FilePicker uploads={session.uploads} scope="comp-evidence" purpose="evidence" label="Adicionar foto" maxCount={state.limits.evidence_per_appointment} /></div>
        <RowsEditor idPrefix="comp" parts={draft.parts} services={draft.services} limits={state.limits} onChange={(next) => patch(next)} />
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="comp-discount" className="text-base">Desconto (%)</Label>
            <Input
              id="comp-discount"
              className="mt-1 h-12 text-base"
              inputMode="decimal"
              placeholder="0"
              aria-invalid={discountError !== null}
              aria-describedby={discountError ? "comp-discount-err" : undefined}
              value={draft.discount}
              onChange={(event) => patch({ discount: event.target.value })}
            />
            {discountError ? <p id="comp-discount-err" role="alert" className="mt-1 text-sm text-destructive">{discountError}</p> : null}
          </div>
          <div>
            <Label htmlFor="comp-term" className="text-base">Prazo de pagamento em dias</Label>
            <Input
              id="comp-term"
              className="mt-1 h-12 text-base"
              inputMode="numeric"
              placeholder="0"
              aria-invalid={termError !== null}
              aria-describedby={termError ? "comp-term-err" : undefined}
              value={draft.paymentTerm}
              onChange={(event) => patch({ paymentTerm: event.target.value.replace(/\D/g, "").slice(0, 3) })}
            />
            {termError ? <p id="comp-term-err" role="alert" className="mt-1 text-sm text-destructive">{termError}</p> : null}
          </div>
        </div>
        <p className="text-base">Total: <strong className="font-mono">{formatCents(complementaryTotal(draft))}</strong> <span className="text-sm text-muted-foreground">(prévia)</span></p>
        {issues.length > 0 ? <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-base text-destructive"><ul className="list-disc space-y-1 pl-5">{issues.map((issue, index) => <li key={index}>{issue.message}</li>)}</ul></div> : null}
        {send.error && !isWrongPhase(send.error) ? <ErrorNote>{friendlyMessage(send.error)}</ErrorNote> : null}
        <div className="flex gap-3">
          <Button type="button" variant="outline" className="h-12 flex-1 text-base" disabled={send.isPending} onClick={() => onOpenChange(false)}>Fechar</Button>
          <Button type="button" className="h-12 flex-[2] text-base" disabled={send.isPending || discountError !== null || termError !== null} onClick={submit}>{send.isPending ? "Enviando…" : "Enviar complementar para aprovação"}</Button>
        </div>
      </div>
    </DialogContent>
  </Dialog>;
}

/** Fase "Execução": marcar cada item, foto do serviço, complementar e, ao fim, finalizar. */
export function ExecutionScreen({ token, state, session, patchState, onRefresh }: Props) {
  const [step, setStep] = useState<"run" | "finish">("run");
  const [complementaryOpen, setComplementaryOpen] = useState(false);
  const [message, setMessage] = useState<string>();
  const groups = approvedGroups(state.appointments);
  const progress = executionProgress(state.execution);
  const markAll = useMutation({
    mutationFn: () => workshopPublicApi.markAll(token),
    onSuccess: () => { setMessage(undefined); onRefresh(); },
    onError: (error) => { if (isWrongPhase(error)) onRefresh(); else setMessage(friendlyMessage(error)); },
  });
  const onItem = (item: PublicItem, execution: PublicState["execution"]) => { if (execution) patchState((current) => applyExecuted(current, item, execution)); };

  if (step === "finish") {
    return <FinalizeSection token={token} state={state} session={session} onBack={() => setStep("run")} onRefresh={onRefresh} />;
  }
  return <div>
    {state.banner && state.banner.kind === "complementary_pending" ? <div role="status" className="mb-3 rounded-xl border bg-card p-4 text-lg font-semibold">{bannerTitle(state.banner)}</div> : null}
    <FillCard className="mb-3">
      <h2 className="text-xl font-semibold leading-snug">Marque cada item conforme executar</h2>
      <p role="status" className="mt-1 text-base text-muted-foreground">{progress.label}</p>
      <Button type="button" variant="outline" className="mt-3 h-12 w-full text-base" disabled={markAll.isPending || progress.complete || progress.total === 0} onClick={() => markAll.mutate()}>{markAll.isPending ? "Marcando…" : "Marcar todos como executados"}</Button>
      {message ? <ErrorNote>{message}</ErrorNote> : null}
    </FillCard>

    {groups.length === 0 ? <FillCard className="mb-3"><p className="text-base text-muted-foreground">O cliente não aprovou nenhum item para executar. Você pode finalizar o atendimento.</p></FillCard> : groups.map((group) => <FillCard key={group.appointment.id} className="mb-3">
      <h3 className="text-lg font-semibold leading-snug">{group.appointment.name}</h3>
      <ul className="mt-3 space-y-3">{group.items.map((item) => <ItemRow key={item.id} token={token} item={item} session={session} onItem={onItem} onWrongPhase={onRefresh} />)}</ul>
    </FillCard>)}

    <FillCard className="mb-3">
      <Button type="button" variant="outline" className="h-12 w-full text-base" onClick={() => setComplementaryOpen(true)}>+ Apontamento complementar</Button>
    </FillCard>
    {!progress.canFinalize ? <p role="status" className="mb-2 rounded-xl border bg-card p-3 text-center text-base text-muted-foreground">{progress.pendingLabel}</p> : null}
    <Button type="button" className="mb-3 h-14 w-full text-base font-semibold" disabled={!progress.canFinalize} title={!progress.canFinalize ? progress.pendingLabel : undefined} onClick={() => setStep("finish")}>Finalizar serviços</Button>

    <ComplementaryDialog token={token} state={state} session={session} open={complementaryOpen} onOpenChange={setComplementaryOpen} onSent={onRefresh} onWrongPhase={onRefresh} />
  </div>;
}
