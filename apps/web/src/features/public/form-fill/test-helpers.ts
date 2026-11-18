import type { DraftAnswer, FormItem, FormSchema } from "./types";

// Apoio dos testes: monta schema e respostas sem repetir campos obrigatórios do contrato.

export function item(partial: Partial<FormItem> & Pick<FormItem, "code" | "type">): FormItem {
  return { label: partial.code, required: true, photo_required_on_nok: false, blocks_vehicle_on_nok: false, ...partial };
}

export function schemaOf(items: FormItem[], settings?: FormSchema["settings"]): FormSchema {
  return { sections: [{ code: "s", label: "Seção", items }], ...(settings ? { settings } : {}) };
}

export function answer(partial: Partial<DraftAnswer> = {}): DraftAnswer {
  return { answer: "ok", valueNumber: null, valueText: null, ...partial };
}

export function text(value: string): DraftAnswer {
  return answer({ valueText: value });
}

export function options(...codes: string[]): DraftAnswer {
  return answer({ valueOptions: codes });
}
