/** Cliente das integrações por webhook (`/v1/ops/integrations/**`). Ler: gestor e consulta; gravar: administrador. */
import { requestOpsStrict } from "../ops-api";

export type DeliveryStatus = "pending" | "sent" | "failed";

export interface IntegrationEventDef {
  key: string;
  label: string;
  source: string;
  fields: string[];
}

export interface IntegrationPolicy {
  max_attempts: number;
  /** Espera depois de cada falha, como o servidor escreve (ex.: "30s", "2m0s", "10m0s", "1h0m0s", "6h0m0s"). */
  backoff: string[];
  timeout_seconds: number;
  retention_days: number;
  rate_per_minute: number;
  max_integrations: number;
  max_response_bytes: number;
}

export interface IntegrationOptions { events: IntegrationEventDef[]; policy: IntegrationPolicy }

/** O segredo e os valores dos cabeçalhos nunca vêm do servidor: só os nomes dos cabeçalhos. */
export interface Integration {
  id: string;
  name: string;
  url: string;
  events: string[];
  header_names: string[];
  enabled: boolean;
  secret_rotated_at: string;
  created_at: string;
  updated_at: string;
  last_delivery_at?: string;
  last_status?: DeliveryStatus;
}

export interface HeaderInput { name: string; value: string }

export interface IntegrationInput {
  name: string;
  url: string;
  events: string[];
  /** Ausente (undefined) na edição = manter os cabeçalhos atuais; lista (mesmo vazia) = trocar todos. */
  headers?: HeaderInput[];
  enabled: boolean;
}

export interface Attempt { at: string; status_code: number | null; error?: string; duration_ms: number }

export interface Delivery {
  id: string;
  event_id: string;
  event: string;
  event_label: string;
  test: boolean;
  status: DeliveryStatus;
  attempts: number;
  max_attempts: number;
  status_code: number | null;
  error?: string;
  response?: string;
  next_attempt_at?: string;
  created_at: string;
  delivered_at?: string;
  resend_count: number;
  body?: string;
  attempt_list?: Attempt[];
}

export interface DeliveryPage { items: Delivery[]; total: number }

const json = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });
const base = (id: string) => `/ops/integrations/${encodeURIComponent(id)}`;

export const integrationsApi = {
  list: () => requestOpsStrict<{ items: Integration[] }>("/ops/integrations"),
  options: () => requestOpsStrict<IntegrationOptions>("/ops/integrations/options"),
  create: (input: IntegrationInput) => requestOpsStrict<{ integration: Integration; secret: string }>("/ops/integrations", json("POST", input)),
  update: (id: string, input: IntegrationInput) => requestOpsStrict<{ integration: Integration }>(base(id), json("PUT", input)),
  remove: (id: string) => requestOpsStrict<{ deleted: boolean }>(base(id), json("DELETE")),
  rotateSecret: (id: string) => requestOpsStrict<{ integration: Integration; secret: string }>(`${base(id)}/rotate-secret`, json("POST")),
  sendTest: (id: string) => requestOpsStrict<{ delivery: Delivery }>(`${base(id)}/test`, json("POST")),
  deliveries: (id: string, status: DeliveryStatus | "", offset: number) =>
    requestOpsStrict<DeliveryPage>(`${base(id)}/deliveries?offset=${offset}${status ? `&status=${status}` : ""}`),
  delivery: (id: string, deliveryId: string) => requestOpsStrict<{ delivery: Delivery }>(`${base(id)}/deliveries/${encodeURIComponent(deliveryId)}`),
  resend: (id: string, deliveryId: string) => requestOpsStrict<{ delivery: Delivery }>(`${base(id)}/deliveries/${encodeURIComponent(deliveryId)}/resend`, json("POST")),
};
