import { opsApi, requestOpsStrict, type DriverRecord } from "../../../lib/ops-api";
import { buildCnhPresignRequest, sha256Hex, type CnhPresignFile } from "./condutores-logic";

export const registriesQueryKey = ["ops", "registries"] as const;

export type RegistriesData = Awaited<ReturnType<typeof opsApi.listRegistries>>;

export interface DriverWritePayload {
  name: string;
  email: string;
  whatsapp?: string;
  rg?: string;
  address?: string;
  address_complement?: string;
  cpf?: string;
  cnh_number: string;
  cnh_category: string;
  cnh_expires_at: string;
  unit_id?: string;
  phone?: string;
  status?: DriverRecord["status"];
}

export interface DriverCnhFile {
  id: string;
  content_type: string;
  bytes: number;
  original_name: string;
  created_at: string;
  download_url?: string;
}

export interface DriverCnhUploadTarget {
  upload_id: string;
  sha256: string;
  upload_url: string;
  headers: Record<string, string>;
}

export const cnhFilesQueryKey = (driverId: string) => ["ops", "drivers", driverId, "cnh-files"] as const;

const cnhBase = (driverId: string) => `/ops/drivers/${encodeURIComponent(driverId)}/cnh-files`;

export const condutoresApi = {
  listCnhFiles: (driverId: string) => requestOpsStrict<{ files: DriverCnhFile[] }>(cnhBase(driverId)),
  presignCnhFiles: (driverId: string, body: { files: CnhPresignFile[] }) =>
    requestOpsStrict<{ files: DriverCnhUploadTarget[] }>(`${cnhBase(driverId)}/presign`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  confirmCnhFiles: (driverId: string, uploadIds: string[]) =>
    requestOpsStrict<{ files: DriverCnhFile[] }>(`${cnhBase(driverId)}/confirm`, {
      method: "POST",
      body: JSON.stringify({ upload_ids: uploadIds }),
    }),
  removeCnhFile: (driverId: string, fileId: string) =>
    requestOpsStrict<{ ok: boolean }>(`${cnhBase(driverId)}/${encodeURIComponent(fileId)}`, { method: "DELETE" }),
  create: (payload: DriverWritePayload) =>
    requestOpsStrict<DriverRecord>("/ops/drivers", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  update: (id: string, payload: DriverWritePayload) =>
    requestOpsStrict<DriverRecord>(`/ops/drivers/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  remove: (id: string) =>
    requestOpsStrict<{ ok: boolean }>(`/ops/drivers/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
};

/**
 * Envia os arquivos da CNH: pede a URL assinada, manda cada arquivo direto ao armazenamento e confirma.
 * Devolve a lista atual de arquivos do condutor.
 */
export async function uploadCnhFiles(driverId: string, files: File[]): Promise<DriverCnhFile[]> {
  const hashed = await Promise.all(files.map(async (file) => ({ file, sha256: await sha256Hex(await file.arrayBuffer()) })));
  const { files: targets } = await condutoresApi.presignCnhFiles(driverId, buildCnhPresignRequest(hashed));
  for (const target of targets) {
    const item = hashed.find((entry) => entry.sha256 === target.sha256);
    if (!item) throw new Error("Não foi possível preparar o envio da CNH. Tente de novo.");
    const response = await fetch(target.upload_url, { method: "PUT", headers: target.headers, body: item.file });
    if (!response.ok) throw new Error("O envio do arquivo da CNH não terminou. Tente de novo.");
  }
  const confirmed = await condutoresApi.confirmCnhFiles(driverId, targets.map((target) => target.upload_id));
  return confirmed.files;
}
