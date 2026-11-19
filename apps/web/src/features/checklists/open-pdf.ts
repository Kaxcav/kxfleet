import { errorFrom, notifyIfSessionEnded, withActiveTenantHeaders } from "../../lib/api";
import { downloadFile } from "../shared/download";

/**
 * Abre o laudo PDF do checklist em outra aba. A aba é aberta já no clique (para o navegador não
 * bloquear) e recebe o arquivo depois; se o navegador não deixar abrir a aba, baixa o arquivo.
 */
export async function openPdfInNewTab(url: string, filename: string): Promise<void> {
  const tab = window.open("", "_blank");
  if (!tab) return downloadFile(url, filename);
  try {
    const headers = withActiveTenantHeaders(undefined, url);
    const response = await fetch(url, { credentials: "include", headers });
    await notifyIfSessionEnded(response);
    if (!response.ok) {
      const problem: unknown = await response.json().catch(() => undefined);
      throw errorFrom(response.status, problem, response.headers.get("Retry-After"));
    }
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
    tab.location.href = objectUrl;
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
  } catch (error) {
    tab.close();
    throw error;
  }
}
