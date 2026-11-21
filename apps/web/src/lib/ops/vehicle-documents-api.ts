import { requestOpsStrict } from "../ops-api";
import {
  buildVehicleDocumentPresignRequest,
  sha256Hex,
  type VehicleDocumentPresignFile,
} from "../../features/veiculos/vehicle-documents-logic";

export type { VehicleDocumentPresignFile };

export interface VehicleDocument {
  id: string;
  title: string;
  content_type: string;
  bytes: number;
  original_name: string;
  created_at: string;
  download_url?: string;
}

export interface VehicleDocumentUploadTarget {
  upload_id: string;
  sha256: string;
  upload_url: string;
  headers: Record<string, string>;
}

export const vehicleDocumentsQueryKey = (vehicleId: string) =>
  ["ops", "vehicles", vehicleId, "documents"] as const;

const documentsBase = (vehicleId: string) =>
  `/ops/vehicles/${encodeURIComponent(vehicleId)}/documents`;

export const vehicleDocumentsApi = {
  list: (vehicleId: string) =>
    requestOpsStrict<{ files: VehicleDocument[] }>(documentsBase(vehicleId)),
  presign: (vehicleId: string, body: { title?: string; files: VehicleDocumentPresignFile[] }) =>
    requestOpsStrict<{ files: VehicleDocumentUploadTarget[] }>(`${documentsBase(vehicleId)}/presign`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  confirm: (
    vehicleId: string,
    body: { upload_ids: string[]; title?: string; titles?: Record<string, string> },
  ) =>
    requestOpsStrict<{ files: VehicleDocument[] }>(`${documentsBase(vehicleId)}/confirm`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  remove: (vehicleId: string, fileId: string) =>
    requestOpsStrict<{ ok: boolean }>(
      `${documentsBase(vehicleId)}/${encodeURIComponent(fileId)}`,
      { method: "DELETE" },
    ),
};

/**
 * Envia um documento do ativo: calcula o SHA-256, pede a URL assinada, envia o arquivo direto
 * ao armazenamento e confirma o envio com o título informado.
 */
export async function uploadVehicleDocument(
  vehicleId: string,
  title: string,
  file: File,
): Promise<VehicleDocument[]> {
  const cleanedTitle = title.trim();
  const sha256 = await sha256Hex(await file.arrayBuffer());
  const presignReq = buildVehicleDocumentPresignRequest(cleanedTitle, { file, sha256 });
  const { files: targets } = await vehicleDocumentsApi.presign(vehicleId, presignReq);
  const target = targets.find((entry) => entry.sha256 === sha256) ?? targets[0];
  if (!target) {
    throw new Error("Não foi possível preparar o envio do documento. Tente de novo.");
  }
  const response = await fetch(target.upload_url, {
    method: "PUT",
    headers: target.headers,
    body: file,
  });
  if (!response.ok) {
    throw new Error("O envio do documento não terminou. Tente de novo.");
  }
  const confirmed = await vehicleDocumentsApi.confirm(vehicleId, {
    upload_ids: [target.upload_id],
    title: cleanedTitle,
  });
  return confirmed.files;
}
