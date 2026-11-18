import { deriveAnswer, isBlankAnswer, payloadJson } from "./answers";
import { headerPayload } from "./header";
import { isAnswerable, itemClass } from "./item-types";
import { flattenItems, pathAnswersOf, reachableItems } from "./path";
import type {
  DraftAnswer, DraftAnswers, FillFile, FormItem, FormSchema, HeaderField, Responder, SubmitBody, SubmitItem, SubmitPhoto,
} from "./types";

// Montagem do corpo de `POST /public/forms/{token}/submit`, exatamente como o contrato pede.

export interface BuildInput {
  schema: FormSchema;
  versionId: string;
  /** Gerado UMA vez e reutilizado em nova tentativa (idempotência). */
  clientId: string;
  responder: Responder;
  headerFields: readonly HeaderField[];
  headerValues: Readonly<Record<string, string>>;
  answers: DraftAnswers;
  files: readonly FillFile[];
  startedAt: string;
  completedAt: string;
  /** A assinatura final do formulário vai em `signature`? */
  withSignature: boolean;
}

function submitItem(sectionCode: string, item: FormItem, answer: DraftAnswer): SubmitItem {
  const base: SubmitItem = { section_code: sectionCode, item_code: item.code, answer: deriveAnswer(item, answer) };
  const note = answer.valueText?.trim() ?? "";
  switch (itemClass(item)) {
    case "conformity":
      return note && answer.answer === "nok" ? { ...base, value_text: note } : base;
    case "numeric":
      return { ...base, value_number: answer.valueNumber ?? 0 };
    case "text":
      return { ...base, value_text: answer.valueText?.trim() ?? "" };
    case "single_choice":
    case "multiple_choice":
      return {
        ...base,
        value_options: [...(answer.valueOptions ?? [])],
        ...(base.answer === "nok" && note ? { value_text: note } : {}),
      };
    default: {
      const json = payloadJson(item, answer);
      return json ? { ...base, value_json: json } : base;
    }
  }
}

/** Só as respostas das questões do caminho percorrido, sem as em branco. */
export function submitItems(schema: FormSchema, answers: DraftAnswers): SubmitItem[] {
  const reachable = new Set(reachableItems(schema, pathAnswersOf(answers)));
  const seen = new Set<string>();
  const items: SubmitItem[] = [];
  for (const { item, section } of flattenItems(schema)) {
    if (seen.has(item.code) || !reachable.has(item.code) || !isAnswerable(item)) continue;
    seen.add(item.code);
    const answer = answers[item.code];
    if (!answer || isBlankAnswer(item, answer)) continue;
    items.push(submitItem(section.code, item, answer));
  }
  return items;
}

/** Arquivos enviados dos itens do caminho (de itens desconhecidos também, como no servidor). */
export function submitPhotos(schema: FormSchema, answers: DraftAnswers, files: readonly FillFile[]): SubmitPhoto[] {
  const known = new Set(flattenItems(schema).map((entry) => entry.item.code));
  const reachable = new Set(reachableItems(schema, pathAnswersOf(answers)));
  const photos: SubmitPhoto[] = [];
  for (const file of files) {
    if (file.status !== "done" || file.itemCode === null || !file.sha256) continue;
    if (known.has(file.itemCode) && !reachable.has(file.itemCode)) continue;
    photos.push({
      client_photo_id: file.id,
      item_code: file.itemCode,
      sha256: file.sha256,
      bytes: file.bytes,
      content_type: file.contentType,
      ...(file.takenAt ? { taken_at: file.takenAt } : {}),
    });
  }
  return photos;
}

export function buildSubmitBody(input: BuildInput): SubmitBody {
  const signatureFile = input.withSignature
    ? input.files.find((file) => file.itemCode === null && file.status === "done" && file.sha256)
    : undefined;
  const email = input.responder.email.trim();
  const phone = input.responder.phone.trim();
  const header = headerPayload(input.headerFields, input.headerValues);
  return {
    client_id: input.clientId,
    version_id: input.versionId,
    responder: { name: input.responder.name.trim(), ...(email ? { email } : {}), ...(phone ? { phone } : {}) },
    started_at: input.startedAt,
    completed_at: input.completedAt,
    items: submitItems(input.schema, input.answers),
    photos: submitPhotos(input.schema, input.answers, input.files),
    ...(header ? { header_values: header } : {}),
    ...(signatureFile?.sha256 ? { signature: { sha256: signatureFile.sha256, bytes: signatureFile.bytes, content_type: "image/png" } } : {}),
  };
}
