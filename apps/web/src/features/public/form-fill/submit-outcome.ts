import { NetworkError, PublicApiError } from "./problem";
import { OFFLINE_MESSAGE, rateLimitMessage, SERVER_PROBLEM_MESSAGE, TERMINAL_TEXTS } from "./link-state";
import type { FormSchema, SubmitBody } from "./types";

// O que fazer com cada resposta do envio. Nada técnico chega à tela: o servidor devolve a mensagem em
// português (`detail`) para a recusa por validação; os demais casos têm texto próprio.

export type SubmitFailure =
  /** 409 já respondido: mostra "Esse formulário já foi preenchido!". */
  | { kind: "already_answered" }
  /** 422/400: o link NÃO foi consumido; mostra a mensagem e leva à questão, quando dá para identificar. */
  | { kind: "validation"; message: string; itemCode?: string }
  /** 403: função desligada na Central de controle. */
  | { kind: "disabled" }
  /** 401: o comprovante do código venceu; volta a pedir o código sem perder nada. */
  | { kind: "receipt_required" }
  /** Link vencido, cancelado ou desconhecido ao enviar. */
  | { kind: "unavailable"; message: string }
  /** 429, rede e 5xx: mantém tudo preenchido e oferece tentar de novo com o MESMO identificador. */
  | { kind: "retry"; message: string };

export const GENERIC_REJECTION_MESSAGE = "Não foi possível aceitar as respostas. Confira as questões e tente de novo.";

const CODE_MESSAGES: Record<string, string> = {
  unreachable_item: "Uma das respostas não faz parte do caminho deste formulário. Volte e confira as respostas.",
  invalid_media: "Um dos arquivos não é aceito. Remova-o e anexe outro.",
  invalid_header: "Confira os campos do começo do formulário.",
  invalid_answer: "Uma das respostas não está no formato esperado. Confira as respostas.",
  media_not_uploaded: "Um dos arquivos não chegou a ser enviado. Anexe de novo e tente outra vez.",
  duplicate_media: "O mesmo arquivo foi anexado mais de uma vez. Deixe só um.",
};

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Procura, no texto da recusa, o código de algum item do formulário (palavra inteira, o mais longo primeiro). */
export function findItemCode(schema: FormSchema, text: string): string | undefined {
  const codes = [...new Set(schema.sections.flatMap((section) => section.items.map((item) => item.code)))]
    .filter((code) => code.length >= 2)
    .sort((a, b) => b.length - a.length);
  for (const code of codes) {
    if (new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(code)}(?![\\p{L}\\p{N}_])`, "u").test(text)) return code;
  }
  return undefined;
}

/** `photos[3]` / `items[2].answer` -> item citado naquela posição do corpo enviado. */
export function itemFromFieldPath(field: string, body: SubmitBody): string | undefined {
  const photo = /^photos\[(\d+)\]/.exec(field);
  if (photo) return body.photos[Number(photo[1])]?.item_code;
  const item = /^items\[(\d+)\]/.exec(field);
  if (item) return body.items[Number(item[1])]?.item_code;
  return undefined;
}

function validationFailure(error: PublicApiError, schema: FormSchema, body: SubmitBody): SubmitFailure {
  const first = error.fields[0];
  const message = error.detail || first?.message || CODE_MESSAGES[first?.field ?? ""] || GENERIC_REJECTION_MESSAGE;
  // O servidor informa a pergunta de forma explícita (`item_code`) quando sabe qual é; adivinhar
  // pela posição ou pelo texto fica só como reserva para respostas sem essa entrada.
  const explicit = error.fields.find((field) => field.field === "item_code")?.message;
  const known = explicit && schema.sections.some((section) => section.items.some((item) => item.code === explicit))
    ? explicit
    : undefined;
  const itemCode = known
    ?? (first ? itemFromFieldPath(first.field, body) : undefined)
    ?? findItemCode(schema, [error.detail, ...error.fields.map((field) => field.message)].join("\n"));
  return { kind: "validation", message, ...(itemCode ? { itemCode } : {}) };
}

export function classifySubmitError(error: unknown, schema: FormSchema, body: SubmitBody): SubmitFailure {
  if (error instanceof NetworkError) return { kind: "retry", message: OFFLINE_MESSAGE };
  if (!(error instanceof PublicApiError)) return { kind: "retry", message: SERVER_PROBLEM_MESSAGE };
  switch (error.status) {
    case 401:
      return { kind: "receipt_required" };
    case 403:
      return error.code === "module_disabled" ? { kind: "disabled" } : { kind: "retry", message: SERVER_PROBLEM_MESSAGE };
    case 404:
      return { kind: "unavailable", message: "Este link não está mais disponível. Peça um novo link a quem enviou." };
    case 409:
      if (error.code === "already_answered") return { kind: "already_answered" };
      if (error.code === "version_mismatch") return { kind: "unavailable", message: "O formulário foi atualizado enquanto você respondia. Abra o link de novo para responder a versão nova." };
      return { kind: "retry", message: SERVER_PROBLEM_MESSAGE };
    case 400:
    case 422:
      return validationFailure(error, schema, body);
    case 413:
      return { kind: "validation", message: "As respostas ficaram grandes demais para enviar. Reduza os textos longos e tente de novo." };
    case 429:
      return { kind: "retry", message: rateLimitMessage(error.retryAfter) };
    default:
      return { kind: "retry", message: SERVER_PROBLEM_MESSAGE };
  }
}

// --- Envio de arquivo (presign + armazenamento) ---

export const FILE_RETRY_MESSAGE = "Não foi possível enviar este arquivo. Toque em “Tentar de novo”.";

/** Mensagem do arquivo que falhou, a partir do erro do presign (a do servidor quando é de validação). */
export function presignFailureMessage(error: unknown): string {
  if (error instanceof NetworkError) return OFFLINE_MESSAGE;
  if (error instanceof PublicApiError) {
    if (error.status === 400 || error.status === 422) return error.detail || error.fields[0]?.message || FILE_RETRY_MESSAGE;
    if (error.status === 429) return rateLimitMessage(error.retryAfter);
    if (error.status === 409 && error.code === "already_answered") return TERMINAL_TEXTS.answered.title;
  }
  return FILE_RETRY_MESSAGE;
}
