import type { DraftAnswer, FillFile, Responder } from "./types";

// Proteção do trabalho: o preenchimento em andamento fica guardado no navegador (por link) para sobreviver a
// recarregar a página ou fechar a aba sem querer. Apagado depois do envio aceito. O comprovante do código por
// e-mail NUNCA é guardado.

export const DRAFT_VERSION = 1;
export const DRAFT_PREFIX = "kxfleet:form-fill:";
/** Rascunho esquecido some depois deste prazo (dias). */
export const DRAFT_TTL_DAYS = 14;

/** O que o armazenamento do navegador precisa oferecer (para testar sem navegador). */
export interface DraftStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type StepRef =
  | { kind: "item"; code: string }
  | { kind: "section"; code: string }
  | { kind: "signature" }
  | { kind: "final" };

export interface FillDraft {
  v: typeof DRAFT_VERSION;
  versionId: string;
  clientId: string;
  startedAt: string;
  savedAt: string;
  /** Depois do `Começar` (antes disso não há o que proteger). */
  started: boolean;
  responder: Responder;
  headerValues: Record<string, string>;
  answers: Record<string, DraftAnswer>;
  /** Só arquivos já enviados com sucesso: o servidor os guarda, então não é preciso enviar de novo. */
  files: FillFile[];
  /** Arquivos que ainda não tinham sido enviados quando o rascunho foi guardado (precisam ser anexados de novo). */
  pendingFiles: number;
  step: StepRef;
}

export function draftKey(token: string): string {
  return `${DRAFT_PREFIX}${token}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStep(value: unknown): value is StepRef {
  if (!isRecord(value)) return false;
  if (value.kind === "item" || value.kind === "section") return typeof value.code === "string";
  return value.kind === "signature" || value.kind === "final";
}

function isDoneFile(value: unknown): value is FillFile {
  if (!isRecord(value)) return false;
  return typeof value.id === "string"
    && (value.itemCode === null || typeof value.itemCode === "string")
    && typeof value.name === "string"
    && typeof value.contentType === "string"
    && typeof value.bytes === "number"
    && typeof value.sha256 === "string"
    && value.status === "done";
}

function isAnswer(value: unknown): value is DraftAnswer {
  if (!isRecord(value)) return false;
  return (value.answer === "ok" || value.answer === "nok" || value.answer === "na")
    && (value.valueNumber === null || typeof value.valueNumber === "number")
    && (value.valueText === null || typeof value.valueText === "string");
}

function isStringMap(value: unknown): value is Record<string, string> {
  return isRecord(value) && Object.values(value).every((entry) => typeof entry === "string");
}

/** Valida e normaliza o que foi lido do armazenamento; qualquer defeito descarta o rascunho inteiro. */
export function parseDraft(raw: string | null, versionId: string, now: Date): FillDraft | undefined {
  if (!raw) return undefined;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!isRecord(data) || data.v !== DRAFT_VERSION || data.versionId !== versionId) return undefined;
  if (typeof data.clientId !== "string" || typeof data.startedAt !== "string" || typeof data.savedAt !== "string") return undefined;
  const saved = Date.parse(data.savedAt);
  if (!Number.isFinite(saved) || now.getTime() - saved > DRAFT_TTL_DAYS * 86_400_000) return undefined;
  const responder = data.responder;
  if (!isRecord(responder) || typeof responder.name !== "string" || typeof responder.email !== "string" || typeof responder.phone !== "string") return undefined;
  if (!isStringMap(data.headerValues) || !isRecord(data.answers) || !Array.isArray(data.files) || !isStep(data.step)) return undefined;
  const answers: Record<string, DraftAnswer> = {};
  for (const [code, answer] of Object.entries(data.answers)) {
    if (!isAnswer(answer)) return undefined;
    answers[code] = answer;
  }
  return {
    v: DRAFT_VERSION,
    versionId,
    clientId: data.clientId,
    startedAt: data.startedAt,
    savedAt: data.savedAt,
    started: data.started === true,
    responder: { name: responder.name, email: responder.email, phone: responder.phone },
    headerValues: data.headerValues,
    answers,
    files: data.files.filter(isDoneFile),
    pendingFiles: typeof data.pendingFiles === "number" && data.pendingFiles > 0 ? Math.floor(data.pendingFiles) : 0,
    step: data.step,
  };
}

/** Lê o rascunho do link; defeituoso, de outra versão do formulário ou vencido = apaga e devolve `undefined`. */
export function loadDraft(storage: DraftStorage | undefined, token: string, versionId: string, now: Date = new Date()): FillDraft | undefined {
  if (!storage) return undefined;
  let raw: string | null;
  try {
    raw = storage.getItem(draftKey(token));
  } catch {
    return undefined;
  }
  const draft = parseDraft(raw, versionId, now);
  if (!draft && raw) clearDraft(storage, token);
  return draft;
}

/** Guarda o rascunho (só os arquivos já enviados). Devolve `false` se o navegador recusou (cota, modo privado). */
export function saveDraft(storage: DraftStorage | undefined, token: string, draft: FillDraft): boolean {
  if (!storage) return false;
  const done = draft.files.filter((file) => file.status === "done");
  // Lista branca de campos: nada além do rascunho (nunca o comprovante do código) chega ao armazenamento.
  const snapshot: FillDraft = {
    v: DRAFT_VERSION, versionId: draft.versionId, clientId: draft.clientId, startedAt: draft.startedAt, savedAt: draft.savedAt,
    started: draft.started, responder: draft.responder, headerValues: draft.headerValues, answers: draft.answers,
    files: done, pendingFiles: draft.files.length - done.length, step: draft.step,
  };
  try {
    storage.setItem(draftKey(token), JSON.stringify(snapshot));
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(storage: DraftStorage | undefined, token: string): void {
  if (!storage) return;
  try {
    storage.removeItem(draftKey(token));
  } catch {
    // Armazenamento indisponível: não há o que apagar.
    return;
  }
}

/** Há trabalho a proteger? (preenchimento começado e ainda não enviado) */
export function hasWorkInProgress(draft: Pick<FillDraft, "started" | "answers" | "files"> | undefined, submitted: boolean): boolean {
  if (!draft || submitted || !draft.started) return false;
  return Object.keys(draft.answers).length > 0 || draft.files.length > 0;
}
