import { useCallback, useEffect, useId, useRef, useState } from "react";
import { deriveAnswer } from "./answers";
import { MediaField } from "./fields/media-field";
import type { SignatureHandle } from "./fields/signature-pad";
import { isPreviewQuestion, previewRows, UNANSWERED_TEXT } from "./flow";
import { isPresentationType, isRequired, itemClass } from "./item-types";
import { ErrorNote, FillCard } from "./layout";
import { ActionBar, QuestionBody } from "./question-screen";
import type { FormItem, FormSection, PublicReadyForm } from "./types";
import type { FillSession } from "./use-fill-session";

interface Props {
  section: FormSection;
  items: readonly FormItem[];
  form: PublicReadyForm;
  session: FillSession;
}

interface ItemBlockProps {
  item: FormItem;
  form: PublicReadyForm;
  session: FillSession;
  localError: string | undefined;
  registerHeading(code: string, node: HTMLHeadingElement | null): void;
  registerSignature(code: string, handle: SignatureHandle | null): void;
}

function SectionQuestionHead({ item, registerHeading }: { item: FormItem; registerHeading(code: string, node: HTMLHeadingElement | null): void }) {
  const required = isRequired(item) && !isPresentationType(item) && itemClass(item) !== "display";
  const image = item.config?.guide_image_url;
  return <div>
    {image ? <img src={image} alt="" referrerPolicy="no-referrer" className="mb-4 max-h-56 w-full rounded-lg object-contain" /> : null}
    <h3
      ref={(node) => registerHeading(item.code, node)}
      tabIndex={-1}
      className="whitespace-pre-line text-lg font-semibold leading-snug outline-none"
    >
      {item.label}{required ? <><span aria-hidden="true"> *</span><span className="sr-only"> (obrigatória)</span></> : null}
    </h3>
    {item.help_text ? <p className="mt-1.5 whitespace-pre-line text-base leading-relaxed text-muted-foreground">{item.help_text}</p> : null}
  </div>;
}

function SectionItemBlock({ item, form, session, localError, registerHeading, registerSignature }: ItemBlockProps) {
  const errorId = useId();
  const sigCallback = useCallback((handle: SignatureHandle | null) => {
    registerSignature(item.code, handle);
  }, [item.code, registerSignature]);

  if (item.type === "intro" || item.type === "conclusion") {
    return <div className="border-t pt-6 first:border-t-0 first:pt-0">
      <SectionQuestionHead item={item} registerHeading={registerHeading} />
    </div>;
  }

  if (item.type === "preview") {
    const rows = previewRows(form.form.schema, session.answers, session.uploads.files, item.code);
    return <div className="border-t pt-6 first:border-t-0 first:pt-0">
      <SectionQuestionHead item={item} registerHeading={registerHeading} />
      <ol className="mt-4 divide-y rounded-xl border">
        {rows.map((row) => <li key={row.code}>
          <button
            type="button"
            className="flex w-full items-start gap-3 p-3 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60"
            onClick={() => session.goTo(row.code)}
          >
            <span className="font-mono text-base text-muted-foreground">{row.number}</span>
            <span className="min-w-0 flex-1">
              <span className="block break-words text-base font-medium">{row.title}{row.required ? <span aria-hidden="true"> *</span> : null}</span>
              <span className={`block break-words text-base ${row.summary.answered ? "text-muted-foreground" : "text-status-fail"}`}>
                {row.summary.answered ? row.summary.text : UNANSWERED_TEXT}
              </span>
            </span>
          </button>
        </li>)}
      </ol>
    </div>;
  }

  const answer = session.answers[item.code];
  const error = localError ?? session.sectionErrors[item.code];
  const needsEvidence = Boolean(item.photo_required_on_nok)
    && itemClass(item) !== "media"
    && answer !== undefined
    && deriveAnswer(item, answer) === "nok";

  return <div className="border-t pt-6 first:border-t-0 first:pt-0">
    <SectionQuestionHead item={item} registerHeading={registerHeading} />
    <div className="mt-4">
      <QuestionBody item={item} session={session} invalid={Boolean(error)} errorId={errorId} sigRef={sigCallback} />
      {needsEvidence ? <div className="mt-5">
        <MediaField item={{ ...item, type: "photo" }} uploads={session.uploads} buttonLabel="Tirar ou escolher foto do problema" />
      </div> : null}
    </div>
    {error ? <ErrorNote id={errorId}>{error}</ErrorNote> : null}
  </div>;
}

