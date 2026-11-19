import { useState } from "react";
import { Progress } from "ui";
import { CodeGate } from "./code-gate";
import { sectionFlows } from "./flow";
import { FillShell, MessageScreen, TerminalScreen } from "./layout";
import { TERMINAL_TEXTS } from "./link-state";
import { flattenItems, pathAnswersOf } from "./path";
import { QuestionScreen } from "./question-screen";
import { AlreadyAnsweredScreen, FinalScreen, PresentationScreen, PreviewScreen, RestoredNotice, SentScreen, SignatureScreen } from "./screens";
import { SectionScreen } from "./section-screen";
import { StartScreen } from "./start-screen";
import type { PublicReadyForm } from "./types";
import { useFillSession, type FillSession } from "./use-fill-session";

interface Props {
  token: string;
  form: PublicReadyForm;
  /** E-mail mascarado do destinatário, quando o link exige código. */
  hint: string;
  receiptLost: boolean;
  getReceipt(): string | undefined;
  onReceiptLost(): void;
  onVerified(receipt: string): void;
}

function ProgressBar({ percent }: { percent: number }) {
  return <div className="mb-3 flex items-center gap-3">
    <Progress value={percent} aria-label="Progresso do formulário" className="h-3 flex-1" />
    <span className="w-12 text-right font-mono text-base tabular-nums">{percent}%</span>
  </div>;
}

function CurrentStep({ form, session }: { form: PublicReadyForm; session: FillSession }) {
  const { step } = session;
  if (step.kind === "signature") return <SignatureScreen session={session} />;
  if (step.kind === "section") {
    const flows = sectionFlows(form.form.schema, pathAnswersOf(session.answers));
    const active = flows.find((entry) => entry.section.code === step.code) ?? flows[0];
    if (active) {
      return <SectionScreen key={active.section.code} section={active.section} items={active.items} form={form} session={session} />;
    }
    return <FinalScreen form={form} session={session} />;
  }
  if (step.kind === "item") {
    const item = flattenItems(form.form.schema).find((entry) => entry.item.code === step.code)?.item;
    if (item?.type === "preview") return <PreviewScreen key={item.code} item={item} form={form} session={session} />;
    if (item?.type === "intro" || item?.type === "conclusion") return <PresentationScreen key={item.code} item={item} session={session} />;
    if (item) return <QuestionScreen key={item.code} item={item} session={session} />;
  }
  return <FinalScreen form={form} session={session} />;
}

/** O formulário pronto para preencher: início, uma questão por tela, tela final e envio. */
export function ReadyFill({ token, form, hint, receiptLost, getReceipt, onReceiptLost, onVerified }: Props) {
  const session = useFillSession({ token, form, getReceipt, onReceiptLost });
  const [showRestored, setShowRestored] = useState(session.restored);
  const { submit } = session;

  if (receiptLost) return <FillShell company={form.company}><CodeGate token={token} hint={hint} onVerified={onVerified} /></FillShell>;
  if (submit.status === "sent") return <FillShell company={form.company}><SentScreen result={submit.result} /></FillShell>;
  if (submit.status === "failed") {
    const { failure } = submit;
    if (failure.kind === "already_answered") return <FillShell company={form.company}><AlreadyAnsweredScreen /></FillShell>;
    if (failure.kind === "disabled") return <FillShell company={form.company}><TerminalScreen view={{ kind: "terminal", situation: "disabled", ...TERMINAL_TEXTS.disabled }} /></FillShell>;
    if (failure.kind === "unavailable") return <FillShell company={form.company}><MessageScreen title="Este link não está mais disponível" message={failure.message} /></FillShell>;
  }
  return <FillShell company={form.company}>
    {session.started ? <>
      {showRestored ? <RestoredNotice lostFiles={session.lostFiles} onClose={() => setShowRestored(false)} /> : null}
      <ProgressBar percent={session.progress} />
      <CurrentStep form={form} session={session} />
    </> : <StartScreen form={form} session={session} />}
  </FillShell>;
}
