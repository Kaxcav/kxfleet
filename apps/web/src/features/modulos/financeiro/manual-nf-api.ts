import { API_URL, getActiveTenant } from "../../../lib/api";
import {
  OpsHttpError,
  opsErrorMessage,
  requestOpsStrict,
  type FinancialInvoice,
  type ServiceOrderItem,
} from "../../../lib/ops-api";

export type ManualReviewAction = "approve_match" | "contest_divergence" | "reopen";

export interface ManualInvoiceView extends FinancialInvoice {
  reconcile_status: string;
  contested_at?: string;
  contested_by?: string;
  contest_reason?: string;
  reviewed_at?: string;
  reviewed_by?: string;
}

export const manualNfApi = {
  listInvoices: () =>
    requestOpsStrict<{ items: ManualInvoiceView[] }>("/ops/financial/manual-invoices"),
  createInvoice: (payload: Partial<FinancialInvoice>) =>
    requestOpsStrict<ManualInvoiceView>("/ops/financial/manual-invoices", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  reviewInvoice: (id: string, action: ManualReviewAction, note?: string) =>
    requestOpsStrict<ManualInvoiceView>(`/ops/financial/invoices/${encodeURIComponent(id)}/review`, {
      method: "POST",
      body: JSON.stringify({ action, note }),
    }),
  listServiceOrders: () =>
    requestOpsStrict<{ items: ServiceOrderItem[] }>("/ops/financial/service-orders"),
};

function parseDispositionFilename(disposition: string | null): string | undefined {
  if (!disposition) return undefined;
  const match = /filename="([^"]+)"/i.exec(disposition) ?? /filename=([^;\s]+)/i.exec(disposition);
  const name = match?.[1]?.trim();
  return name && name.length > 0 ? name : undefined;
}

/** Baixa a nota fiscal da fatura pelo servidor com nome legível (ex.: nf-001.pdf). */
export async function downloadBillNf(billId: string, fileId: string, filename: string): Promise<void> {
  const headers = new Headers();
  const tenant = getActiveTenant();
  if (tenant) headers.set("X-Tenant-Id", tenant);

  const response = await fetch(
    `${API_URL}/ops/financial/bills/${encodeURIComponent(billId)}/files/${encodeURIComponent(fileId)}/download`,
    { method: "GET", headers, credentials: "include" },
  );
  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      detail = opsErrorMessage(response.status, await response.json());
    } catch {
      // resposta sem corpo JSON: fica só o código HTTP
      detail = `HTTP ${response.status}`;
    }
    throw new OpsHttpError(detail, response.status);
  }

  const resolvedName = parseDispositionFilename(response.headers.get("Content-Disposition")) ?? filename;
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = resolvedName;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
