import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button, Checkbox, Input, Label } from "ui";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { ErrorNote, FillCard } from "../form-fill/layout";
import { friendlyMessage, isWrongPhase, workshopPublicApi, WorkshopApiError } from "./api";
import { FilePicker } from "./file-picker";
import { buildFinalizeBody, executionProgress, needsIncompleteConfirm, validateFinalize, type Issue } from "./logic";
import { SIGNATURE_SCOPE, SignatureBox } from "./signature-box";
import type { PublicState } from "./types";
import type { Session } from "./use-session";

/** Texto do erro de finalização que o servidor distingue pelo `code`. */
function finalizeMessage(error: unknown): string {
  if (error instanceof WorkshopApiError) {
    if (error.code === "nf_parts_required") return "Anexe a NF de Peças da oficina.";
    if (error.code === "nf_services_required") return "Anexe a NF de Serviços.";
  }
  return friendlyMessage(error);
}

interface Props { token: string; state: PublicState; session: Session; onBack(): void; onRefresh(): void }

/** Finalizar serviços: notas fiscais, assinatura do responsável e conciliação. */
export function FinalizeSection({ token, state, session, onBack, onRefresh }: Props) {
  const { uploads } = session;
  const [issues, setIssues] = useState<Issue[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<string>();
  const summary = state.execution;
  const progress = executionProgress(summary);

  const input = () => ({
    summary,
    signerName: session.signerName,
    signatureId: uploads.idsOf(SIGNATURE_SCOPE)[0] ?? "",
    nfPartsIds: uploads.idsOf("nf_parts"),
    nfServicesIds: uploads.idsOf("nf_services"),
    uploadsBusy: uploads.busy,
  });

  const finalize = useMutation({
    mutationFn: (confirmIncomplete: boolean) => workshopPublicApi.finalize(token, buildFinalizeBody({
      ...input(), boletoIds: uploads.idsOf("boleto"), conciliateLater: session.conciliateLater, confirmIncomplete, clientId: session.clientId("finalize"),
    })),
    onSuccess: () => { session.forgetClientId("finalize"); session.discard(); setConfirming(false); onRefresh(); },
    onError: (error) => {
      setConfirming(false);
      if (isWrongPhase(error)) { onRefresh(); return; }
      if (error instanceof WorkshopApiError && error.code === "incomplete_execution") { setConfirming(true); return; }
      setMessage(finalizeMessage(error));
    },
  });

  const start = () => {
    const found = validateFinalize(input());
    setIssues(found);
    setMessage(undefined);
    if (found.length > 0) return;
    if (needsIncompleteConfirm(summary)) setConfirming(true);
    else finalize.mutate(false);
  };

  return <div>
    <FillCard className="mb-3">
      <h2 className="text-xl font-semibold leading-snug">Finalizar serviços</h2>
      <p className="mt-1 text-base text-muted-foreground">{progress.label}</p>
    </FillCard>

    <FillCard className="mb-3">
      <h3 className="text-lg font-semibold">NOTAS FISCAIS DA OFICINA</h3>
      <div className="mt-3 space-y-4">
        <FilePicker uploads={uploads} scope="nf_parts" purpose="nf_parts" label="Anexar NF de Peças da oficina" required={summary?.nf_parts_required} />
        <FilePicker uploads={uploads} scope="nf_services" purpose="nf_services" label="Anexar NF de Serviços" required={summary?.nf_services_required} />
        <FilePicker uploads={uploads} scope="boleto" purpose="boleto" label="Anexar boleto (opcional)" />
      </div>
      {summary && (summary.nf_parts_required || summary.nf_services_required) ? <p className="mt-3 text-sm text-muted-foreground">
        {summary.nf_parts_required && summary.nf_services_required ? "A NF de Peças e a NF de Serviços são obrigatórias, pois há valor aprovado nas duas." : summary.nf_parts_required ? "A NF de Peças é obrigatória, pois há valor aprovado em peças." : "A NF de Serviços é obrigatória, pois há valor aprovado em serviços."}
      </p> : null}
    </FillCard>

    <FillCard className="mb-3">
      <h3 className="text-lg font-semibold">Assinatura do responsável</h3>
      <div className="mt-3"><Label htmlFor="signer-name" className="text-base">Nome de quem assina</Label>
        <Input id="signer-name" className="mt-1 h-12 text-base" autoComplete="name" maxLength={120} value={session.signerName} onChange={(event) => session.setSignerName(event.target.value)} /></div>
      <div className="mt-4"><SignatureBox uploads={uploads} /></div>
    </FillCard>

    <FillCard className="mb-3">
      <Label className="flex min-h-12 items-center gap-3 text-base font-normal"><Checkbox className="size-6" checked={session.conciliateLater} onCheckedChange={(checked) => session.setConciliateLater(checked === true)} />Conciliar depois</Label>
      {issues.length > 0 ? <div role="alert" className="mt-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-base text-destructive"><p className="font-semibold">Falta ajustar:</p><ul className="mt-1 list-disc space-y-1 pl-5">{issues.map((issue, index) => <li key={index}>{issue.message}</li>)}</ul></div> : null}
      {message ? <ErrorNote>{message}</ErrorNote> : null}
      <div className="mt-4 flex gap-3">
        <Button type="button" variant="outline" className="h-14 flex-1 text-base" disabled={finalize.isPending} onClick={onBack}>Voltar</Button>
        <Button type="button" className="h-14 flex-[2] text-base font-semibold" disabled={finalize.isPending} onClick={start}>{finalize.isPending ? "Finalizando…" : "Finalizar serviços"}</Button>
      </div>
    </FillCard>

    <ConfirmDialog open={confirming} onOpenChange={(open) => { if (!open && !finalize.isPending) { setConfirming(false); onBack(); } }} tone="default"
      title="Finalizar sem marcar tudo?" description={`Ainda há itens aprovados sem marcação (${progress.done} de ${progress.total} executados). Se finalizar assim, o cliente verá que a execução ficou incompleta.`}
      confirmLabel="Finalizar assim mesmo" cancelLabel="Voltar e marcar" pending={finalize.isPending} onConfirm={() => finalize.mutate(true)} />
  </div>;
}
