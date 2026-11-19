import { useRef, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { Button } from "ui";
import { SignaturePad, type SignatureHandle } from "./fields/signature-pad";
import { previewRows, UNANSWERED_TEXT, unsupportedItems } from "./flow";
import { BIG_BUTTON, ErrorNote, FillCard, MessageScreen } from "./layout";
import { TERMINAL_TEXTS } from "./link-state";
import { pathAnswersOf } from "./path";
import { ActionBar, QuestionHead } from "./question-screen";
import type { SubmitFailure } from "./submit-outcome";
import type { FormItem, PublicReadyForm, SubmitResult } from "./types";
import type { FillSession } from "./use-fill-session";

/** Introdução e conclusão: telas de apresentação (imagem, título, descrição), sem resposta. */
export function PresentationScreen({ item, session }: { item: FormItem; session: FillSession }) {
  return <FillCard>
    <QuestionHead item={item} focusKey={item.code} />
    <ActionBar canGoBack={session.canGoBack} onBack={session.back} onConfirm={() => session.confirm(item)} />
  </FillCard>;
}

/** Pré-visualização: as questões do caminho, numeradas; tocar numa linha reabre a questão. */
export function PreviewScreen({ item, form, session }: { item: FormItem; form: PublicReadyForm; session: FillSession }) {
  const rows = previewRows(form.form.schema, session.answers, session.uploads.files, item.code);
  return <FillCard>
    <QuestionHead item={item} focusKey={item.code} />
    <ol className="mt-4 divide-y rounded-xl border">
      {rows.map((row) => <li key={row.code}>
        <button type="button" className="flex w-full items-start gap-3 p-3 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60" onClick={() => session.openFromPreview(row.code, item.code)}>
          <span className="font-mono text-base text-muted-foreground">{row.number}</span>
          <span className="min-w-0 flex-1">
            <span className="block break-words text-base font-medium">{row.title}{row.required ? <span aria-hidden="true"> *</span> : null}</span>
            <span className={`block break-words text-base ${row.summary.answered ? "text-muted-foreground" : "text-status-fail"}`}>{row.summary.answered ? row.summary.text : UNANSWERED_TEXT}</span>
          </span>
        </button>
      </li>)}
    </ol>
    <ActionBar canGoBack={session.canGoBack} onBack={session.back} onConfirm={() => session.confirm(item)} />
  </FillCard>;
}

/** Assinatura final de quem respondeu (quando o formulário a exige). */
export function SignatureScreen({ session }: { session: FillSession }) {
  const sigRef = useRef<SignatureHandle>(null);
  const [error, setError] = useState<string>();
  const existing = session.uploads.files.find((file) => file.itemCode === null);
  const flush = async (): Promise<boolean> => {
    const problem = await sigRef.current?.flush();
    setError(problem);
    return problem === undefined;
  };
  return <FillCard>
    <div><h2 tabIndex={-1} ref={(node) => node?.focus()} className="text-xl font-semibold leading-snug outline-none">Assinatura de quem respondeu<span aria-hidden="true"> *</span><span className="sr-only"> (obrigatória)</span></h2>
      <p className="mt-2 text-base text-muted-foreground">Assine para confirmar as respostas.</p></div>
    <div className="mt-5"><SignaturePad uploads={session.uploads} handleRef={sigRef} existing={existing} /></div>
    {error ?? session.stepError ? <ErrorNote>{error ?? session.stepError}</ErrorNote> : null}
    <ActionBar canGoBack={session.canGoBack} onBack={() => void flush().then((ok) => { if (ok) session.back(); })} onConfirm={() => void flush().then((ok) => { if (ok) session.confirmSignature(); })} />
  </FillCard>;
}

function failureNote(failure: SubmitFailure): string | undefined {
  switch (failure.kind) {
    case "validation":
    case "retry":
    case "unavailable":
      return failure.message;
    default:
      return undefined;
  }
}

/** Tela final sintética: confirma e envia. */
export function FinalScreen({ form, session }: { form: PublicReadyForm; session: FillSession }) {
  const sending = session.submit.status === "sending";
  const failure = session.submit.status === "failed" ? session.submit.failure : undefined;
  const busy = session.uploads.busy;
  const skipped = unsupportedItems(form.form.schema, pathAnswersOf(session.answers));
  const note = failure ? failureNote(failure) : undefined;
  const itemCode = failure?.kind === "validation" ? failure.itemCode : undefined;
  return <FillCard>
    <h2 tabIndex={-1} ref={(node) => node?.focus()} className="text-2xl font-semibold leading-tight outline-none">Confira e finalize o formulário</h2>
    <p className="mt-3 whitespace-pre-line text-base leading-relaxed text-muted-foreground">{"Para confirmar, finalize e envie o formulário abaixo.\nSe deseja alterar alguma resposta, clique em voltar."}</p>
    {skipped.length > 0 ? <p role="status" className="mt-4 rounded-lg bg-muted p-3 text-base">
      {skipped.length === 1 ? "Uma questão deste formulário não pode ser respondida por aqui e foi pulada: " : `${skipped.length} questões deste formulário não podem ser respondidas por aqui e foram puladas: `}
      {skipped.map((item) => `“${item.label}”`).join(", ")}.
    </p> : null}
    {busy ? <p role="status" className="mt-4 rounded-lg bg-muted p-3 text-base">Ainda há arquivo sendo enviado. Espere terminar para finalizar.</p> : null}
    {sending ? <p role="status" className="mt-4 text-lg font-medium">O formulário está sendo enviado...</p> : null}
    {note ? <ErrorNote>{note}</ErrorNote> : null}
    {itemCode ? <Button type="button" variant="outline" className="mt-3 h-14 w-full text-base" onClick={() => { session.dismissFailure(); session.goTo(itemCode); }}>Corrigir a questão</Button> : null}
    <div className="mt-6 flex gap-3">
      <Button type="button" variant="outline" className={`${BIG_BUTTON} flex-1`} disabled={sending} onClick={() => { session.dismissFailure(); session.back(); }}>Voltar</Button>
      <Button type="button" className={`${BIG_BUTTON} flex-[2]`} disabled={sending || busy} onClick={session.send}>
        <span className="hidden sm:inline">{failure?.kind === "retry" ? "Tentar enviar de novo" : "Finalizar formulário"}</span>
        <span className="sm:hidden">{failure?.kind === "retry" ? "Tentar de novo" : "Finalizar"}</span>
      </Button>
    </div>
  </FillCard>;
}

/** Depois do envio aceito. */
export function SentScreen({ result }: { result: SubmitResult }) {
  const code = result.protocol.replaceAll("-", "").slice(-8).toUpperCase();
  return <MessageScreen tone="ok" title="Formulário enviado com sucesso!" message={`Obrigado por responder. Pode fechar esta página.\nProtocolo: ${code}`} />;
}

export function AlreadyAnsweredScreen() {
  return <MessageScreen tone="ok" title={TERMINAL_TEXTS.answered.title} message={TERMINAL_TEXTS.answered.message} />;
}

export function RestoredNotice({ lostFiles, onClose }: { lostFiles: number; onClose(): void }) {
  return <div role="status" className="mb-3 flex items-start gap-3 rounded-xl border bg-card p-3 text-base shadow-sm">
    <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-status-ok" aria-hidden="true" />
    <p className="flex-1">Recuperamos o que você já tinha preenchido.{lostFiles > 0 ? ` ${lostFiles === 1 ? "1 arquivo não tinha terminado de enviar" : `${lostFiles} arquivos não tinham terminado de enviar`}: anexe de novo.` : ""}</p>
    <Button type="button" variant="ghost" size="sm" className="h-10" onClick={onClose}>Entendi</Button>
  </div>;
}
