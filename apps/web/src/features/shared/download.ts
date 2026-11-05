import { errorFrom, getActiveTenant } from "../../lib/api";

export async function downloadFile(url: string, filename: string): Promise<void> {
  const headers = new Headers();
  const tenantId = getActiveTenant();
  if (tenantId) headers.set("X-Tenant-Id", tenantId);
  const response = await fetch(url, { credentials: "include", headers });
  if (!response.ok) {
    const problem: unknown = await response.json().catch(() => undefined);
    throw errorFrom(response.status, problem);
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
