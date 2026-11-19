/**
 * Cliente HTTP das ações de oficina credenciada em `/v1/ops/service-centers/{id}`:
 * aprovar, editar dados cadastrais + contatos e excluir.
 */
import { requestOpsStrict, type ServiceCenter } from "../../../lib/ops-api";
import type { ServiceCenterUpsertPayload } from "./os-center-logic";

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
});

export const serviceCentersApi = {
  approve: (id: string) =>
    requestOpsStrict<ServiceCenter>(`/ops/service-centers/${id}/approve`, json("POST")),
  update: (id: string, payload: ServiceCenterUpsertPayload) =>
    requestOpsStrict<ServiceCenter>(`/ops/service-centers/${id}`, json("PUT", payload)),
  remove: (id: string) =>
    requestOpsStrict<{ ok: boolean }>(`/ops/service-centers/${id}`, json("DELETE")),
};
