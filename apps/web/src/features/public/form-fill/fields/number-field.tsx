import { Input } from "ui";
import { ratingActive, ratingFormat, ratingGlyphs, ratingLabel } from "../choice-ui";
import { numberAnswer, numberFieldText, ratingAnswer } from "../input-answers";
import { CURRENCY_PLACEHOLDER, sanitizeIntegerInput } from "../masks";
import type { FieldProps } from "./field-types";

const PLACEHOLDERS: Record<string, string> = {
  currency: CURRENCY_PLACEHOLDER,
  hour_meter: "Ex.: 1250,5",
  decimal: "Ex.: 12,5",
  number: "Digite um número inteiro",
};

function Rating({ item, answer, onChange }: FieldProps) {
  const format = ratingFormat(item.config?.rating_format);
  const glyphs = ratingGlyphs(format);
  const current = answer?.valueNumber ?? 0;
  const { rating_left_label: left, rating_right_label: right } = item.config ?? {};
  return <div>
    <div role="radiogroup" aria-label={item.label} className="grid grid-cols-5 gap-2">
      {glyphs.map((glyph, index) => {
        const value = index + 1;
        const active = ratingActive(format, value, current);
        return <button key={value} type="button" role="radio" aria-checked={current === value} aria-label={ratingLabel(value)} onClick={() => onChange(ratingAnswer(value))}
          className={`flex aspect-square min-h-14 items-center justify-center rounded-xl border-2 text-3xl transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60 ${active ? "border-primary bg-primary/15" : "border-border bg-background hover:bg-accent"} ${format === "stars" || format === "heart" ? (active ? "text-status-warn" : "text-muted-foreground") : ""}`}>
          <span aria-hidden="true">{glyph}</span>
        </button>;
      })}
    </div>
    {left || right ? <div className="mt-2 flex justify-between gap-4 text-sm text-muted-foreground"><span>{left}</span><span className="text-right">{right}</span></div> : null}
  </div>;
}

/** Número inteiro, decimal, moeda (R$ 1.234,56), horímetro e avaliação. */
export function NumberField(props: FieldProps) {
  const { item, answer, onChange, invalid, errorId } = props;
  if (item.type === "rating") return <Rating {...props} />;
  const integerOnly = item.type === "number";
  return <Input
    id={item.code}
    inputMode={item.type === "currency" || integerOnly ? "numeric" : "decimal"}
    autoComplete="off"
    placeholder={PLACEHOLDERS[item.type] ?? ""}
    value={numberFieldText(item, answer)}
    aria-invalid={invalid || undefined}
    aria-describedby={errorId}
    className="h-14 text-lg"
    onKeyDown={integerOnly ? (event) => {
      if (event.key === "," || event.key === ".") event.preventDefault();
    } : undefined}
    onChange={(event) => {
      const next = integerOnly ? sanitizeIntegerInput(event.target.value) : event.target.value;
      onChange(numberAnswer(item, next));
    }}
  />;
}