/** Modo "Por seções": mostra todas as questões alcançáveis da seção na mesma tela, com um botão `Próximo` por seção. */
export function SectionScreen({ section, items, form, session }: Props) {
  const sectionHeadingRef = useRef<HTMLHeadingElement>(null);
  const itemHeadingsRef = useRef<Map<string, HTMLHeadingElement>>(new Map());
  const sigHandlesRef = useRef<Map<string, SignatureHandle>>(new Map());
  const [localErrors, setLocalErrors] = useState<Record<string, string>>({});

  const registerHeading = useCallback((code: string, node: HTMLHeadingElement | null) => {
    if (node) itemHeadingsRef.current.set(code, node);
    else itemHeadingsRef.current.delete(code);
  }, []);

  const registerSignature = useCallback((code: string, handle: SignatureHandle | null) => {
    if (handle) sigHandlesRef.current.set(code, handle);
    else sigHandlesRef.current.delete(code);
  }, []);

  const focusQuestion = useCallback((code: string) => {
    const target = itemHeadingsRef.current.get(code);
    if (!target) return;
    target.scrollIntoView?.({ behavior: "smooth", block: "center" });
    target.focus();
  }, []);

  useEffect(() => {
    if (session.focusItemCode) {
      const target = itemHeadingsRef.current.get(session.focusItemCode);
      if (target) {
        target.scrollIntoView?.({ behavior: "smooth", block: "center" });
        target.focus();
        return;
      }
    }
    sectionHeadingRef.current?.focus();
  }, [section.code, session.focusItemCode]);

  const flushSignatures = async (): Promise<boolean> => {
    const problems: Record<string, string> = {};
    for (const [code, handle] of sigHandlesRef.current.entries()) {
      const problem = await handle.flush();
      if (problem) problems[code] = problem;
    }
    setLocalErrors(problems);
    const firstFailed = Object.keys(problems)[0];
    if (firstFailed) {
      focusQuestion(firstFailed);
      return false;
    }
    return true;
  };

  const questionCount = items.filter((entry) => isPreviewQuestion(entry)).length;
  const pendingCodes = items
    .map((entry) => entry.code)
    .filter((code) => Boolean(localErrors[code] ?? session.sectionErrors[code]));

  return <FillCard>
    <div>
      <h2 ref={sectionHeadingRef} tabIndex={-1} className="text-2xl font-semibold leading-tight outline-none">
        {section.label}
      </h2>
      {questionCount > 0 ? <p className="mt-1 text-sm text-muted-foreground">
        {questionCount === 1 ? "1 questão nesta seção" : `${questionCount} questões nesta seção`}
      </p> : null}
    </div>
    <div className="mt-6 space-y-6">
      {items.map((entry) => <SectionItemBlock
        key={entry.code}
        item={entry}
        form={form}
        session={session}
        localError={localErrors[entry.code]}
        registerHeading={registerHeading}
        registerSignature={registerSignature}
      />)}
    </div>
    {pendingCodes.length > 0 ? <ErrorNote>
      {pendingCodes.length === 1
        ? "Há 1 questão pendente nesta seção. Confira o aviso destacado acima para continuar."
        : `Há ${pendingCodes.length} questões pendentes nesta seção. Confira os avisos destacados acima para continuar.`}
    </ErrorNote> : null}
    <ActionBar
      canGoBack={session.canGoBack}
      confirmLabel={{ wide: "Próximo", narrow: "Próximo" }}
      onBack={() => void flushSignatures().then((ok) => {
        if (ok) {
          setLocalErrors({});
          session.back();
        }
      })}
      onConfirm={() => void flushSignatures().then((ok) => {
        if (!ok) return;
        const firstInvalidCode = session.confirmSection(section.code);
        if (firstInvalidCode) focusQuestion(firstInvalidCode);
      })}
    />
  </FillCard>;
}
