import { newUuid } from "./uuid";
import { useEffect, useMemo, useRef, useState } from "react";
import { formLinkApi } from "./api";
import { AUTO_ADVANCE_DELAY_MS, autoAdvances } from "./choice-ui";
import { clearDraft, hasWorkInProgress, loadDraft, saveDraft, type DraftStorage, type FillDraft } from "./draft-store";
import {
  firstStep, nextStep, normalizeStepForMode, presentationMode, previousStep, progressPercent, stepAfterPreviewEdit,
  type FlowStep, type PresentationMode,
} from "./flow";
import { headerError, headerFieldsOf, responderError, type ResponderField } from "./header";
import { isLegacySchema, requiresFinalSignature } from "./item-types";
import { buildSubmitBody } from "./payload";
import { pathAnswersOf } from "./path";
import { classifySubmitError, type SubmitFailure } from "./submit-outcome";
import type { DraftAnswer, FormItem, PublicReadyForm, Responder, SubmitResult } from "./types";
import { useFileUploads, type FileUploads } from "./use-file-uploads";
import { firstQuestionError, questionError, sectionQuestionErrors } from "./validation";

const EMPTY_SECTION_ERRORS: Readonly<Record<string, string>> = {};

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
  mode: PresentationMode;
  step: FlowStep;
  progress: number;
  canGoBack: boolean;
  withSignature: boolean;
  responder: Responder;
  headerValues: Record<string, string>;
  answers: Readonly<Record<string, DraftAnswer>>;
  uploads: FileUploads;
  plates: readonly string[] | undefined;
  stepError: string | undefined;
  sectionErrors: Readonly<Record<string, string>>;
  focusItemCode: string | undefined;
  startError: { field: ResponderField | "header"; code?: string; message: string } | undefined;
  submit: SubmitState;
  /** Quantos arquivos do rascunho recarregado precisam ser anexados de novo. */
  lostFiles: number;
  restored: boolean;
  setResponder(responder: Responder): void;
  setHeaderValue(code: string, value: string): void;
  start(): void;
  setAnswer(item: FormItem, answer: DraftAnswer): void;
  /** Escolha com auto-avanço no modo uma questão por vez (Sim/Não e Lista). */
  chooseAndAdvance(item: FormItem, answer: DraftAnswer): void;
  confirm(item: FormItem): void;
  /** Valida a seção inteira no modo "Por seções"; devolve o código da 1ª questão inválida, ou undefined ao avançar. */
  confirmSection(sectionCode: string): string | undefined;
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
  const mode = useMemo(() => presentationMode(schema), [schema]);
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
  const [step, setStep] = useState<FlowStep>(() =>
    initial ? normalizeStepForMode(schema, pathAnswersOf(initial.answers), withSignature, initial.step, mode) : { kind: "final" },
  );
  const [returnTo, setReturnTo] = useState<string>();
  const [focusItemCode, setFocusItemCode] = useState<string>();
  // O aviso vale para os arquivos daquele momento: anexar ou remover um arquivo o desfaz.
  const [stepProblem, setStepProblem] = useState<{ message: string; fileCount: number }>();
  const [sectionProblem, setSectionProblem] = useState<{ errors: Record<string, string>; fileCount: number }>();
  const [startError, setStartError] = useState<FillSession["startError"]>();
  const [submit, setSubmit] = useState<SubmitState>({ status: "idle" });
  const answersRef = useRef(answers);
  const advancing = useRef(false);

  const uploads = useFileUploads({ token, limits: form.limits, initial: initial?.files ?? [], getReceipt, onReceiptLost });
  const { getFiles } = uploads;
  const setStepError = (message: string | undefined) => setStepProblem(message ? { message, fileCount: getFiles().length } : undefined);
  const stepError = stepProblem && stepProblem.fileCount === uploads.files.length ? stepProblem.message : undefined;
  const sectionErrors = sectionProblem && sectionProblem.fileCount === uploads.files.length
    ? sectionProblem.errors
    : EMPTY_SECTION_ERRORS;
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
  const canGoBack = previousStep(schema, pathNow(answers), withSignature, step, mode) !== undefined;

  const clearItemSectionError = (itemCode: string) => {
    setSectionProblem((previous) => {
      if (!previous || !(itemCode in previous.errors)) return previous;
      const rest = Object.fromEntries(Object.entries(previous.errors).filter(([code]) => code !== itemCode));
      return Object.keys(rest).length > 0 ? { errors: rest, fileCount: previous.fileCount } : undefined;
    });
  };

  const start = (() => {
    const problem = responderError(responder);
    if (problem) { setStartError({ field: problem.field, message: problem.message }); return; }
    const header = headerError(fields, headerValues);
    if (header) { setStartError({ field: "header", code: header.code, message: header.message }); return; }
    setStartError(undefined);
    if (!started) setStartedAt(new Date().toISOString());
    setStarted(true);
    if (!initial || !initial.started) setStep(firstStep(schema, pathNow(answers), withSignature, mode));
  });

  const setAnswer = ((item: FormItem, answer: DraftAnswer) => {
    setStepError(undefined);
    clearItemSectionError(item.code);
    setAnswers((previous) => ({ ...previous, [item.code]: answer }));
  });

  const goForward = ((item: FormItem, current: Readonly<Record<string, DraftAnswer>>): boolean => {
    const message = questionError(item, current[item.code], { files: getFiles(), legacy, now: new Date(), limits: form.limits });
    if (message) { setStepError(message); return false; }
    setStepError(undefined);
    const path = pathNow(current);
    const target = returnTo !== undefined
      ? stepAfterPreviewEdit(schema, path, withSignature, item.code, returnTo)
      : nextStep(schema, path, withSignature, { kind: "item", code: item.code }, mode);
    setReturnTo(undefined);
    setStep(target);
    return true;
  });

  const confirm = ((item: FormItem) => { goForward(item, answersRef.current); });

  const confirmSection = ((sectionCode: string): string | undefined => {
    const currentFiles = getFiles();
    const errors = sectionQuestionErrors(schema, sectionCode, answersRef.current, currentFiles, new Date(), form.limits);
    const firstCode = Object.keys(errors)[0];
    if (firstCode) {
      setSectionProblem({ errors, fileCount: currentFiles.length });
      return firstCode;
    }
    setSectionProblem(undefined);
    setFocusItemCode(undefined);
    setStep(nextStep(schema, pathNow(answersRef.current), withSignature, { kind: "section", code: sectionCode }, mode));
    return undefined;
  });

  const chooseAndAdvance = ((item: FormItem, answer: DraftAnswer) => {
    const next = { ...answersRef.current, [item.code]: answer };
    answersRef.current = next;
    setAnswers(next);
    setStepError(undefined);
    clearItemSectionError(item.code);
    if (mode === "sections" || !autoAdvances(item, (answer.valueOptions?.length ?? 0) > 0) || advancing.current) return;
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
    setSectionProblem(undefined);
    setFocusItemCode(undefined);
    setReturnTo(undefined);
    const previous = previousStep(schema, pathNow(answersRef.current), withSignature, step, mode);
    if (previous) setStep(previous);
  });

  const openFromPreview = ((code: string, previewCode: string) => {
    setStepError(undefined);
    setSectionProblem(undefined);
    if (mode === "sections") {
      setFocusItemCode(code);
      setStep(normalizeStepForMode(schema, pathNow(answersRef.current), withSignature, { kind: "item", code }, mode));
      return;
    }
    setReturnTo(previewCode);
    setStep({ kind: "item", code });
  });

  const goTo = ((code: string) => {
    setStepError(undefined);
    setSectionProblem(undefined);
    setReturnTo(undefined);
    if (mode === "sections") {
      setFocusItemCode(code);
      setStep(normalizeStepForMode(schema, pathNow(answersRef.current), withSignature, { kind: "item", code }, mode));
      return;
    }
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
    started, mode, step, progress, canGoBack, withSignature, responder, headerValues, answers, uploads,
    plates: form.fleet_plates,
    stepError, sectionErrors, focusItemCode, startError, submit,
    lostFiles: initial?.pendingFiles ?? 0,
    restored: initial !== undefined && initial.started,
    setResponder: (next) => { if (startError) setStartError(undefined); setResponder(next); },
    setHeaderValue: (code, value) => { if (startError) setStartError(undefined); setHeaderValues((previous) => ({ ...previous, [code]: value })); },
    start, setAnswer, chooseAndAdvance, confirm, confirmSection, confirmSignature, back, openFromPreview, goTo, send, dismissFailure,
  };
}
