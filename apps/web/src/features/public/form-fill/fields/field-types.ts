import type { DraftAnswer, FormItem } from "../types";

/** O que todo campo de questão recebe. */
export interface FieldProps {
  item: FormItem;
  answer: DraftAnswer | undefined;
  onChange(answer: DraftAnswer): void;
  /** Id do aviso de erro da questão (para `aria-describedby`). */
  errorId?: string;
  invalid?: boolean;
}
