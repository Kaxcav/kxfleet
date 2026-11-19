import { useEffect, useId, useRef, useState } from "react";
import { Button } from "ui";
import { deriveAnswer } from "./answers";
import { AppointmentsField } from "./fields/appointments-field";
import { ChoiceField } from "./fields/choice-field";
import { ConformityField } from "./fields/conformity-field";
import { FreeObjectField } from "./fields/free-object-field";
import { MediaField } from "./fields/media-field";
import { NumberField } from "./fields/number-field";
import { SignaturePad, type SignatureHandle } from "./fields/signature-pad";
import { TextField } from "./fields/text-field";
import { isRequired, itemClass } from "./item-types";
import { BIG_BUTTON, ErrorNote, FillCard } from "./layout";
import type { FormItem } from "./types";
import type { FillSession } from "./use-fill-session";

interface Props {
  item: FormItem;
  session: FillSession;
}

/** Botões da barra inferior: `Anterior` (omitido na primeira) e `Confirmar resposta` / `Confirmar`. */
export function ActionBar({ canGoBack, onBack, onConfirm, confirmLabel, backLabel = "Anterior", disabled }: {
  canGoBack: boolean; onBack(): void; onConfirm(): void;
  confirmLabel?: { wide: string; narrow: string }; backLabel?: string; disabled?: boolean;
}) {
  const label = confirmLabel ?? { wide: "Confirmar resposta", narrow: "Confirmar" };
  return <div className="mt-6 flex gap-3">
    {canGoBack ? <Button type="button" variant="outline" className={`${BIG_BUTTON} flex-1`} onClick={onBack}>{backLabel}</Button> : null}
    <Button type="button" className={`${BIG_BUTTON} flex-[2]`} disabled={disabled} onClick={onConfirm}>
      <span className="hidden sm:inline">{label.wide}</span><span className="sm:hidden">{label.narrow}</span>
    </Button>
  </div>;
}

/** Cabeça da questão: título (com `*` se obrigatória), descrição e imagem de apoio. Recebe o foco ao trocar de questão. */
export function QuestionHead({ item, focusKey }: { item: FormItem; focusKey: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, [focusKey]);
  const required = isRequired(item) && itemClass(item) !== "display";
  const image = item.config?.guide_image_url;
  return <div>
    {image ? <img src={image} alt="" referrerPolicy="no-referrer" className="mb-4 max-h-56 w-full rounded-lg object-contain" /> : null}
    <h2 ref={heading} tabIndex={-1} className="whitespace-pre-line text-xl font-semibold leading-snug outline-none">
      {item.label}{required ? <><span aria-hidden="true"> *</span><span className="sr-only"> (obrigatória)</span></> : null}
    </h2>
    {item.help_text ? <p className="mt-2 whitespace-pre-line text-base leading-relaxed text-muted-foreground">{item.help_text}</p> : null}
  </div>;
}

export function QuestionBody({ item, session, invalid, errorId, sigRef }: Props & { invalid: boolean; errorId: string; sigRef: React.Ref<SignatureHandle> }) {
  const answer = session.answers[item.code];
  const common = { item, answer, onChange: (next: NonNullable<typeof answer>) => session.setAnswer(item, next), invalid, errorId };
  switch (itemClass(item)) {
    case "conformity": return <ConformityField {...common} />;
    case "numeric": return <NumberField {...common} />;
    case "text": return <>
      <TextField {...common} plates={session.plates} />
      {item.type === "plate_chassis" && (item.config?.media_limit || item.config?.media_min) ? <div className="mt-5"><MediaField item={item} uploads={session.uploads} /></div> : null}
    </>;
    case "single_choice":
    case "multiple_choice": return <ChoiceField {...common} onChoose={(next) => session.chooseAndAdvance(item, next)} />;
    case "appointments": return <AppointmentsField {...common} />;
    case "free_object": return <FreeObjectField {...common} />;
    case "media": return item.type === "signature"
      ? <SignaturePad item={item} uploads={session.uploads} handleRef={sigRef} existing={session.uploads.files.find((file) => file.itemCode === item.code)} />
      : <MediaField item={item} uploads={session.uploads} />;
    default: return null;
  }
}

/** Uma questão por tela, no cartão central. */
export function QuestionScreen({ item, session }: Props) {
  const sigRef = useRef<SignatureHandle>(null);
  const errorId = useId();
  const [localError, setLocalError] = useState<string>();
  const answer = session.answers[item.code];
  const error = localError ?? session.stepError;
  const needsEvidence = Boolean(item.photo_required_on_nok) && itemClass(item) !== "media" && answer !== undefined && deriveAnswer(item, answer) === "nok";

  const flush = async (): Promise<boolean> => {
    const problem = await sigRef.current?.flush();
    setLocalError(problem);
    return problem === undefined;
  };

  return <FillCard>
    <QuestionHead item={item} focusKey={item.code} />
    <div className="mt-5">
      <QuestionBody item={item} session={session} invalid={Boolean(error)} errorId={errorId} sigRef={sigRef} />
      {needsEvidence ? <div className="mt-5"><MediaField item={{ ...item, type: "photo" }} uploads={session.uploads} buttonLabel="Tirar ou escolher foto do problema" /></div> : null}
    </div>
    {error ? <ErrorNote id={errorId}>{error}</ErrorNote> : null}
    <ActionBar
      canGoBack={session.canGoBack}
      onBack={() => void flush().then((ok) => { if (ok) { setLocalError(undefined); session.back(); } })}
      onConfirm={() => void flush().then((ok) => { if (ok) session.confirm(item); })}
    />
  </FillCard>;
}
