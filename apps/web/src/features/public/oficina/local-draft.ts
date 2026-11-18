import type { ComplementaryDraft, DiagnosticDraft } from "./logic";
import type { FilePurpose } from "./types";

// Rascunho local da oficina: nada preenchido se perde ao cair a rede ou recarregar a página. Fica no navegador,
// por link, e some depois do envio aceito ou de 30 dias. Só guarda o que a pessoa digitou e os arquivos que
// já chegaram ao armazenamento (os ainda em envio precisam ser anexados de novo).

export const LOCAL_DRAFT_VERSION = 1;
export const LOCAL_DRAFT_PREFIX = "kxfleet:oficina:";
export const LOCAL_DRAFT_TTL_DAYS = 30;

export interface DraftStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface StoredFile { id: string; scope: string; purpose: FilePurpose; name: string; contentType: string; bytes: number; uploadId: string }

export interface ClientIds { diagnostic?: string; complementary?: string; finalize?: string }

export interface LocalDraft {
  v: typeof LOCAL_DRAFT_VERSION;
  /** Versão do orçamento vigente quando o rascunho nasceu: depois de uma nova rodada, o rascunho antigo não vale. */
  baseVersion: number;
  savedAt: string;
  diagnostic: DiagnosticDraft;
  complementary: ComplementaryDraft | null;
  files: StoredFile[];
  clientIds: ClientIds;
  signerName: string;
  conciliateLater: boolean;
}

export function localDraftKey(token: string): string {
  return `${LOCAL_DRAFT_PREFIX}${token}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const PURPOSES: readonly string[] = ["evidence", "quote", "execution", "nf_parts", "nf_services", "boleto", "signature"];

function isStoredFile(value: unknown): value is StoredFile {
  return isRecord(value) && typeof value.id === "string" && typeof value.scope === "string" && typeof value.purpose === "string"
    && PURPOSES.includes(value.purpose) && typeof value.name === "string" && typeof value.contentType === "string"
    && typeof value.bytes === "number" && typeof value.uploadId === "string" && value.uploadId !== "";
}

function isDiagnostic(value: unknown): value is DiagnosticDraft {
  if (!isRecord(value) || typeof value.discount !== "string" || typeof value.paymentTerm !== "string" || !isRecord(value.appointments)) return false;
  return Object.values(value.appointments).every((entry) => isRecord(entry) && Array.isArray(entry.parts) && Array.isArray(entry.services));
}

function isComplementary(value: unknown): value is ComplementaryDraft {
  return isRecord(value) && typeof value.name === "string" && typeof value.description === "string" && Array.isArray(value.parts) && Array.isArray(value.services);
}

/** Valida o que veio do armazenamento. Qualquer defeito, versão diferente da base ou prazo vencido = descarta. */
export function parseLocalDraft(raw: string | null, baseVersion: number, now: Date): LocalDraft | undefined {
  if (!raw) return undefined;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!isRecord(data) || data.v !== LOCAL_DRAFT_VERSION || data.baseVersion !== baseVersion || typeof data.savedAt !== "string") return undefined;
  const saved = Date.parse(data.savedAt);
  if (!Number.isFinite(saved) || now.getTime() - saved > LOCAL_DRAFT_TTL_DAYS * 86_400_000) return undefined;
  if (!isDiagnostic(data.diagnostic) || !Array.isArray(data.files)) return undefined;
  const ids = isRecord(data.clientIds) ? data.clientIds : {};
  const text = (value: unknown) => (typeof value === "string" && value !== "" ? value : undefined);
  return {
    v: LOCAL_DRAFT_VERSION,
    baseVersion,
    savedAt: data.savedAt,
    diagnostic: data.diagnostic,
    complementary: isComplementary(data.complementary) ? data.complementary : null,
    files: data.files.filter(isStoredFile),
    clientIds: { diagnostic: text(ids.diagnostic), complementary: text(ids.complementary), finalize: text(ids.finalize) },
    signerName: typeof data.signerName === "string" ? data.signerName : "",
    conciliateLater: data.conciliateLater === true,
  };
}

export function loadLocalDraft(storage: DraftStorage | undefined, token: string, baseVersion: number, now: Date = new Date()): LocalDraft | undefined {
  if (!storage) return undefined;
  let raw: string | null;
  try {
    raw = storage.getItem(localDraftKey(token));
  } catch {
    return undefined;
  }
  const draft = parseLocalDraft(raw, baseVersion, now);
  if (!draft && raw) clearLocalDraft(storage, token);
  return draft;
}

/** Guarda o rascunho. Devolve `false` se o navegador recusou (cota cheia, modo privado). */
export function saveLocalDraft(storage: DraftStorage | undefined, token: string, draft: LocalDraft): boolean {
  if (!storage) return false;
  try {
    storage.setItem(localDraftKey(token), JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

export function clearLocalDraft(storage: DraftStorage | undefined, token: string): void {
  if (!storage) return;
  try {
    storage.removeItem(localDraftKey(token));
  } catch {
    // Armazenamento indisponível: não há o que apagar.
    return;
  }
}

/** Há algo digitado que valha proteger? */
export function hasWork(draft: Pick<LocalDraft, "diagnostic" | "files" | "complementary">): boolean {
  const typed = Object.values(draft.diagnostic.appointments).some((entry) => entry.outcome !== null || entry.parts.length > 0 || entry.services.length > 0);
  return typed || draft.diagnostic.discount !== "" || draft.diagnostic.paymentTerm !== "" || draft.files.length > 0 || draft.complementary !== null;
}
