import { API_URL, ApiError, getCsrfToken, notifyIfSessionEnded, withActiveTenantHeaders, type Problem } from "../../../lib/api";
import type { CreatedFormLink, CreateFormLinkBody, FormLink } from "./form-link-logic";

// Cliente tipado à mão das rotas do admin/gestor (fora do OpenAPI): /ops/forms/{id}/links e
// /ops/form-links/{id}/cancel. Erros viram `ApiError` (Problem RFC 9457), então `module_disabled` é reconhecido.

async function request<T>(path: string, method: "GET" | "POST", body?: unknown): Promise<T> {
  const url = `${API_URL}${path}`;
  const headers = withActiveTenantHeaders({ Accept: "application/json" }, url);
  if (body !== undefined) headers.set("Content-Type", "application/json");
  const csrf = getCsrfToken();
  if (csrf && method !== "GET") headers.set("X-CSRF-Token", csrf);
  const response = await fetch(url, {
    method, headers, credentials: "include", body: body === undefined ? undefined : JSON.stringify(body),
  });
  await notifyIfSessionEnded(response);
  if (!response.ok) {
    let problem: Problem | undefined;
    try {
      problem = (await response.json()) as Problem;
    } catch {
      problem = undefined;
    }
    throw new ApiError(response.status, problem, response.headers.get("Retry-After"));
  }
  return (await response.json()) as T;
}

export const formLinksApi = {
  list: (templateId: string) => request<{ items: FormLink[] }>(`/ops/forms/${encodeURIComponent(templateId)}/links?limit=100`, "GET"),
  create: (templateId: string, body: CreateFormLinkBody) => request<CreatedFormLink>(`/ops/forms/${encodeURIComponent(templateId)}/links`, "POST", body),
  cancel: (linkId: string) => request<FormLink>(`/ops/form-links/${encodeURIComponent(linkId)}/cancel`, "POST"),
};
