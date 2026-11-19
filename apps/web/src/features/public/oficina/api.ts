import { API_URL } from "../../../lib/api";
import { NetworkError, PublicApiError } from "../form-fill/problem";
import type {
  ChatMessage, ComplementaryBody, DiagnosticBody, ExecutionSummary, FilePurpose, FinalizeBody, Presigned, PublicItem, PublicState, SubmitResult,
} from "./types";

// Cliente das rotas PÚBLICAS da oficina (`/v1/public/ext/os_external/{token}/...`). Sem sessão e sem CSRF:
// o token na URL é a credencial. Erro do servidor: `{"error":"mensagem","code":"...","pending_items":N}`.

export class WorkshopApiError extends PublicApiError {
  constructor(status: number, code: string, detail: string, public readonly pendingItems?: number) {
    super(status, code, detail, []);
    this.name = "WorkshopApiError";
  }
}

async function toError(response: Response): Promise<WorkshopApiError> {
  let body: Record<string, unknown> = {};
  try {
    const parsed: unknown = await response.json();
    if (typeof parsed === "object" && parsed !== null) body = parsed as Record<string, unknown>;
  } catch {
    body = {};
  }
  return new WorkshopApiError(
    response.status,
    typeof body.code === "string" ? body.code : "",
    typeof body.error === "string" ? body.error : "",
    typeof body.pending_items === "number" ? body.pending_items : undefined,
  );
}

async function call<T>(token: string, path: string, method: "GET" | "POST" | "PUT" = "GET", body?: unknown): Promise<T> {
  const headers = new Headers({ Accept: "application/json" });
  if (body !== undefined) headers.set("Content-Type", "application/json");
  let response: Response;
  try {
    response = await fetch(`${API_URL}/public/ext/os_external/${encodeURIComponent(token)}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
  } catch {
    throw new NetworkError();
  }
  if (!response.ok) throw await toError(response);
  try {
    return (await response.json()) as T;
  } catch {
    throw new WorkshopApiError(response.status, "", "");
  }
}

export interface PresignRequest { purpose: FilePurpose; content_type: string; bytes: number; sha256: string; name?: string }

export const workshopPublicApi = {
  state: (token: string) => call<PublicState>(token, "/state"),
  saveDraft: (token: string, body: DiagnosticBody) => call<{ saved: boolean; updated_at: string }>(token, "/diagnostic/draft", "PUT", body),
  submitDiagnostic: (token: string, body: DiagnosticBody) => call<SubmitResult>(token, "/diagnostic/submit", "POST", body),
  addAppointment: (token: string, body: { name: string; description: string; category?: string }) =>
    call<PublicState["appointments"][number]>(token, "/appointments", "POST", body),
  presign: (token: string, files: PresignRequest[]) => call<{ files: Presigned[] }>(token, "/uploads/presign", "POST", { files }),
  markExecuted: (
    token: string,
    itemId: string,
    executed: boolean,
    evidenceUploadId?: string,
    notExecuted?: { notExecuted: boolean; reason?: string },
  ) =>
    call<{ item: PublicItem; execution: ExecutionSummary }>(token, `/execution/items/${encodeURIComponent(itemId)}/executed`, "POST", {
      executed,
      ...(evidenceUploadId ? { evidence_upload_id: evidenceUploadId } : {}),
      ...(notExecuted?.notExecuted ? { not_executed: true, not_executed_reason: notExecuted.reason ?? "" } : {}),
    }),
  markAll: (token: string) => call<{ marked: number; execution: ExecutionSummary }>(token, "/execution/mark-all", "POST"),
  submitComplementary: (token: string, body: ComplementaryBody) => call<SubmitResult>(token, "/complementary/submit", "POST", body),
  finalize: (token: string, body: FinalizeBody) => call<SubmitResult>(token, "/finalize", "POST", body),
  chat: (token: string) => call<{ messages: ChatMessage[] }>(token, "/chat"),
  sendChat: (token: string, text: string) => call<ChatMessage>(token, "/chat", "POST", { text }),
};

/** O link não vale mais (inexistente, vencido ou cancelado): o servidor responde sempre 404, igual. */
export function isLinkGone(error: unknown): boolean {
  return error instanceof PublicApiError && error.status === 404;
}

export function isWrongPhase(error: unknown): boolean {
  return error instanceof PublicApiError && error.status === 409 && error.code === "wrong_phase";
}

/** Texto para a pessoa: curto, em português, sem termo técnico. Aproveita a frase do servidor quando ela é de regra. */
export function friendlyMessage(error: unknown, fallback = "Não deu certo agora. Tente de novo em instantes."): string {
  if (error instanceof NetworkError) return "Sem conexão com a internet. O que você preencheu está guardado neste aparelho. Tente de novo quando a rede voltar.";
  if (error instanceof PublicApiError) {
    if (error.status === 429) return "Muitas tentativas seguidas. Espere um minuto e tente de novo.";
    if (error.status === 503) return "Não foi possível guardar o arquivo agora. Tente de novo em instantes.";
    if (error.status === 409) return "Esta tela ficou desatualizada. Vamos recarregar com a situação mais recente.";
    if ((error.status === 400 || error.status === 422) && error.detail) return error.detail;
  }
  return fallback;
}
