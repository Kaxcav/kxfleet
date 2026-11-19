import { errorFrom, notifyIfSessionEnded, withActiveTenantHeaders } from "../../lib/api";

export async function downloadFile(url: string, filename: string): Promise<void> {
  const headers = withActiveTenantHeaders(undefined, url);
  const response = await fetch(url, { credentials: "include", headers });
  await notifyIfSessionEnded(response);
  if (!response.ok) {
    const problem: unknown = await response.json().catch(() => undefined);
    throw errorFrom(response.status, problem, response.headers.get("Retry-After"));
  }
  const objectUrl = URL.createObjectURL(await response.blob());
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
