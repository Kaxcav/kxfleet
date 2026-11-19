import { newUuid } from "./uuid";
import { useEffect, useMemo, useRef, useState } from "react";
import { formLinkApi } from "./api";
import { AUTO_ADVANCE_DELAY_MS, autoAdvances } from "./choice-ui";
import { clearDraft, hasWorkInProgress, loadDraft, saveDraft, type DraftStorage, type FillDraft } from "./draft-store";
import {
  firstStep, nextStep, previousStep, progressPercent, stepAfterPreviewEdit, type FlowStep,
} from "./flow";
import { headerError, headerFieldsOf, responderError, type ResponderField } from "./header";
import { isLegacySchema, requiresFinalSignature } from "./item-types";
import { buildSubmitBody } from "./payload";
import { pathAnswersOf } from "./path";
import { classifySubmitError, type SubmitFailure } from "./submit-outcome";
import type { DraftAnswer, FormItem, PublicReadyForm, Responder, SubmitResult } from "./types";
import { useFileUploads, type FileUploads } from "./use-file-uploads";
import { firstQuestionError, questionError } from "./validation";

export type SubmitState =
  | { status: "idle" }
  | { status: "sending" }
  | { status: "sent"; result: SubmitResult }
  | { status: "failed"; failure: SubmitFailure };

export interface FillSessionOptions {
  token: string;
  form: PublicReadyForm;
  getReceipt(): string | undefined;
  onReceiptLost(): void;
}

export interface FillSession {
  started: boolean;
  step: FlowStep;
  progress: number;
  canGoBack: boolean;
  withSignature: boolean;
  responder: Responder;
  headerValues: Record<string, string>;
  answers: Readonly<Record<string, DraftAnswer>>;
  uploads: FileUploads;
  stepError: string | undefined;
  startError: { field: ResponderField | "header"; code?: string; message: string } | undefined;
  submit: SubmitState;
  /** Quantos arquivos do rascunho recarregado precisam ser anexados de novo. */
  lostFiles: number;
  restored: boolean;
  setResponder(responder: Responder): void;
  setHeaderValue(code: string, value: string): void;
  start(): void;
  setAnswer(item: FormItem, answer: DraftAnswer): void;
  /** Escolha com auto-avanço (Sim/Não e Lista): grava e, 100 ms depois, confirma e avança. */
  chooseAndAdvance(item: FormItem, answer: DraftAnswer): void;
  confirm(item: FormItem): void;
  confirmSignature(): void;
  back(): void;
  openFromPreview(code: string, previewCode: string): void;
  /** Reabre a questão que a tela final apontou como com problema. */
  goTo(code: string): void;
  send(): void;
  dismissFailure(): void;
}

function browserStorage(): DraftStorage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

