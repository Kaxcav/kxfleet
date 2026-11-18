import { API_URL } from "../../../lib/api";
import { NetworkError, problemCode, PublicApiError, type ProblemField } from "./problem";
import type { OpenResponse, PresignRequestFile, PresignUpload, SubmitBody, SubmitResult } from "./types";

// Cliente tipado à mão das rotas PÚBLICAS do formulário por link (fora do OpenAPI; contrato em
// docs/frentes/API-formulario-por-link.md). Sem sessão e sem CSRF: o token na URL é a credencial.
// O comprovante do código por e-mail vai em `X-Form-Receipt`, nunca na URL.

function readFields(value: unknown): ProblemField[] {
  if (!Array.isArray(value)) return [];
  const fields: ProblemField[] = [];
  for (const entry of value) {
    if (typeof entry !== "object" || entry === null) continue;
    const record = entry as Record<string, unknown>;
    fields.push({ field: typeof record.field === "string" ? record.field : "", message: typeof record.message === "string" ? record.message : "" });
  }
  return fields;
}

async function toApiError(response: Response): Promise<PublicApiError> {
  let body: Record<string, unknown> = {};
  try {
    const parsed: unknown = await response.json();
    if (typeof parsed === "object" && parsed !== null) body = parsed as Record<string, unknown>;
  } catch {
    // Corpo vazio ou que não é JSON: segue só com o status.
    body = {};
  }
  const retry = Number(response.headers.get("Retry-After"));
  return new PublicApiError(
    response.status,
    problemCode(body.type),
    typeof body.detail === "string" ? body.detail : "",
    readFields(body.errors),
    Number.isFinite(retry) && retry > 0 ? retry : undefined,
  );
}

interface RequestOptions {
  method?: "GET" | "POST";
  body?: unknown;
  receipt?: string;
  signal?: AbortSignal;
}

async function call<T>(token: string, path: string, options: RequestOptions = {}): Promise<T> {
  const headers = new Headers({ Accept: "application/json" });
  if (options.body !== undefined) headers.set("Content-Type", "application/json");
  if (options.receipt) headers.set("X-Form-Receipt", options.receipt);
  let response: Response;
  try {
    response = await fetch(`${API_URL}/public/forms/${encodeURIComponent(token)}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new NetworkError();
  }
  if (!response.ok) throw await toApiError(response);
  try {
    return (await response.json()) as T;
  } catch {
    throw new PublicApiError(response.status, "", "", []);
  }
}

export const formLinkApi = {
  open: (token: string, receipt?: string, signal?: AbortSignal) => call<OpenResponse>(token, "", { receipt, signal }),
  requestCode: (token: string) => call<{ message: string; sent: boolean }>(token, "/code/request", { method: "POST", body: {} }),
  verifyCode: (token: string, code: string) =>
    call<{ receipt: string; receipt_expires_at: string }>(token, "/code/verify", { method: "POST", body: { code } }),
  presign: (token: string, files: PresignRequestFile[], receipt?: string) =>
    call<{ uploads: PresignUpload[] }>(token, "/media/presign", { method: "POST", body: { files }, receipt }),
  submit: (token: string, body: SubmitBody, receipt?: string) =>
    call<SubmitResult>(token, "/submit", { method: "POST", body, receipt }),
};

// --- Envio direto ao armazenamento ---

/** Falha no envio do arquivo ao armazenamento (rede ou recusa). */
export class UploadError extends Error {
  constructor(public readonly status: number) {
    super(`upload ${status}`);
    this.name = "UploadError";
  }
}

/** Cabeçalhos que o navegador não deixa definir (o tamanho vem do próprio arquivo). */
const FORBIDDEN_HEADERS = new Set(["content-length", "host"]);

/** `PUT upload_url` com o arquivo e EXATAMENTE os cabeçalhos devolvidos (tipo e tamanho fazem parte da assinatura). */
export function putFile(upload: PresignUpload, blob: Blob, onProgress: (percent: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", upload.upload_url);
    for (const [name, value] of Object.entries(upload.headers)) {
      if (!FORBIDDEN_HEADERS.has(name.toLowerCase())) xhr.setRequestHeader(name, value);
    }
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.min(99, Math.round((event.loaded * 100) / event.total)));
    };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new UploadError(xhr.status)));
    xhr.onerror = () => reject(new UploadError(0));
    xhr.ontimeout = () => reject(new UploadError(0));
    xhr.send(blob);
  });
}

/** SHA-256 em hexadecimal (Web Crypto, assíncrono: não trava a tela). */
export async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
