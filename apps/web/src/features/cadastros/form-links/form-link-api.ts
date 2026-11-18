import { API_URL, ApiError, getActiveTenant, getCsrfToken, type Problem } from "../../../lib/api";
import type { CreatedFormLink, CreateFormLinkBody, FormLink } from "./form-link-logic";

// Cliente tipado à mão das rotas do admin/gestor (fora do OpenAPI): /ops/forms/{id}/links e
// /ops/form-links/{id}/cancel. Erros viram `ApiError` (Problem RFC 9457), então `module_disabled` é reconhecido.

async function request<T>(path: string, method: "GET" | "POST", body?: unknown): Promise<T> {
  const headers = new Headers({ Accept: "application/json" });
  if (body !== undefined) headers.set("Content-Type", "application/json");
  const tenant = getActiveTenant();
  if (tenant) headers.set("X-Tenant-Id", tenant);
  const csrf = getCsrfToken();
  if (csrf && method !== "GET") headers.set("X-CSRF-Token", csrf);
  const response = await fetch(`${API_URL}${path}`, {
    method, headers, credentials: "include", body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    let problem: Problem | undefined;
    try {
      problem = (await response.json()) as Problem;
    } catch {
      problem = undefined;
    }
    throw new ApiError(response.status, problem);
  }
  return (await response.json()) as T;
}

export const formLinksApi = {
  list: (templateId: string) => request<{ items: FormLink[] }>(`/ops/forms/${encodeURIComponent(templateId)}/links?limit=100`, "GET"),
  create: (templateId: string, body: CreateFormLinkBody) => request<CreatedFormLink>(`/ops/forms/${encodeURIComponent(templateId)}/links`, "POST", body),
  cancel: (linkId: string) => request<FormLink>(`/ops/form-links/${encodeURIComponent(linkId)}/cancel`, "POST"),
};
