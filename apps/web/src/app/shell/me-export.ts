import { api } from "../../lib/api";
import { unwrap } from "../../features/shared/api";

/** Frase única explicando o que vem no arquivo de "Baixar meus dados". */
export const ME_EXPORT_DESCRIPTION =
  "Baixa um arquivo JSON com os dados da sua conta, empresas vinculadas, aparelhos e checklists realizados.";

function formatLocalDay(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Nome claro do arquivo exportado pelo titular: `meus-dados-hyperfleet-AAAA-MM-DD.json`. */
export function buildMeExportFilename(referenceDate: Date | string = new Date()): string {
  if (typeof referenceDate === "string") {
    const trimmed = referenceDate.trim();
    const isoMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
    if (isoMatch?.[1]) {
      return `meus-dados-hyperfleet-${isoMatch[1]}.json`;
    }
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return `meus-dados-hyperfleet-${formatLocalDay(parsed)}.json`;
    }
    return `meus-dados-hyperfleet-${formatLocalDay(new Date())}.json`;
  }
  const safeDate = Number.isNaN(referenceDate.getTime()) ? new Date() : referenceDate;
  return `meus-dados-hyperfleet-${formatLocalDay(safeDate)}.json`;
}

/** Formata o pacote devolvido por `GET /v1/me/export` como JSON legível. */
export function serializeMeExport(payload: unknown): string {
  return JSON.stringify(payload, null, 2);
}

/** Chama `GET /v1/me/export` e dispara o download do arquivo JSON no navegador. */
export async function downloadMyData(referenceDate: Date | string = new Date()): Promise<string> {
  const payload = await unwrap(api.GET("/me/export"));
  const filename = buildMeExportFilename(referenceDate);
  const blob = new Blob([serializeMeExport(payload)], {
    type: "application/json;charset=utf-8",
  });
  const objectUrl = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
  return filename;
}