export function useFillSession({ token, form, getReceipt, onReceiptLost }: FillSessionOptions): FillSession {
  const schema = form.form.schema;
  const withSignature = requiresFinalSignature(schema);
  const legacy = useMemo(() => isLegacySchema(schema), [schema]);
  const fields = useMemo(() => headerFieldsOf(schema, form.header_fields), [schema, form.header_fields]);

  const [initial] = useState<FillDraft | undefined>(() => loadDraft(browserStorage(), token, form.form.version_id));
  const [clientId] = useState(() => initial?.clientId ?? newUuid());
  const [startedAt, setStartedAt] = useState(() => initial?.startedAt ?? new Date().toISOString());
  const [started, setStarted] = useState(initial?.started ?? false);
  const [responder, setResponder] = useState<Responder>(initial?.responder ?? { name: "", email: "", phone: "" });
  const [headerValues, setHeaderValues] = useState<Record<string, string>>(initial?.headerValues ?? {});
  const [answers, setAnswers] = useState<Record<string, DraftAnswer>>(initial?.answers ?? {});
  const [step, setStep] = useState<FlowStep>(initial?.step ?? { kind: "final" });
  const [returnTo, setReturnTo] = useState<string>();
  // O aviso vale para os arquivos daquele momento: anexar ou remover um arquivo o desfaz.
  const [stepProblem, setStepProblem] = useState<{ message: string; fileCount: number }>();
  const [startError, setStartError] = useState<FillSession["startError"]>();
  const [submit, setSubmit] = useState<SubmitState>({ status: "idle" });
  const answersRef = useRef(answers);
  const advancing = useRef(false);

  const uploads = useFileUploads({ token, limits: form.limits, initial: initial?.files ?? [], getReceipt, onReceiptLost });
  const { getFiles } = uploads;
  const setStepError = (message: string | undefined) => setStepProblem(message ? { message, fileCount: getFiles().length } : undefined);
  const stepError = stepProblem && stepProblem.fileCount === uploads.files.length ? stepProblem.message : undefined;
  useEffect(() => { answersRef.current = answers; });

  // --- Rascunho local ---
  const draftSnapshot = useMemo<FillDraft>(() => ({
    v: 1, versionId: form.form.version_id, clientId, startedAt, savedAt: "", started, responder, headerValues, answers,
    files: [...uploads.files], pendingFiles: 0, step,
  }), [form.form.version_id, clientId, startedAt, started, responder, headerValues, answers, uploads.files, step]);

  const sent = submit.status === "sent";
  useEffect(() => {
    if (!started || sent) return undefined;
    const timer = window.setTimeout(() => saveDraft(browserStorage(), token, { ...draftSnapshot, savedAt: new Date().toISOString() }), 300);
    return () => window.clearTimeout(timer);
  });

  // Aviso ao sair com preenchimento em andamento.
  const protectedWork = hasWorkInProgress(draftSnapshot, sent);
  useEffect(() => {
    if (!protectedWork) return undefined;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  });

  // Depois do envio aceito: apaga o rascunho e avisa a página que embute esta (iframe).
  useEffect(() => {
    if (!sent) return;
    clearDraft(browserStorage(), token);
    if (window.parent !== window) window.parent.postMessage("Finish", "*");
  });

  const pathNow = (current: Readonly<Record<string, DraftAnswer>>) => pathAnswersOf(current);
  const progress = progressPercent(schema, step, withSignature);
  const canGoBack = previousStep(schema, pathNow(answers), withSignature, step) !== undefined;

  const start = (() => {
    const problem = responderError(responder);
    if (problem) { setStartError({ field: problem.field, message: problem.message }); return; }
    const header = headerError(fields, headerValues);
    if (header) { setStartError({ field: "header", code: header.code, message: header.message }); return; }
    setStartError(undefined);
    if (!started) setStartedAt(new Date().toISOString());
    setStarted(true);
    if (!initial || !initial.started) setStep(firstStep(schema, pathNow(answers), withSignature));
  });

  const setAnswer = ((item: FormItem, answer: DraftAnswer) => {
    setStepError(undefined);
    setAnswers((previous) => ({ ...previous, [item.code]: answer }));
  });

  const goForward = ((item: FormItem, current: Readonly<Record<string, DraftAnswer>>): boolean => {
    const message = questionError(item, current[item.code], { files: getFiles(), legacy, now: new Date(), limits: form.limits });
    if (message) { setStepError(message); return false; }
    setStepError(undefined);
    const path = pathNow(current);
    const target = returnTo !== undefined
      ? stepAfterPreviewEdit(schema, path, withSignature, item.code, returnTo)
      : nextStep(schema, path, withSignature, { kind: "item", code: item.code });
    setReturnTo(undefined);
    setStep(target);
    return true;
  });

  const confirm = ((item: FormItem) => { goForward(item, answersRef.current); });

  const chooseAndAdvance = ((item: FormItem, answer: DraftAnswer) => {
    const next = { ...answersRef.current, [item.code]: answer };
    answersRef.current = next;
    setAnswers(next);
    setStepError(undefined);
    if (!autoAdvances(item, (answer.valueOptions?.length ?? 0) > 0) || advancing.current) return;
    advancing.current = true;
    window.setTimeout(() => {
      advancing.current = false;
      goForward(item, answersRef.current);
    }, AUTO_ADVANCE_DELAY_MS);
  });

  const confirmSignature = (() => {
    if (withSignature && !getFiles().some((file) => file.itemCode === null && file.status !== "error")) {
      setStepError("Questão obrigatória, responda para continuar.");
      return;
    }
    setStepError(undefined);
    setStep({ kind: "final" });
  });

  const back = (() => {
    setStepError(undefined);
    setReturnTo(undefined);
    const previous = previousStep(schema, pathNow(answersRef.current), withSignature, step);
    if (previous) setStep(previous);
  });

  const openFromPreview = ((code: string, previewCode: string) => {
    setStepError(undefined);
    setReturnTo(previewCode);
    setStep({ kind: "item", code });
  });

  const goTo = ((code: string) => {
    setStepError(undefined);
    setReturnTo(undefined);
    setStep({ kind: "item", code });
  });

  const send = (() => {
    if (submit.status === "sending") return;
    const problem = firstQuestionError(schema, answersRef.current, getFiles(), new Date(), form.limits);
    if (problem) { setSubmit({ status: "failed", failure: { kind: "validation", message: problem.message, itemCode: problem.code } }); return; }
    const body = buildSubmitBody({
      schema, versionId: form.form.version_id, clientId, responder, headerFields: fields, headerValues,
      answers: answersRef.current, files: getFiles(), startedAt, completedAt: new Date().toISOString(), withSignature,
    });
    setSubmit({ status: "sending" });
    formLinkApi.submit(token, body, getReceipt()).then(
      (result) => setSubmit({ status: "sent", result }),
      (error: unknown) => {
        const failure = classifySubmitError(error, schema, body);
        if (failure.kind === "receipt_required") onReceiptLost();
        setSubmit({ status: "failed", failure });
      },
    );
  });

  const dismissFailure = () => setSubmit({ status: "idle" });

  return {
    started, step, progress, canGoBack, withSignature, responder, headerValues, answers, uploads, stepError, startError, submit,
    lostFiles: initial?.pendingFiles ?? 0,
    restored: initial !== undefined && initial.started,
    setResponder: (next) => { if (startError) setStartError(undefined); setResponder(next); },
    setHeaderValue: (code, value) => { if (startError) setStartError(undefined); setHeaderValues((previous) => ({ ...previous, [code]: value })); },
    start, setAnswer, chooseAndAdvance, confirm, confirmSignature, back, openFromPreview, goTo, send, dismissFailure,
  };
}
