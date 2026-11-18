/** Cliente das configurações de manutenção e suprimentos (`/v1/ops/setup/**`). Ler: gestor e consulta; gravar: administrador. */
import { requestOpsStrict } from "../ops-api";

export interface SetupUser { id: string; name: string }

export type ExecutorMode = "trigger" | "specific" | "group";
export type DetailOwnerType = "responsible" | "executor";
export type PartListType = "" | "cavalo" | "carreta";

export interface CategoryRule {
  part_list_type: PartListType;
  executor_mode: ExecutorMode;
  executors: SetupUser[];
  first_accept: boolean;
  detail_owner_type: DetailOwnerType;
  responsible: SetupUser | null;
}

export interface SetupCategory {
  id: string;
  name: string;
  color: string;
  active: boolean;
  position: number;
  /** Quantas O.S. e serviços usam a categoria. */
  in_use: number;
  rule: CategoryRule | null;
}

export interface SetupLevel { key: string; name: string; color: string; priority?: number }

export interface OsSetup {
  configured: boolean;
  treatment_form_id: string;
  treatment_form_name: string;
  categories: SetupCategory[];
  criticalities: SetupLevel[];
  complexities: SetupLevel[];
}

export interface LevelInput { key: string; name: string; color: string }
export interface OsSetupInput { treatment_form_id: string; criticalities: LevelInput[]; complexities: LevelInput[] }

export interface CategoryRuleInput {
  enabled: boolean;
  part_list_type: PartListType;
  executor_mode: ExecutorMode;
  executor_user_ids: string[];
  first_accept: boolean;
  detail_owner_type: DetailOwnerType;
  responsible_id: string;
}

export interface FormOption { id: string; name: string }

export interface CatalogService {
  id: string;
  name: string;
  description: string;
  category_id: string;
  category_name: string;
  created_at: string;
}
export interface CatalogServiceInput { name: string; description: string; category_id: string | null }

export interface PaymentTerm { id: string; code: string; description: string }
export interface PaymentTermInput { code: string; description: string }

export type ApprovalFlow = "acquisition" | "external-maintenance";
export interface ApprovalContact { name: string; email: string; whatsapp: string; notify: boolean }
export interface ApprovalLevel { level: number; direct_limit: number | null; contacts: ApprovalContact[] }

export interface Buyer { name: string; email: string; code: string; notify: boolean }

export interface AssetFieldOption { key: string; label: string }
export interface AssetFieldsResponse { selected: AssetFieldOption[]; options: AssetFieldOption[]; max: number }

const json = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });

export const setupApi = {
  osSetup: () => requestOpsStrict<OsSetup>("/ops/setup/service-orders"),
  saveOsSetup: (input: OsSetupInput) =>
    requestOpsStrict<{ setup: OsSetup; created: boolean; message: string }>("/ops/setup/service-orders", json("PUT", input)),
  forms: () => requestOpsStrict<{ items: FormOption[] }>("/ops/setup/service-orders/forms"),
  levels: () => requestOpsStrict<{ criticalities: SetupLevel[]; complexities: SetupLevel[] }>("/ops/setup/service-orders/levels"),
  /** Lista de categorias para as telas de O.S. usarem no lugar do texto livre (`activeOnly` = só as ativas). */
  categories: (activeOnly = true) =>
    requestOpsStrict<{ items: SetupCategory[] }>(`/ops/setup/service-orders/categories${activeOnly ? "?active=1" : ""}`),
  createCategory: (name: string, color: string) =>
    requestOpsStrict<SetupCategory>("/ops/setup/service-orders/categories", json("POST", { name, color })),
  seedCategories: () =>
    requestOpsStrict<{ created: number; items: SetupCategory[] }>("/ops/setup/service-orders/categories/defaults", json("POST")),
  updateCategory: (id: string, patch: { name?: string; color?: string; active?: boolean }) =>
    requestOpsStrict<SetupCategory>(`/ops/setup/service-orders/categories/${id}`, json("PATCH", patch)),
  deleteCategory: (id: string) => requestOpsStrict<unknown>(`/ops/setup/service-orders/categories/${id}`, json("DELETE")),
  saveCategoryRule: (id: string, rule: CategoryRuleInput) =>
    requestOpsStrict<SetupCategory>(`/ops/setup/service-orders/categories/${id}/rule`, json("PUT", rule)),

  services: (q: string) => requestOpsStrict<{ items: CatalogService[] }>(`/ops/setup/services?q=${encodeURIComponent(q)}`),
  createService: (input: CatalogServiceInput) => requestOpsStrict<CatalogService>("/ops/setup/services", json("POST", input)),
  updateService: (id: string, input: CatalogServiceInput) => requestOpsStrict<CatalogService>(`/ops/setup/services/${id}`, json("PUT", input)),
  deleteService: (id: string) => requestOpsStrict<unknown>(`/ops/setup/services/${id}`, json("DELETE")),

  paymentTerms: () => requestOpsStrict<{ items: PaymentTerm[] }>("/ops/setup/payment-terms"),
  createPaymentTerm: (input: PaymentTermInput) => requestOpsStrict<PaymentTerm>("/ops/setup/payment-terms", json("POST", input)),
  updatePaymentTerm: (id: string, input: PaymentTermInput) => requestOpsStrict<PaymentTerm>(`/ops/setup/payment-terms/${id}`, json("PUT", input)),
  deletePaymentTerm: (id: string) => requestOpsStrict<unknown>(`/ops/setup/payment-terms/${id}`, json("DELETE")),

  approval: (flow: ApprovalFlow) => requestOpsStrict<{ levels: ApprovalLevel[] }>(`/ops/setup/approval/${flow}`),
  saveApproval: (flow: ApprovalFlow, levels: ApprovalLevel[]) =>
    requestOpsStrict<{ levels: ApprovalLevel[] }>(`/ops/setup/approval/${flow}`, json("PUT", { levels })),
  buyers: () => requestOpsStrict<{ items: Buyer[] }>("/ops/setup/acquisition/buyers"),
  saveBuyers: (items: Buyer[]) => requestOpsStrict<{ items: Buyer[] }>("/ops/setup/acquisition/buyers", json("PUT", { items })),

  stockAssetFields: () => requestOpsStrict<AssetFieldsResponse>("/ops/setup/stock/asset-fields"),
  saveStockAssetFields: (fields: string[]) => requestOpsStrict<AssetFieldsResponse>("/ops/setup/stock/asset-fields", json("PUT", { fields })),

  /** Leilão da O.S. (gestor aceita). */
  auction: (orderId: string) =>
    requestOpsStrict<{ open: boolean; candidates: SetupUser[]; accepted_by: string; can_accept: boolean }>(`/ops/service-orders/${orderId}/auction`),
  acceptAuction: (orderId: string) => requestOpsStrict<unknown>(`/ops/service-orders/${orderId}/auction/accept`, json("POST")),
};
