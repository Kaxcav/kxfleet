import { opsApi, requestOpsStrict, type DriverRecord } from "../../../lib/ops-api";

export const registriesQueryKey = ["ops", "registries"] as const;

export type RegistriesData = Awaited<ReturnType<typeof opsApi.listRegistries>>;

export interface DriverWritePayload {
  name: string;
  cpf?: string;
  cnh_number: string;
  cnh_category: string;
  cnh_expires_at: string;
  unit_id?: string;
  phone?: string;
  status?: DriverRecord["status"];
}

export const condutoresApi = {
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
